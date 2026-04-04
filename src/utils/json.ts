export function safeJsonParse<T>(value: string): T | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function extractJsonFromText<T>(text: string): T | null {
  const direct = safeJsonParse<T>(text.trim());
  if (direct) {
    return direct;
  }

  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch?.[1]) {
    const codeBlockJson = safeJsonParse<T>(codeBlockMatch[1]);
    if (codeBlockJson) {
      return codeBlockJson;
    }
  }

  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return safeJsonParse<T>(text.slice(firstBrace, lastBrace + 1));
  }

  return null;
}
