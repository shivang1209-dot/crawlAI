#!/usr/bin/env node
import "dotenv/config";
import { collectBrief, parseArgs, printHelp } from "./cli.js";
import { runCrawl } from "./orchestrator.js";
import { CrawlSession } from "./runtime/session.js";
import { logError, logInfo } from "./utils/logger.js";
async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.command === "help") {
        printHelp();
        return;
    }
    const resumeTarget = args.resumeDir
        ? await CrawlSession.loadResumeTarget(args.resumeDir)
        : undefined;
    const brief = resumeTarget
        ? resumeTarget.brief
        : await collectBrief(args.briefFile, args.sessionFile);
    logInfo(`${resumeTarget ? "Resuming" : "Starting"} crawl for ${brief.targetUrl}`);
    const session = await runCrawl({ brief, resumeTarget });
    logInfo(`Run complete. Artifacts saved to ${session.runDir}`);
    logInfo(`Report: ${session.reportFile}`);
}
main().catch((error) => {
    logError(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
