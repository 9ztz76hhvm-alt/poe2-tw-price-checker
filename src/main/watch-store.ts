import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WATCH_LIMIT, watchExpired, watchExpiryIso, type PriceWatch } from "../shared/watches";

export interface WatchFile {
  intervalMin: number;
  pausedReason: string;
  watches: PriceWatch[];
}

export function watchStorePath(userData: string): string {
  return join(userData, "watches.json");
}

export function loadWatches(userData: string): WatchFile {
  try {
    const raw = JSON.parse(readFileSync(watchStorePath(userData), "utf8")) as Partial<WatchFile>;
    return {
      intervalMin: Number(raw.intervalMin) || 5,
      pausedReason: String(raw.pausedReason || ""),
      watches: Array.isArray(raw.watches) ? raw.watches.map(normalizeWatch).filter((watch) => !watchExpired(watch)).slice(0, WATCH_LIMIT) : [],
    };
  } catch {
    return { intervalMin: 5, pausedReason: "", watches: [] };
  }
}

export function saveWatches(userData: string, file: WatchFile): WatchFile {
  const clean: WatchFile = {
    intervalMin: file.intervalMin,
    pausedReason: file.pausedReason || "",
    watches: file.watches.map(normalizeWatch).filter((watch) => !watchExpired(watch)).slice(0, WATCH_LIMIT),
  };
  mkdirSync(userData, { recursive: true });
  writeFileSync(watchStorePath(userData), JSON.stringify(clean, null, 2), "utf8");
  return clean;
}

function normalizeWatch(watch: PriceWatch): PriceWatch {
  const createdAt = watch.createdAt || new Date().toISOString();
  return {
    ...watch,
    kind: watch.kind === "sell" ? "sell" : "buy",
    createdAt,
    expiresAt: watch.expiresAt || watchExpiryIso(createdAt),
  };
}
