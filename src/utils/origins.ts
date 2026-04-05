import type { CrawlBrief } from "../types.js";

/**
 * Accepts a hostname, host:port, or full URL and returns its origin for allowlisting.
 */
export function parseHostOrUrlToOrigin(entry: string): string | null {
  const t = entry.trim();
  if (!t) {
    return null;
  }
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) {
      return new URL(t).origin;
    }
    return new URL(`https://${t}`).origin;
  } catch {
    return null;
  }
}

/** All origins the crawler may navigate to and follow (target, login, and optional extras). */
export function allowedOriginsFromBrief(brief: CrawlBrief): Set<string> {
  const s = new Set<string>();
  s.add(new URL(brief.targetUrl).origin);
  if (brief.loginUrl) {
    s.add(new URL(brief.loginUrl).origin);
  }
  for (const raw of brief.allowedExtraHosts ?? []) {
    const o = parseHostOrUrlToOrigin(raw);
    if (o) {
      s.add(o);
    }
  }
  return s;
}
