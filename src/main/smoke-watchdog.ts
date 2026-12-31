import { app } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { logLine } from "./log";

const DEFAULT_SMOKE_TIMEOUT_MS = 12 * 60 * 1000;

let smokeStep = "process-start";
let watchdog: NodeJS.Timeout | null = null;
let finished = false;

export function smokeOutPath(): string {
  const arg = process.argv.find((item) => item.startsWith("--smoke-out="));
  if (arg) return arg.slice("--smoke-out=".length);
  return process.env.POE2_SMOKE_OUT || "";
}

export function smokeProgressPath(): string {
  const out = smokeOutPath();
  if (out) return `${out}.progress.json`;
  try {
    return join(app.getPath("userData"), "smoke-progress.json");
  } catch {
    return "";
  }
}

export function getSmokeStep(): string {
  return smokeStep;
}

export function setSmokeStep(step: string): void {
  smokeStep = step;
  const payload = { step, at: new Date().toISOString() };
  const progress = smokeProgressPath();
  if (progress) {
    try {
      mkdirSync(dirname(progress), { recursive: true });
      writeFileSync(progress, `${JSON.stringify(payload)}\n`, "utf8");
    } catch {
      // Progress is diagnostic only.
    }
  }
  process.stdout.write(`smoke-step ${step}\n`);
  logLine("煙霧測試步驟", payload);
}

export function smokeTimeoutMs(): number {
  const raw = Number(process.env.POE2_SMOKE_TIMEOUT_MS || DEFAULT_SMOKE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SMOKE_TIMEOUT_MS;
}

function writeTimeoutReport(): void {
  const report = {
    ok: false,
    started: true,
    stuckStep: smokeStep,
    errors: [`煙霧測試逾時，停在：${smokeStep}`],
  };
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const out = smokeOutPath();
  if (out) {
    try {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, json, "utf8");
    } catch {
      // Harness can still read the progress file.
    }
  }
  process.stdout.write(json);
  logLine("煙霧測試逾時", report);
}

export function startSmokeWatchdog(): void {
  if (watchdog) return;
  setSmokeStep("process-start");
  watchdog = setTimeout(() => {
    if (finished) return;
    writeTimeoutReport();
    app.exit(1);
  }, smokeTimeoutMs());
}

export function finishSmokeWatchdog(): void {
  finished = true;
  if (watchdog) {
    clearTimeout(watchdog);
    watchdog = null;
  }
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超過 ${ms}ms 仍未完成`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
