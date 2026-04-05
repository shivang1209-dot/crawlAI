export type OllamaProviderMode = "cloud" | "local";

function toNumber(input: string | undefined, fallback: number): number {
  const value = Number.parseInt(input ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

export const DEFAULT_MAX_STEPS = toNumber(process.env.CRAWLAI_MAX_STEPS, 250);
export const DEFAULT_POLL_INTERVAL_MS = toNumber(
  process.env.CRAWLAI_POLL_INTERVAL_MS,
  2_000,
);
export const DEFAULT_MAX_RUNTIME_MS = toNumber(
  process.env.CRAWLAI_MAX_RUNTIME_MS,
  300_000,
);
export const DEFAULT_POST_ACTION_SETTLE_MS = toNumber(
  process.env.CRAWLAI_POST_ACTION_SETTLE_MS,
  500,
);
/** Max URLs from the discovery set shown to the planner (smaller = faster LLM calls). */
export const DEFAULT_COVERAGE_QUEUE_HINT_LIMIT = toNumber(
  process.env.CRAWLAI_COVERAGE_QUEUE_HINT_LIMIT,
  40,
);
export const DEFAULT_HEADLESS = process.env.CRAWLAI_HEADLESS === "true";
export const DEFAULT_NAVIGATION_TIMEOUT_MS = toNumber(
  process.env.CRAWLAI_NAVIGATION_TIMEOUT_MS,
  15_000,
);

/** Retries per browser action (e.g. navigate) after a failure. */
export const DEFAULT_ACTION_MAX_ATTEMPTS = toNumber(
  process.env.CRAWLAI_ACTION_MAX_ATTEMPTS,
  3,
);

/** Retries when the planner returns invalid JSON or HTTP errors. */
export const DEFAULT_PLANNER_MAX_ATTEMPTS = toNumber(
  process.env.CRAWLAI_PLANNER_MAX_ATTEMPTS,
  3,
);

/** Full login flow (load → fill → submit) retries when post-login checks fail. */
export const DEFAULT_LOGIN_FLOW_MAX_ATTEMPTS = toNumber(
  process.env.CRAWLAI_LOGIN_FLOW_MAX_ATTEMPTS,
  3,
);

export const DEFAULT_LOGIN_POST_SUBMIT_WAIT_MS = toNumber(
  process.env.CRAWLAI_LOGIN_POST_SUBMIT_WAIT_MS,
  5_000,
);

/** Extra wait for client-side router to leave the login hash (e.g. #/login → #/home). */
export const DEFAULT_LOGIN_HASH_WAIT_MS = toNumber(
  process.env.CRAWLAI_LOGIN_HASH_WAIT_MS,
  10_000,
);

export const OLLAMA_PROVIDER =
  (process.env.OLLAMA_PROVIDER?.toLowerCase() as OllamaProviderMode | undefined) ??
  "cloud";

export const OLLAMA_LOCAL_BASE_URL =
  process.env.OLLAMA_LOCAL_BASE_URL ?? "http://127.0.0.1:11434";

export const OLLAMA_CLOUD_BASE_URL =
  process.env.OLLAMA_CLOUD_BASE_URL ?? "https://ollama.com";

export const OLLAMA_MODEL =
  process.env.OLLAMA_MODEL ?? process.env.OLLAMA_CLOUD_MODEL ?? "qwen3.5";

export const OLLAMA_API_KEY =
  process.env.OLLAMA_API_KEY ?? process.env.OLLAMA_CLOUD_API_KEY ?? "";

export const OLLAMA_REQUEST_TIMEOUT_MS = toNumber(
  process.env.OLLAMA_REQUEST_TIMEOUT_MS,
  60_000,
);
