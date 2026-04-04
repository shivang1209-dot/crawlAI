import type { AgentDecision, CrawlBrief, PageObservation } from "../types.js";

export interface PlannerDecisionContext {
  brief: CrawlBrief;
  observation: PageObservation;
  discoveredUrls: string[];
  facts: string[];
  recentResults: string[];
  /** Canonical same-origin pages not yet loaded (BFS-style hint). */
  coverageQueueHint: string[];
  unvisitedPageEstimate: number;
}

export interface PlannerSummaryContext {
  brief: CrawlBrief;
  discoveredUrls: string[];
  facts: string[];
  actionLog: string[];
}

export interface PlannerProvider {
  decide(context: PlannerDecisionContext): Promise<AgentDecision>;
  summarize(context: PlannerSummaryContext): Promise<string>;
}
