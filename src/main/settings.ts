import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import { normalizeAccelerator, validateHotkeyPair } from "../shared/hotkeys";
import { normalizeSort } from "../shared/sort";
import type { AppSettings } from "../shared/types";

function settingsPath(): string {
  return join(app.getPath("userData"), "settings.json");
}

export function loadSettings(): AppSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), "utf8")) as Partial<AppSettings>;
    return sanitize({ ...DEFAULT_SETTINGS, ...raw });
  } catch {
    return { ...DEFAULT_SETTINGS, gameTitleHints: [...DEFAULT_SETTINGS.gameTitleHints] };
  }
}

export function saveSettings(next: AppSettings): AppSettings {
  const clean = sanitize(next);
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(settingsPath(), JSON.stringify(clean, null, 2), "utf8");
  return clean;
}

export function sanitize(input: AppSettings): AppSettings {
  const tolerance = Number(input.statTolerance);
  const fetchCount = Number(input.fetchCount);
  const sort = normalizeSort({ view: input.sortView, key: input.sortKey, dir: input.sortDir });
  const hotkey = normalizeAccelerator(String(input.hotkey || DEFAULT_SETTINGS.hotkey)) || DEFAULT_SETTINGS.hotkey;
  let tradeHotkey =
    normalizeAccelerator(String(input.tradeHotkey || DEFAULT_SETTINGS.tradeHotkey)) || DEFAULT_SETTINGS.tradeHotkey;
  if (!validateHotkeyPair(hotkey, tradeHotkey).ok) {
    tradeHotkey = DEFAULT_SETTINGS.tradeHotkey === hotkey ? "CommandOrControl+Shift+F" : DEFAULT_SETTINGS.tradeHotkey;
  }
  return {
    league: String(input.league || DEFAULT_SETTINGS.league),
    hotkey,
    tradeHotkey,
    status: ["securable", "available", "online", "any"].includes(input.status)
      ? input.status
      : DEFAULT_SETTINGS.status,
    includeRareStats: Boolean(input.includeRareStats),
    statTolerance: Number.isFinite(tolerance) ? Math.min(1, Math.max(0.5, tolerance)) : 0.8,
    requireGameFocus: Boolean(input.requireGameFocus),
    gameTitleHints:
      Array.isArray(input.gameTitleHints) && input.gameTitleHints.length
        ? input.gameTitleHints.map(String)
        : [...DEFAULT_SETTINGS.gameTitleHints],
    poesessid: String(input.poesessid || "").trim(),
    fetchCount: Number.isFinite(fetchCount) ? Math.min(10, Math.max(5, Math.round(fetchCount))) : 10,
    sortView: sort.view,
    sortKey: sort.key,
    sortDir: sort.dir,
  };
}
