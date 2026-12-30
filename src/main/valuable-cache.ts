import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ValuableReport } from "../shared/valuable";

const MAX_ENTRIES = 20;

export function valuableCachePath(userData: string): string {
  return join(userData, "valuable-cache.json");
}

export function loadValuableCache(userData: string): Record<string, ValuableReport> {
  try {
    const raw = JSON.parse(readFileSync(valuableCachePath(userData), "utf8")) as Record<string, ValuableReport>;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function saveValuableCache(userData: string, cache: Record<string, ValuableReport>): void {
  const entries = Object.entries(cache).slice(-MAX_ENTRIES);
  mkdirSync(userData, { recursive: true });
  writeFileSync(valuableCachePath(userData), JSON.stringify(Object.fromEntries(entries), null, 2), "utf8");
}
