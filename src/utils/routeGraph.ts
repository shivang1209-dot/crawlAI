import { createHash } from "node:crypto";

import type { RouteEdge } from "../types.js";

function nodeId(url: string): string {
  return `N${createHash("sha1").update(url).digest("hex").slice(0, 12)}`;
}

function shortLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname || "/"}${parsed.search}${parsed.hash}` || "/";
  } catch {
    return url;
  }
}

export function dedupeRouteEdges(edges: RouteEdge[]): RouteEdge[] {
  const unique = new Map<string, RouteEdge>();

  for (const edge of edges) {
    const key = `${edge.kind}|${edge.via}|${edge.from}|${edge.to}`;
    if (!unique.has(key)) {
      unique.set(key, edge);
    }
  }

  return Array.from(unique.values());
}

export function buildMermaidGraph(edges: RouteEdge[]): string {
  const deduped = dedupeRouteEdges(edges);
  const lines = ["graph TD"];
  const knownNodes = new Set<string>();

  for (const edge of deduped) {
    const fromId = nodeId(edge.from);
    const toId = nodeId(edge.to);

    if (!knownNodes.has(fromId)) {
      lines.push(`  ${fromId}["${shortLabel(edge.from)}"]`);
      knownNodes.add(fromId);
    }

    if (!knownNodes.has(toId)) {
      lines.push(`  ${toId}["${shortLabel(edge.to)}"]`);
      knownNodes.add(toId);
    }

    lines.push(`  ${fromId} -->|"${edge.via}"| ${toId}`);
  }

  return lines.join("\n");
}
