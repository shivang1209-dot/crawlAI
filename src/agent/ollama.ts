import {
  OLLAMA_API_KEY,
  OLLAMA_CLOUD_BASE_URL,
  OLLAMA_LOCAL_BASE_URL,
  OLLAMA_MODEL,
  OLLAMA_PROVIDER,
  OLLAMA_REQUEST_TIMEOUT_MS,
  type OllamaProviderMode,
} from "../config.js";
import type { AgentDecision } from "../types.js";
import { extractJsonFromText } from "../utils/json.js";
import type {
  LoginFillStep,
  PlannerDecisionContext,
  PlannerLoginContext,
  PlannerProvider,
  PlannerSummaryContext,
} from "./provider.js";

interface LoginFillJson {
  fills: Array<{ selector?: string; value?: string }>;
}

interface OllamaMessage {
  role: "system" | "user";
  content: string;
}

interface OllamaConfig {
  provider: OllamaProviderMode;
  model: string;
  baseUrl: string;
  apiKey: string;
}

interface OllamaResponseEnvelope {
  message?: {
    content?: string;
  };
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  response?: string;
}

function parseModelContent(response: OllamaResponseEnvelope): string {
  if (typeof response.message?.content === "string") {
    return response.message.content;
  }

  if (typeof response.choices?.[0]?.message?.content === "string") {
    return response.choices[0].message.content;
  }

  if (typeof response.response === "string") {
    return response.response;
  }

  return "";
}

function getCandidateEndpoints(baseUrl: string): string[] {
  const trimmed = baseUrl.replace(/\/+$/, "");

  if (trimmed.endsWith("/api/chat") || trimmed.endsWith("/v1/chat/completions")) {
    return [trimmed];
  }

  return [`${trimmed}/api/chat`, `${trimmed}/v1/chat/completions`];
}

export class OllamaPlanner implements PlannerProvider {
  private readonly config: OllamaConfig;

  constructor(config?: Partial<OllamaConfig>) {
    const provider = config?.provider ?? OLLAMA_PROVIDER;
    this.config = {
      provider,
      model: config?.model ?? OLLAMA_MODEL,
      baseUrl:
        config?.baseUrl ??
        (provider === "local" ? OLLAMA_LOCAL_BASE_URL : OLLAMA_CLOUD_BASE_URL),
      apiKey: config?.apiKey ?? OLLAMA_API_KEY,
    };
  }

  async decide(context: PlannerDecisionContext): Promise<AgentDecision> {
    const result = await this.runJsonPrompt<AgentDecision>([
      {
        role: "system",
        content: [
          "You are an expert autonomous crawler for complex web applications and SPAs.",
          "Decide the next best browser actions using the current page state, recent network activity, and known routes.",
          "Stay on allowed origins: target URL, login URL, and any allowedExtraHosts in the brief. Do not navigate elsewhere.",
          "Prefer selectors supplied in the observation and avoid repeating failed actions.",
          "Use at most 3 actions per turn.",
          "Coverage: prefer type \"navigate\" using URLs listed in coverageQueueHint (same-origin pages not yet visited).",
          "Do not set status to \"complete\" while coverageQueueHint is non-empty unless all are unreachable.",
          "If enough coverage has been achieved (coverageQueueHint empty and forms exercised), mark the run complete.",
          "Return strict JSON only with this shape:",
          '{"status":"continue|complete|blocked","confidence":0.0,"rationale":"...","summary":"...","extractedFacts":["..."],"actions":[{"type":"navigate","url":"https://..."},{"type":"click","selector":"..."},{"type":"back"},{"type":"fill","selector":"...","value":"..."},{"type":"select","selector":"...","value":"..."},{"type":"press","selector":"...","key":"Enter"},{"type":"scroll","pixels":700},{"type":"wait","ms":1500},{"type":"finish","reason":"..."}]}',
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify(context, null, 2),
      },
    ]);

    if (!Array.isArray(result.actions)) {
      throw new Error("Planner response missing actions array.");
    }

    return result;
  }

  async summarize(context: PlannerSummaryContext): Promise<string> {
    const response = await this.requestText([
      {
        role: "system",
        content:
          "Write a concise markdown crawl report with sections: Goal, Coverage, Auth, Findings, Routes, Next steps.",
      },
      {
        role: "user",
        content: JSON.stringify(context, null, 2),
      },
    ]);

    return response || "# Crawl report\n\nNo summary available.";
  }

  async planLoginFill(context: PlannerLoginContext): Promise<LoginFillStep[]> {
    const result = await this.runJsonPrompt<LoginFillJson>([
      {
        role: "system",
        content: [
          "You map the user's natural-language login instructions to HTML form fields.",
          'You receive JSON with "credentialsPrompt" (may include secrets), and "fields" — each field has selector, tagName, type, name, placeholder, label.',
          'Return strict JSON only: {"fills":[{"selector":"<exact selector from fields>","value":"..."}]}',
          "Use only selector strings copied exactly from fields[].selector.",
          "Fill username/login/email and password when the prompt provides them. Order fills: identifiers first, then password.",
          "Never invent values. If the prompt does not mention a value for a field, omit that field from fills.",
          "Treat Jellyfin, OAuth-like, and SPA login pages like normal forms — match by label, placeholder, name, type, and context.",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            applicationDescription: context.applicationDescription,
            loginPageUrl: context.loginPageUrl,
            credentialsPrompt: context.credentialsPrompt,
            fields: context.fields,
          },
          null,
          2,
        ),
      },
    ]);

    if (!Array.isArray(result.fills)) {
      return [];
    }

    return result.fills
      .filter((row) => typeof row.selector === "string" && typeof row.value === "string")
      .map((row) => ({ selector: row.selector as string, value: row.value as string }));
  }

  private async runJsonPrompt<T>(messages: OllamaMessage[]): Promise<T> {
    const endpoints = getCandidateEndpoints(this.config.baseUrl);
    let lastError: Error | null = null;

    for (const endpoint of endpoints) {
      try {
        const responseJson = await this.request(endpoint, messages, true);
        const content = parseModelContent(responseJson).trim();
        const parsed = extractJsonFromText<T>(content);
        if (parsed) {
          return parsed;
        }

        lastError = new Error("Model response was not valid JSON.");
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    throw lastError ?? new Error("Ollama request failed.");
  }

  private async requestText(messages: OllamaMessage[]): Promise<string> {
    const endpoints = getCandidateEndpoints(this.config.baseUrl);
    let lastError: Error | null = null;

    for (const endpoint of endpoints) {
      try {
        const responseJson = await this.request(endpoint, messages, false);
        const content = parseModelContent(responseJson).trim();
        if (content) {
          return content;
        }
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    throw lastError ?? new Error("Ollama text request failed.");
  }

  private async request(
    endpoint: string,
    messages: OllamaMessage[],
    expectJson: boolean,
  ): Promise<OllamaResponseEnvelope> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    }

    const payload: Record<string, unknown> = {
      model: this.config.model,
      messages,
      stream: false,
    };

    if (expectJson && endpoint.endsWith("/api/chat")) {
      payload.format = "json";
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OLLAMA_REQUEST_TIMEOUT_MS);

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    }).finally(() => {
      clearTimeout(timeout);
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Ollama ${this.config.provider} request failed (${response.status}): ${text.slice(0, 250)}`,
      );
    }

    return (await response.json()) as OllamaResponseEnvelope;
  }
}
