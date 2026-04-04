export function safeJsonParse(value) {
    if (typeof value !== "string" || value.trim() === "") {
        return null;
    }
    try {
        return JSON.parse(value);
    }
    catch {
        return null;
    }
}
export function extractJsonFromText(text) {
    const direct = safeJsonParse(text.trim());
    if (direct) {
        return direct;
    }
    const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch?.[1]) {
        const codeBlockJson = safeJsonParse(codeBlockMatch[1]);
        if (codeBlockJson) {
            return codeBlockJson;
        }
    }
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        return safeJsonParse(text.slice(firstBrace, lastBrace + 1));
    }
    return null;
}
