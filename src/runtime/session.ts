import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  ActionResult,
  AgentDecision,
  CrawlBrief,
  CrawlEvent,
  PageObservation,
  ResumeTarget,
  RouteEdge,
  RunSummary,
  SessionState,
} from "../types.js";
import { appendNdjson, ensureDir, slugify, writeJson } from "../utils/fs.js";
import { safeJsonParse } from "../utils/json.js";
import { buildMermaidGraph, dedupeRouteEdges } from "../utils/routeGraph.js";
import { allowedOriginsFromBrief } from "../utils/origins.js";
import {
  canonicalizePageUrl,
  isHtmlNavigationTarget,
  pickUnvisitedNavigationTargets,
} from "../utils/urlCoverage.js";

export class CrawlSession {
  readonly runDir: string;
  readonly observationsDir: string;
  readonly screenshotsDir: string;
  readonly eventsFile: string;
  readonly reportFile: string;
  readonly stateFile: string;
  readonly graphJsonFile: string;
  readonly graphMermaidFile: string;
  readonly authStateFile: string;
  readonly brief: CrawlBrief;

  private readonly discoveredUrls = new Set<string>();
  private readonly visitedCanonical = new Set<string>();
  private readonly abandonedNavigationCanonical = new Set<string>();
  private readonly facts = new Set<string>();
  private readonly actionLog: string[] = [];
  private readonly routeEdges: RouteEdge[] = [];
  private stepsExecuted = 0;
  private lastUrl: string;

  constructor(input: { brief: CrawlBrief; runDir?: string; state?: SessionState }) {
    this.brief = input.brief;
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const slug = slugify(new URL(input.brief.targetUrl).hostname);
    this.runDir = input.runDir ?? path.join(process.cwd(), "runs", `${timestamp}-${slug}`);
    this.observationsDir = path.join(this.runDir, "observations");
    this.screenshotsDir = path.join(this.runDir, "screenshots");
    this.eventsFile = path.join(this.runDir, "events.ndjson");
    this.reportFile = path.join(this.runDir, "report.md");
    this.stateFile = path.join(this.runDir, "state.json");
    this.graphJsonFile = path.join(this.runDir, "route-graph.json");
    this.graphMermaidFile = path.join(this.runDir, "route-graph.mmd");
    this.authStateFile = input.brief.sessionFile ?? path.join(this.runDir, "storage-state.json");
    this.lastUrl = input.state?.lastUrl ?? input.brief.targetUrl;

    if (input.state) {
      for (const url of input.state.discoveredUrls) {
        this.discoveredUrls.add(url);
      }

      if (input.state.visitedCanonicalUrls?.length) {
        for (const u of input.state.visitedCanonicalUrls) {
          this.visitedCanonical.add(u);
        }
      } else {
        this.seedVisitedFromLegacyResumeState(input.state);
      }

      for (const u of input.state.abandonedNavigationCanonicalUrls ?? []) {
        this.abandonedNavigationCanonical.add(u);
      }

      for (const fact of input.state.facts) {
        this.facts.add(fact);
      }

      for (const logLine of input.state.actionLog) {
        this.actionLog.push(logLine);
      }

      this.routeEdges.push(...input.state.routeEdges);
      this.stepsExecuted = input.state.stepsExecuted;
    }
  }

  async init(): Promise<void> {
    await ensureDir(this.runDir);
    await ensureDir(this.observationsDir);
    await ensureDir(this.screenshotsDir);
    await writeJson(path.join(this.runDir, "brief.json"), this.brief);
    await this.flushState();
    await this.flushGraph();
  }

  getNextStepNumber(): number {
    return this.stepsExecuted + 1;
  }

  getResumeState(): SessionState {
    return {
      stepsExecuted: this.stepsExecuted,
      lastUrl: this.lastUrl,
      discoveredUrls: Array.from(this.discoveredUrls),
      visitedCanonicalUrls: Array.from(this.visitedCanonical).sort((a, b) =>
        a.localeCompare(b, "en"),
      ),
      abandonedNavigationCanonicalUrls: Array.from(
        this.abandonedNavigationCanonical,
      ).sort((a, b) => a.localeCompare(b, "en")),
      facts: Array.from(this.facts),
      actionLog: [...this.actionLog],
      routeEdges: dedupeRouteEdges(this.routeEdges),
      authStatePath: this.authStateFile,
    };
  }

  async recordObservation(observation: PageObservation): Promise<void> {
    const allowedOrigins = allowedOriginsFromBrief(this.brief);
    this.stepsExecuted = Math.max(this.stepsExecuted, observation.step);
    this.lastUrl = observation.url;
    this.discoveredUrls.add(observation.url);
    this.visitedCanonical.add(canonicalizePageUrl(observation.url));

    for (const link of observation.sameOriginLinks) {
      if (!link.href) {
        continue;
      }

      if (link.href === observation.url) {
        continue;
      }

      if (!isHtmlNavigationTarget(link.href, allowedOrigins)) {
        continue;
      }

      this.discoveredUrls.add(link.href);
      this.routeEdges.push({
        from: observation.url,
        to: link.href,
        kind: "discovered",
        via: "link",
      });
    }

    for (const request of observation.recentRequests) {
      if (request.url === observation.url) {
        continue;
      }

      if (!isHtmlNavigationTarget(request.url, allowedOrigins)) {
        continue;
      }

      this.discoveredUrls.add(request.url);
      this.routeEdges.push({
        from: observation.url,
        to: request.url,
        kind: "discovered",
        via: request.resourceType,
      });
    }

    await writeJson(
      path.join(
        this.observationsDir,
        `step-${String(observation.step).padStart(3, "0")}.json`,
      ),
      observation,
    );

    await this.appendEvent({
      type: "observation",
      step: observation.step,
      timestamp: observation.timestamp,
      payload: observation,
    });

    await this.flushState();
    await this.flushGraph();
  }

