const STATIC_PATH_EXT =
  /\.(png|jpe?g|gif|webp|svg|ico|avif|woff2?|ttf|eot|css|js|map)$/i;

const NEXT_META_PREFIXES = ["/_next/", "/_vercel/"];

/**
 * Normalize URLs so Next.js RSC fetches and duplicate query strings
 * map to one "page" for coverage tracking.
 */
export function canonicalizePageUrl(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.delete("_rsc");
    let path = u.pathname;
    if (path.length > 1 && path.endsWith("/")) {
      path = path.replace(/\/+$/, "");
      u.pathname = path;
    }
    if (u.searchParams.toString() === "") {
      u.search = "";
    }
    return u.toString();
  } catch {
    return url;
  }
}

export function resolveHref(href: string, base: string): string {
  return new URL(href, base).toString();
}

export function siteOriginFromBriefTarget(targetUrl: string): string {
  return new URL(targetUrl).origin;
}

export function isHtmlNavigationTarget(url: string, siteOrigin: string): boolean {
  try {
    const u = new URL(url);
    if (u.origin !== siteOrigin) {
      return false;
    }
    const p = u.pathname.toLowerCase();
    for (const prefix of NEXT_META_PREFIXES) {
      if (p.startsWith(prefix)) {
        return false;
      }
    }
    if (STATIC_PATH_EXT.test(u.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sortUrlsForCoverageQueue(urls: readonly string[]): string[] {
  return [...urls].sort((a, b) => a.localeCompare(b, "en"));
}

export function pickUnvisitedNavigationTargets(input: {
  discoveredRawUrls: readonly string[];
  visitedCanonical: ReadonlySet<string>;
  siteOrigin: string;
  abandonedCanonical?: ReadonlySet<string>;
}): string[] {
  const candidates = new Set<string>();
  const skip = input.abandonedCanonical;
  for (const raw of input.discoveredRawUrls) {
    if (!isHtmlNavigationTarget(raw, input.siteOrigin)) {
      continue;
    }
    const c = canonicalizePageUrl(raw);
    if (!isHtmlNavigationTarget(c, input.siteOrigin)) {
      continue;
    }
    if (input.visitedCanonical.has(c)) {
      continue;
    }
    if (skip?.has(c)) {
      continue;
    }
    candidates.add(c);
  }
  return sortUrlsForCoverageQueue(Array.from(candidates));
}

export function actionsIncludeNavigateTo(
  actions: ReadonlyArray<{ type: string; url?: string }>,
  targetCanonical: string,
  resolveHref: (href: string) => string,
): boolean {
  for (const a of actions) {
    if (a.type === "navigate" && a.url) {
      try {
        if (canonicalizePageUrl(resolveHref(a.url)) === targetCanonical) {
          return true;
        }
      } catch {
        /* ignore */
      }
    }
  }
  return false;
}
