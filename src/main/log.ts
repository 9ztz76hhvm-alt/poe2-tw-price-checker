import { app } from "electron";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export function logDirectory(): string {
  try {
    return join(app.getPath("documents"), "流亡黯道2台服查價");
  } catch {
    return join(process.cwd(), "流亡黯道2台服查價");
  }
}

export function logFilePath(): string {
  return join(logDirectory(), "查價記錄.log");
}

function fallbackLogPath(): string {
  try {
    return join(app.getPath("userData"), "查價記錄.log");
  } catch {
    return join(process.cwd(), "查價記錄.log");
  }
}

export function logLine(message: string, extra?: unknown): void {
  const suffix =
    extra === undefined
      ? ""
      : ` ${typeof extra === "string" ? extra : safeJson(extra)}`;
  const line = `${new Date().toISOString()} ${message}${suffix}\n`;
  for (const file of [logFilePath(), fallbackLogPath()]) {
    try {
      mkdirSync(join(file, ".."), { recursive: true });
      appendFileSync(file, line, "utf8");
    } catch {
      // Keep going so a locked Documents folder does not hide the other copy.
    }
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
