import test from "node:test";
import assert from "node:assert/strict";

import { buildMermaidGraph, dedupeRouteEdges } from "../dist/utils/routeGraph.js";

test("dedupeRouteEdges removes duplicate edges", () => {
  const edges = dedupeRouteEdges([
    { from: "https://example.com", to: "https://example.com/about", kind: "discovered", via: "link" },
    { from: "https://example.com", to: "https://example.com/about", kind: "discovered", via: "link" },
  ]);

  assert.equal(edges.length, 1);
});

test("buildMermaidGraph renders nodes and edges", () => {
  const graph = buildMermaidGraph([
    { from: "https://example.com", to: "https://example.com/about", kind: "executed", via: "navigate" },
  ]);

  assert.match(graph, /graph TD/);
  assert.match(graph, /navigate/);
  assert.match(graph, /about/);
});
