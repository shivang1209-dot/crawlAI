import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import type { CrawlBrief, CrawlMode } from "./types.js";

interface CliArgs {
  command: "run" | "help";
  briefFile?: string;
  resumeDir?: string;
  sessionFile?: string;
}

export function parseArgs(argv: string[]): CliArgs {
  const [command = "run", ...rest] = argv;

  if (command === "help" || command === "--help" || command === "-h") {
    return { command: "help" };
  }

  const briefFileIndex = rest.findIndex((arg) => arg === "--brief-file");
  const resumeIndex = rest.findIndex((arg) => arg === "--resume");
  const sessionFileIndex = rest.findIndex((arg) => arg === "--session-file");
  const briefFile =
    briefFileIndex >= 0 && rest[briefFileIndex + 1]
      ? rest[briefFileIndex + 1]
      : undefined;
  const resumeDir =
    resumeIndex >= 0 && rest[resumeIndex + 1] ? rest[resumeIndex + 1] : undefined;
  const sessionFile =
    sessionFileIndex >= 0 && rest[sessionFileIndex + 1]
      ? rest[sessionFileIndex + 1]
      : undefined;

  return {
    command: "run",
    briefFile,
    resumeDir,
    sessionFile,
  };
}

function dedupeExtraHosts(entries: string[]): string[] {
  return [...new Set(entries.map((s) => s.trim()).filter(Boolean))];
}

export function printHelp(): void {
  console.log(`crawlai

Usage:
  crawlai run
  crawlai run --brief-file ./brief.txt
  crawlai run --resume ./runs/2026-...
  crawlai run --session-file ./session.json
  crawlai help

Brief file may include "Extra allowed hosts: host1, https://host2" for multi-domain crawls.
`);
}

export async function collectBrief(
  briefFile?: string,
  sessionFile?: string,
): Promise<CrawlBrief> {
  if (briefFile) {
    const briefText = await readFile(briefFile, "utf8");
    return mergeWithInteractiveFallback(parseStructuredBrief(briefText), sessionFile);
  }

  return promptForBrief(sessionFile);
}

function parseStructuredBrief(inputText: string): Partial<CrawlBrief> {
  const lines = inputText.split(/\r?\n/);
  const credentials: Record<string, string> = {};
  let inCredentials = false;

  const partial: Partial<CrawlBrief> = {
    credentials,
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      if (inCredentials) {
        inCredentials = false;
      }
      continue;
    }

    const match = line.match(/^([^:]+):\s*(.*)$/);
    if (match && !inCredentials) {
      const key = match[1].trim().toLowerCase();
      const value = match[2].trim();

      if (key === "target url") partial.targetUrl = value;
      if (key === "application type/architecture") {
        partial.applicationDescription = value;
      }
      if (key === "proxy server") partial.proxyServer = value;
      if (key === "ignore https errors") {
        partial.ignoreHttpsErrors = /^(1|true|yes|on)$/i.test(value);
      }
      if (key === "max runtime seconds") {
        const seconds = Number.parseInt(value, 10);
        if (Number.isFinite(seconds) && seconds > 0) {
          partial.maxRuntimeMs = seconds * 1000;
        }
      }
      if (key === "crawl mode") {
        partial.crawlMode = value.toLowerCase() as CrawlMode;
      }
      if (key === "login url") partial.loginUrl = value;
      if (key === "post-login url" || key === "post login url") {
        partial.postLoginUrl = value;
      }
      if (key === "post-login selector" || key === "post login selector") {
        partial.postLoginSelector = value;
      }
      if (key === "session file") partial.sessionFile = value;
      if (key === "objective") partial.objective = value;
      if (key === "credentials prompt" || key === "login credentials") {
        partial.credentialsPrompt = value;
        continue;
      }
      if (
        key === "extra allowed hosts" ||
        key === "allowed extra hosts" ||
        key === "additional hosts"
      ) {
        partial.allowedExtraHosts = value.split(/[,;]\s*/).map((s) => s.trim()).filter(Boolean);
        continue;
      }
      if (key === "credentials") inCredentials = true;
      continue;
    }

    if (inCredentials) {
      const credentialMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
      if (credentialMatch) {
        credentials[credentialMatch[1]] = credentialMatch[2];
      }
    }
  }

  return partial;
}