  async recordDecision(step: number, decision: AgentDecision): Promise<void> {
    for (const fact of decision.extractedFacts) {
      if (fact.trim()) {
        this.facts.add(fact.trim());
      }
    }

    await this.appendEvent({
      type: "decision",
      step,
      timestamp: new Date().toISOString(),
      payload: decision,
    });

    await this.flushState();
  }

  async recordAction(
    step: number,
    result: ActionResult,
    previousUrl: string,
  ): Promise<void> {
    this.lastUrl = result.url;
    this.actionLog.push(
      `[${result.timestamp}] ${result.ok ? "OK" : "ERR"} ${result.action.type} -> ${result.message}`,
    );

    if (result.ok && previousUrl !== result.url) {
      this.routeEdges.push({
        from: previousUrl,
        to: result.url,
        kind: "executed",
        via: result.action.type,
      });
      this.discoveredUrls.add(result.url);
      if (result.action.type === "navigate") {
        this.visitedCanonical.add(canonicalizePageUrl(result.url));
      }
    }

    await this.appendEvent({
      type: "action",
      step,
      timestamp: result.timestamp,
      payload: result,
    });

    await this.flushState();
    await this.flushGraph();
  }

  async recordSummary(summary: RunSummary): Promise<void> {
    await this.appendEvent({
      type: "summary",
      step: summary.stepsExecuted,
      timestamp: new Date().toISOString(),
      payload: summary,
    });
  }

  getDiscoveredUrls(): string[] {
    return Array.from(this.discoveredUrls);
  }

  getUnvisitedNavigationTargets(): string[] {
    return pickUnvisitedNavigationTargets({
      discoveredRawUrls: this.getDiscoveredUrls(),
      visitedCanonical: this.visitedCanonical,
      allowedOrigins: allowedOriginsFromBrief(this.brief),
      abandonedCanonical: this.abandonedNavigationCanonical,
    });
  }

  async recordCoverageNavigationAbandoned(
    canonicalUrl: string,
    detail: string,
    attempts: number,
  ): Promise<void> {
    this.abandonedNavigationCanonical.add(canonicalUrl);
    this.facts.add(
      `Abandoned navigation after ${String(attempts)} failed attempts: ${canonicalUrl} — ${detail}`,
    );
    await this.flushState();
  }

  async recordStepRecoverableError(step: number, message: string): Promise<void> {
    const ts = new Date().toISOString();
    this.actionLog.push(
      `[${ts}] WARN step ${String(step)} (recovered) -> ${message}`,
    );
    this.facts.add(`Recovered error at step ${String(step)}: ${message}`);
    await this.flushState();
  }

  getFacts(): string[] {
    return Array.from(this.facts);
  }

  getActionLog(): string[] {
    return [...this.actionLog];
  }

  async writeReport(markdown: string): Promise<void> {
    await writeFile(this.reportFile, markdown, "utf8");
  }

  private async appendEvent(event: CrawlEvent): Promise<void> {
    await appendNdjson(this.eventsFile, event);
  }

  private async flushState(): Promise<void> {
    await writeJson(this.stateFile, this.getResumeState());
  }

  private async flushGraph(): Promise<void> {
    const edges = dedupeRouteEdges(this.routeEdges);
    await writeJson(this.graphJsonFile, { edges });
    await writeFile(this.graphMermaidFile, buildMermaidGraph(edges), "utf8");
  }

  private seedVisitedFromLegacyResumeState(state: SessionState): void {
    const allowedOrigins = allowedOriginsFromBrief(this.brief);
    this.visitedCanonical.add(canonicalizePageUrl(state.lastUrl));
    for (const edge of state.routeEdges) {
      if (edge.kind === "executed" && isHtmlNavigationTarget(edge.to, allowedOrigins)) {
        this.visitedCanonical.add(canonicalizePageUrl(edge.to));
      }
    }
  }

  static async loadResumeTarget(runDir: string): Promise<ResumeTarget> {
    const [briefText, stateText] = await Promise.all([
      readFile(path.join(runDir, "brief.json"), "utf8"),
      readFile(path.join(runDir, "state.json"), "utf8"),
    ]);

    const brief = safeJsonParse<CrawlBrief>(briefText);
    const state = safeJsonParse<SessionState>(stateText);

    if (!brief) {
      throw new Error(`Could not parse brief.json in ${runDir}`);
    }

    if (!state) {
      throw new Error(`Could not parse state.json in ${runDir}`);
    }

    return { runDir, brief, state };
  }
}
