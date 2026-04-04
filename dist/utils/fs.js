import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
export async function ensureDir(dirPath) {
    await mkdir(dirPath, { recursive: true });
}
export async function writeJson(filePath, data) {
    await ensureDir(path.dirname(filePath));
    await writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}
export async function appendNdjson(filePath, data) {
    await ensureDir(path.dirname(filePath));
    await writeFile(filePath, `${JSON.stringify(data)}\n`, {
        encoding: "utf8",
        flag: "a",
    });
}
export function slugify(value) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40);
}
