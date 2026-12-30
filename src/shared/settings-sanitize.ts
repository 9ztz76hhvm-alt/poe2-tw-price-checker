import { DEFAULT_SETTINGS } from "./defaults";
import { normalizeFontSize } from "./font";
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
    statTolerance: Number.isFinite(tolerance) ? Math.min(1, Math.max(0.5, tolerance)) : DEFAULT_SETTINGS.statTolerance,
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
    showListingDetails: Boolean(input.showListingDetails),
    priceView: normalizePriceView(input.priceView),
    searchMode: input.searchMode === "base" ? "base" : "normal",
    mascotSkin: normalizeMascotSkin(input.mascotSkin),
    mascotAutoHideSec: normalizeAutoHideSec(input.mascotAutoHideSec),
    mascotSize: normalizeMascotSize(input.mascotSize),
    mascotPosition: normalizeMascotPosition(input.mascotPosition),
  };
}
