export type CrawlMode = "authenticated" | "unauthenticated";

export interface CrawlBrief {
  targetUrl: string;
  applicationDescription: string;
  crawlMode: CrawlMode;
  /** Optional browser proxy (for example http://127.0.0.1:8080 when running through ZAP). */
  proxyServer?: string;
  /** Ignore TLS errors when intercepting HTTPS through a proxy such as ZAP. */
  ignoreHttpsErrors?: boolean;
  /** Maximum wall-clock runtime for the crawl. */
  maxRuntimeMs?: number;
  loginUrl?: string;
  /** Legacy key/value hints; optional if credentialsPrompt is set. */
  credentials: Record<string, string>;
  /** Natural-language login details; mapped to fields on the login page via the planner. */
  credentialsPrompt?: string;
  objective: string;
  postLoginUrl?: string;
  postLoginSelector?: string;
  sessionFile?: string;
  /**
   * Additional hostnames or origins to treat as in-scope (e.g. CDN app, API gateway on another domain).
   * Each entry can be a hostname (`api.example.com`), `host:port`, or full URL — see utils/origins.ts.
   */
  allowedExtraHosts?: string[];
}

export interface ActionableElement {
  selector: string;
  tagName: string;
  role: string;
  text: string;
  href?: string;
  name?: string;
  type?: string;
  placeholder?: string;
}

export interface PageObservation {
  timestamp: string;
  step: number;
  url: string;
  title: string;
  textExcerpt: string;
  headings: string[];
  forms: FormObservation[];
  sameOriginLinks: ActionableElement[];
  buttons: ActionableElement[];
  inputs: ActionableElement[];
  recentRequests: NetworkObservation[];
  spaSignals: string[];
  screenshotPath: string;
}

export type AgentAction =
  | { type: "navigate"; url: string }
  | { type: "click"; selector: string }
  | { type: "back" }
  | { type: "fill"; selector: string; value: string }
  | { type: "select"; selector: string; value: string }
  | { type: "press"; selector: string; key: string }
  | { type: "scroll"; pixels: number }
  | { type: "wait"; ms: number }
  | { type: "finish"; reason: string };

export interface AgentDecision {
  status: "continue" | "complete" | "blocked";
  confidence: number;
  rationale: string;
  summary: string;
  extractedFacts: string[];
  actions: AgentAction[];
}

export interface ActionResult {
  action: AgentAction;
  ok: boolean;
  message: string;
  url: string;
  timestamp: string;
}

export interface CrawlEvent {
  type: "observation" | "decision" | "action" | "summary";
  step: number;
  timestamp: string;
  payload: unknown;
}

export interface RunSummary {
  completed: boolean;
  finalUrl: string;
  discoveredUrls: string[];
  notes: string[];
  stepsExecuted: number;
}

export interface NetworkObservation {
  method: string;
  resourceType: string;
  status?: number;
  url: string;
}

export interface FormObservation {
  selector: string;
  method: string;
  action: string;
  fields: Array<{
    selector: string;
    name?: string;
    type?: string;
    placeholder?: string;
    label?: string;
  }>;
}

export interface RouteEdge {
  from: string;
  to: string;
  kind: "discovered" | "executed";
  via: string;
}

export interface SessionState {
  stepsExecuted: number;
  lastUrl: string;
  discoveredUrls: string[];
  /** Canonical page URLs we have loaded in the browser (see utils/urlCoverage). */
  visitedCanonicalUrls?: string[];
  /** Canonical URLs skipped after repeated navigation failures. */
  abandonedNavigationCanonicalUrls?: string[];
  facts: string[];
  actionLog: string[];
  routeEdges: RouteEdge[];
  authStatePath?: string;
}

export interface ResumeTarget {
  runDir: string;
  brief: CrawlBrief;
  state: SessionState;
}
