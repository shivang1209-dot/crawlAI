import test from "node:test";
import assert from "node:assert/strict";

import { extractJsonFromText } from "../dist/utils/json.js";

test("extractJsonFromText parses fenced JSON", () => {
  const parsed = extractJsonFromText('```json\n{"ok":true,"value":2}\n```');
  assert.deepEqual(parsed, { ok: true, value: 2 });
});

test("extractJsonFromText parses embedded JSON", () => {
  const parsed = extractJsonFromText('Model says: {"status":"continue","actions":[]}');
  assert.deepEqual(parsed, { status: "continue", actions: [] });
});
