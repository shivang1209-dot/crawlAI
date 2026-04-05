import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { appendNdjson, ensureDir, slugify, writeJson } from "../utils/fs.js";
import { safeJsonParse } from "../utils/json.js";
import { buildMermaidGraph, dedupeRouteEdges } from "../utils/routeGraph.js";
import { allowedOriginsFromBrief } from "../utils/origins.js";
import { canonicalizePageUrl, isHtmlNavigationTarget, pickUnvisitedNavigationTargets, } from "../utils/urlCoverage.js";
export class CrawlSession {
    runDir;
    observationsDir;
    screenshotsDir;
    eventsFile;
    reportFile;
    stateFile;
    graphJsonFile;
    graphMermaidFile;
    authStateFile;
    brief;
    discoveredUrls = new Set();
    visitedCanonical = new Set();
    abandonedNavigationCanonical = new Set();
    facts = new Set();
    actionLog = [];
    routeEdges = [];
    stepsExecuted = 0;
    lastUrl;
    constructor(input) {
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
            }
            else {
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
    async init() {
        await ensureDir(this.runDir);
        await ensureDir(this.observationsDir);
        await ensureDir(this.screenshotsDir);
        await writeJson(path.join(this.runDir, "brief.json"), this.brief);
        await this.flushState();
        await this.flushGraph();
    }
    getNextStepNumber() {
        return this.stepsExecuted + 1;
    }
    getResumeState() {
        return {
            stepsExecuted: this.stepsExecuted,
            lastUrl: this.lastUrl,
            discoveredUrls: Array.from(this.discoveredUrls),
            visitedCanonicalUrls: Array.from(this.visitedCanonical).sort((a, b) => a.localeCompare(b, "en")),
            abandonedNavigationCanonicalUrls: Array.from(this.abandonedNavigationCanonical).sort((a, b) => a.localeCompare(b, "en")),
            facts: Array.from(this.facts),
            actionLog: [...this.actionLog],
            routeEdges: dedupeRouteEdges(this.routeEdges),
            authStatePath: this.authStateFile,
        };
    }
    async recordObservation(observation) {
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
        await writeJson(path.join(this.observationsDir, `step-${String(observation.step).padStart(3, "0")}.json`), observation);
        await this.appendEvent({
            type: "observation",
            step: observation.step,
            timestamp: observation.timestamp,
            payload: observation,
        });
        await this.flushState();
        await this.flushGraph();
    }
    async recordDecision(step, decision) {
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
    async recordAction(step, result, previousUrl) {
        this.lastUrl = result.url;
        this.actionLog.push(`[${result.timestamp}] ${result.ok ? "OK" : "ERR"} ${result.action.type} -> ${result.message}`);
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
    async recordSummary(summary) {
        await this.appendEvent({
            type: "summary",
            step: summary.stepsExecuted,
            timestamp: new Date().toISOString(),
            payload: summary,
        });
    }
    getDiscoveredUrls() {
        return Array.from(this.discoveredUrls);
    }
    getUnvisitedNavigationTargets() {
        return pickUnvisitedNavigationTargets({
            discoveredRawUrls: this.getDiscoveredUrls(),
            visitedCanonical: this.visitedCanonical,
            allowedOrigins: allowedOriginsFromBrief(this.brief),
            abandonedCanonical: this.abandonedNavigationCanonical,
        });
    }
    async recordCoverageNavigationAbandoned(canonicalUrl, detail, attempts) {
        this.abandonedNavigationCanonical.add(canonicalUrl);
        this.facts.add(`Abandoned navigation after ${String(attempts)} failed attempts: ${canonicalUrl} — ${detail}`);
        await this.flushState();
    }
    async recordStepRecoverableError(step, message) {
        const ts = new Date().toISOString();
        this.actionLog.push(`[${ts}] WARN step ${String(step)} (recovered) -> ${message}`);
        this.facts.add(`Recovered error at step ${String(step)}: ${message}`);
        await this.flushState();
    }
    getFacts() {
        return Array.from(this.facts);
    }
    getActionLog() {
        return [...this.actionLog];
    }
    async writeReport(markdown) {
        await writeFile(this.reportFile, markdown, "utf8");
    }
    async appendEvent(event) {
        await appendNdjson(this.eventsFile, event);
    }
    async flushState() {
        await writeJson(this.stateFile, this.getResumeState());
    }
    async flushGraph() {
        const edges = dedupeRouteEdges(this.routeEdges);
        await writeJson(this.graphJsonFile, { edges });
        await writeFile(this.graphMermaidFile, buildMermaidGraph(edges), "utf8");
    }
    seedVisitedFromLegacyResumeState(state) {
        const allowedOrigins = allowedOriginsFromBrief(this.brief);
        this.visitedCanonical.add(canonicalizePageUrl(state.lastUrl));
        for (const edge of state.routeEdges) {
            if (edge.kind === "executed" && isHtmlNavigationTarget(edge.to, allowedOrigins)) {
                this.visitedCanonical.add(canonicalizePageUrl(edge.to));
            }
        }
    }
    static async loadResumeTarget(runDir) {
        const [briefText, stateText] = await Promise.all([
            readFile(path.join(runDir, "brief.json"), "utf8"),
            readFile(path.join(runDir, "state.json"), "utf8"),
        ]);
        const brief = safeJsonParse(briefText);
        const state = safeJsonParse(stateText);
        if (!brief) {
            throw new Error(`Could not parse brief.json in ${runDir}`);
        }
        if (!state) {
            throw new Error(`Could not parse state.json in ${runDir}`);
        }
        return { runDir, brief, state };
    }
}
