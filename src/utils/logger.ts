export function logInfo(message: string): void {
  console.log(`[crawlai] ${message}`);
}

export function logWarn(message: string): void {
  console.warn(`[crawlai] WARN: ${message}`);
}

export function logError(message: string): void {
  console.error(`[crawlai] ERROR: ${message}`);
}
