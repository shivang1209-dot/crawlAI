import { DEFAULT_ACTION_MAX_ATTEMPTS, DEFAULT_COVERAGE_QUEUE_HINT_LIMIT, DEFAULT_MAX_STEPS, DEFAULT_MAX_RUNTIME_MS, DEFAULT_PLANNER_MAX_ATTEMPTS, DEFAULT_POLL_INTERVAL_MS, } from "./config.js";
import { OllamaPlanner } from "./agent/ollama.js";
import { BrowserRuntime } from "./runtime/browser.js";
import { CrawlSession } from "./runtime/session.js";
import { logInfo, logWarn } from "./utils/logger.js";
import { actionsIncludeNavigateTo, canonicalizePageUrl, resolveHref, } from "./utils/urlCoverage.js";
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function describeResult(action, ok, message) {
    return `${ok ? "SUCCESS" : "FAIL"} ${action.type}: ${message}`;
}
function createFallbackDecision(unvisited) {
    return {
        status: "continue",
        confidence: 0,
        rationale: "Planner failed after retries; using minimal fallback actions.",
        summary: "Continuing with coverage navigation or idle wait.",
        extractedFacts: [],
        actions: unvisited.length > 0
            ? [{ type: "navigate", url: unvisited[0] }]
            : [{ type: "wait", ms: 2000 }],
    };
}
async function executeActionWithRetries(input) {
    const { runtime, session, step, action, maxAttempts } = input;
    const previousUrl = runtime.getCurrentUrl();
    let result = await runtime.executeAction(action);
    let attempt = 1;
    while (!result.ok && attempt < maxAttempts) {
        attempt += 1;
        logWarn(`Retry ${String(attempt)}/${String(maxAttempts)} for ${action.type}: ${result.message}`);
        await sleep(350 * attempt);
        result = await runtime.executeAction(action);
    }
    await session.recordAction(step, result, previousUrl);
    logInfo(describeResult(action, result.ok, result.message));
    if (!result.ok && action.type === "navigate" && action.url) {
        try {
            const targetCanonical = canonicalizePageUrl(resolveHref(action.url, previousUrl));
            await session.recordCoverageNavigationAbandoned(targetCanonical, result.message, maxAttempts);
        }
        catch {
            /* malformed navigate href */
        }
    }
}
export async function runCrawl(options) {
    const planner = options.planner ?? new OllamaPlanner();
    const resumeTarget = options.resumeTarget;
    const brief = options.brief ?? resumeTarget?.brief;
    if (!brief) {
        throw new Error("A crawl brief or resume target is required.");
    }
    const session = new CrawlSession({
        brief,
        runDir: resumeTarget?.runDir,
        state: resumeTarget?.state,
    });
    const maxRuntimeMs = typeof brief.maxRuntimeMs === "number" && brief.maxRuntimeMs > 0
        ? brief.maxRuntimeMs
        : DEFAULT_MAX_RUNTIME_MS;
    const runStartedAt = Date.now();
    const runtime = new BrowserRuntime({
        brief,
        screenshotsDir: session.screenshotsDir,
        authStatePath: session.authStateFile,
        resumeState: resumeTarget?.state,
        loginPlanner: planner,
    });
    await session.init();
    await runtime.launch();
    try {
        const startStep = session.getNextStepNumber();
        const endStep = startStep + DEFAULT_MAX_STEPS - 1;
        for (let step = startStep; step <= endStep; step += 1) {
            if (Date.now() - runStartedAt >= maxRuntimeMs) {
                logInfo(`Reached max runtime of ${String(Math.round(maxRuntimeMs / 1000))}s; finalizing crawl.`);
                break;
            }
            try {
                const startedAt = Date.now();
                logInfo(`Capturing observation for step ${step}.`);
                const observation = await runtime.captureObservation(step);
                await session.recordObservation(observation);
                const unvisited = session.getUnvisitedNavigationTargets();
                const coverageQueueHint = unvisited.slice(0, DEFAULT_COVERAGE_QUEUE_HINT_LIMIT);
                logInfo(`Requesting next action plan from Ollama for step ${step}.`);
                let decision;
                let lastPlannerErr;
                for (let pa = 1; pa <= DEFAULT_PLANNER_MAX_ATTEMPTS; pa += 1) {
                    try {
                        decision = await planner.decide({
                            brief,
                            observation,
                            discoveredUrls: session.getDiscoveredUrls(),
                            facts: session.getFacts(),
                            recentResults: session.getActionLog().slice(-12),
                            coverageQueueHint,
                            unvisitedPageEstimate: unvisited.length,
                        });
                        if (!Array.isArray(decision.actions)) {
                            lastPlannerErr = "Planner response missing actions array.";
                            decision = undefined;
                        }
                        else {
                            break;
                        }
                    }
                    catch (error) {
                        lastPlannerErr =
                            error instanceof Error ? error.message : String(error);
                        logWarn(`Planner attempt ${String(pa)}/${String(DEFAULT_PLANNER_MAX_ATTEMPTS)} failed: ${lastPlannerErr}`);
                    }
                    if (pa < DEFAULT_PLANNER_MAX_ATTEMPTS) {
                        await sleep(500 * pa);
                    }
                }
                if (!decision) {
                    logWarn(`Planner unavailable after ${String(DEFAULT_PLANNER_MAX_ATTEMPTS)} attempts (${lastPlannerErr ?? "unknown"}); using fallback.`);
                    decision = createFallbackDecision(unvisited);
                }
                await session.recordDecision(step, decision);
                logInfo(`${decision.summary} (confidence ${decision.confidence})`);
                const currentUrl = runtime.getCurrentUrl();
                let actions = decision.actions.slice(0, 3);
                if (unvisited.length > 0) {
                    const nextTarget = unvisited[0];
                    if (!actionsIncludeNavigateTo(actions, nextTarget, (href) => resolveHref(href, currentUrl))) {
                        actions = [
                            { type: "navigate", url: nextTarget },
                            ...actions,
                        ].slice(0, 3);
                        logInfo(`Injected coverage navigate -> ${nextTarget}`);
                    }
                }
                if (actions.length === 0) {
                    if (unvisited.length > 0) {
                        actions = [{ type: "navigate", url: unvisited[0] }];
                        logWarn("Planner returned no actions; falling back to coverage navigate.");
                    }
                    else {
                        logWarn("Planner returned no actions; stopping the crawl.");
                        break;
                    }
                }
                for (const action of actions) {
                    if (action.type === "finish") {
                        const remaining = session.getUnvisitedNavigationTargets();
                        if (remaining.length > 0) {
                            logInfo(`Ignoring finish (${action.reason}): ${String(remaining.length)} page(s) still unvisited.`);
                            continue;
                        }
                        await finalizeRun({
                            brief,
                            planner,
                            runtime,
                            session,
                            completed: true,
                        });
                        return session;
                    }
                    await executeActionWithRetries({
                        runtime,
                        session,
                        step,
                        action,
                        maxAttempts: DEFAULT_ACTION_MAX_ATTEMPTS,
                    });
                }
                if (decision.status === "complete") {
                    const remaining = session.getUnvisitedNavigationTargets();
                    if (remaining.length === 0) {
                        await finalizeRun({
                            brief,
                            planner,
                            runtime,
                            session,
                            completed: true,
                        });
                        return session;
                    }
                    logInfo(`Planner suggested complete but ${String(remaining.length)} page(s) remain; continuing.`);
                }
                const elapsed = Date.now() - startedAt;
                const remainingBudget = maxRuntimeMs - (Date.now() - runStartedAt);
                const remainder = Math.min(DEFAULT_POLL_INTERVAL_MS - elapsed, remainingBudget);
                if (remainder > 0) {
                    logInfo(`Waiting ${Math.ceil(remainder / 1000)}s before the next poll.`);
                    await sleep(remainder);
                }
            }
            catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                logWarn(`Step ${String(step)} error (crawl continues): ${msg}`);
                await session.recordStepRecoverableError(step, msg);
                await sleep(1000);
            }
        }
        await finalizeRun({
            brief,
            planner,
            runtime,
            session,
            completed: false,
        });
        return session;
    }
    finally {
        await runtime.close();
    }
}
async function finalizeRun(input) {
    const resumeState = input.session.getResumeState();
    const summary = {
        completed: input.completed,
        finalUrl: input.runtime.getCurrentUrl(),
        discoveredUrls: resumeState.discoveredUrls,
        notes: resumeState.facts,
        stepsExecuted: resumeState.stepsExecuted,
    };
    let report;
    try {
        report = await input.planner.summarize({
            brief: input.brief,
            discoveredUrls: summary.discoveredUrls,
            facts: summary.notes,
            actionLog: input.session.getActionLog(),
        });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report = [
            "# Crawl report",
            "",
            "## Goal",
            input.brief.objective,
            "",
            "## Coverage",
            `Visited ${summary.discoveredUrls.length} URLs.`,
            "",
            "## Findings",
            ...summary.notes.map((note) => `- ${note}`),
            "",
            "## Next steps",
            `- Review route graph and observations in ${input.session.runDir}.`,
            `- Re-run with --resume ${input.session.runDir} if deeper coverage is needed.`,
            `- Model-generated summary failed: ${message}`,
        ].join("\n");
    }
    await input.session.writeReport(report);
    await input.session.recordSummary(summary);
    return summary;
}