async function mergeWithInteractiveFallback(
  partial: Partial<CrawlBrief>,
  sessionFile?: string,
): Promise<CrawlBrief> {
  const rl = createInterface({ input, output });

  try {
    const targetUrl =
      partial.targetUrl ?? (await askRequired(rl, "Target URL: "));
    const applicationDescription =
      partial.applicationDescription ??
      (await askRequired(rl, "Application type/architecture: "));

    const crawlMode =
      partial.crawlMode === "authenticated" || partial.crawlMode === "unauthenticated"
        ? partial.crawlMode
        : await askMode(rl, "unauthenticated");

    const loginUrl =
      crawlMode === "authenticated"
        ? partial.loginUrl ?? (await askRequired(rl, "Login URL: "))
        : undefined;

    const authSecrets =
      crawlMode === "authenticated"
        ? await resolveAuthCredentials(rl, partial)
        : { credentials: {} as Record<string, string> };

    const objective =
      partial.objective ??
      ((await askOptional(
        rl,
        "Objective (default: map routes, workflows, and forms): ",
      )) ||
        "Map routes, workflows, and forms.");

    const postLoginUrl =
      crawlMode === "authenticated"
        ? partial.postLoginUrl ??
          ((await askOptional(
            rl,
            "Post-login URL prefix (optional, press enter to skip): ",
          )) ||
            undefined)
        : undefined;

    const postLoginSelector =
      crawlMode === "authenticated"
        ? partial.postLoginSelector ??
          ((await askOptional(
            rl,
            "Post-login selector to confirm success (optional): ",
          )) ||
            undefined)
        : undefined;

    const extraHostsAnswer = await askOptional(
      rl,
      "Extra allowed hosts (comma-separated hostnames or full URLs, optional): ",
    );
    const allowedExtraHosts = dedupeExtraHosts([
      ...(partial.allowedExtraHosts ?? []),
      ...(extraHostsAnswer
        ? extraHostsAnswer.split(/[,;]\s*/).map((s) => s.trim()).filter(Boolean)
        : []),
    ]);

    return {
      targetUrl,
      applicationDescription,
      crawlMode,
      proxyServer: partial.proxyServer,
      ignoreHttpsErrors: partial.ignoreHttpsErrors,
      maxRuntimeMs: partial.maxRuntimeMs,
      loginUrl,
      credentials: authSecrets.credentials,
      credentialsPrompt: authSecrets.credentialsPrompt,
      objective,
      postLoginUrl,
      postLoginSelector,
      sessionFile: partial.sessionFile ?? sessionFile,
      allowedExtraHosts: allowedExtraHosts.length > 0 ? allowedExtraHosts : undefined,
    };
  } finally {
    rl.close();
  }
}

async function promptForBrief(sessionFile?: string): Promise<CrawlBrief> {
  return mergeWithInteractiveFallback({}, sessionFile);
}

async function askRequired(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
): Promise<string> {
  while (true) {
    const answer = (await rl.question(prompt)).trim();
    if (answer) return answer;
  }
}

async function askOptional(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
): Promise<string> {
  return (await rl.question(prompt)).trim();
}

async function askMode(
  rl: ReturnType<typeof createInterface>,
  fallback: CrawlMode,
): Promise<CrawlMode> {
  const answer = (
    await rl.question(
      `Crawl mode [authenticated/unauthenticated] (${fallback}): `,
    )
  )
    .trim()
    .toLowerCase();

  if (answer === "authenticated" || answer === "unauthenticated") {
    return answer;
  }

  return fallback;
}

async function resolveAuthCredentials(
  rl: ReturnType<typeof createInterface>,
  partial: Partial<CrawlBrief>,
): Promise<{ credentials: Record<string, string>; credentialsPrompt?: string }> {
  const filePrompt = partial.credentialsPrompt?.trim();
  const fileCreds = partial.credentials ?? {};
  const hasFileKeys = Object.keys(fileCreds).length > 0;

  if (filePrompt && hasFileKeys) {
    return { credentials: { ...fileCreds }, credentialsPrompt: filePrompt };
  }

  if (filePrompt) {
    return { credentials: {}, credentialsPrompt: filePrompt };
  }

  if (hasFileKeys) {
    const keepFile = (
      await rl.question("Use key/value credentials from the brief file? [Y/n]: ")
    )
      .trim()
      .toLowerCase();
    if (keepFile !== "n" && keepFile !== "no") {
      return { credentials: { ...fileCreds } };
    }
  }

  const credentialsPrompt = await askRequired(
    rl,
    "Login credentials (free-form — usernames, passwords, and any hints): ",
  );

  return { credentials: {}, credentialsPrompt };
}
