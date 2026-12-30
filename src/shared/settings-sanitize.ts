import { DEFAULT_SETTINGS } from "./defaults";
import { migrateFontSize, normalizeFontSize } from "./font";
import { normalizeAccelerator, validateHotkeyPair } from "./hotkeys";
import {
  normalizeAutoHideSec,
  normalizeMascotPosition,
  normalizeMascotSize,
  normalizeMascotSkin,
  normalizePriceView,
} from "./mascot";
import { normalizeSort } from "./sort";
import type { AppSettings } from "./types";

export function sanitizeSettings(input: AppSettings): AppSettings {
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
    statTolerance: migratedStatTolerance(tolerance),
    junkChaosThreshold: migratedJunkThreshold(Number(input.junkChaosThreshold)),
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
    fontSize: normalizeFontSize(input.fontSize),
    fontSizeMigrated: Boolean(input.fontSizeMigrated),
    showListingDetails: Boolean(input.showListingDetails),
    priceView: normalizePriceView(input.priceView),
    searchMode: input.searchMode === "base" ? "base" : "normal",
    mascotSkin: normalizeMascotSkin(input.mascotSkin),
    mascotAutoHideSec: normalizeAutoHideSec(input.mascotAutoHideSec),
    mascotSize: normalizeMascotSize(input.mascotSize),
    mascotPosition: normalizeMascotPosition(input.mascotPosition),
  };
}

/** 舊預設 0.9 會把詞綴下限打成約值。已存的 0.9 改回 1，也就是用這件的實際數值。 */
function migratedJunkThreshold(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_SETTINGS.junkChaosThreshold;
  return Math.round(value * 100) / 100;
}

function migratedStatTolerance(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.statTolerance;
  const clamped = Math.min(1, Math.max(0.5, value));
  if (Math.abs(clamped - 0.9) < 1e-9) return 1;
  return clamped;
}
