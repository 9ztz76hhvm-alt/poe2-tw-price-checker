import type { AppSettings } from "./types";

export const TRADE_HOST = "https://pathofexile.tw";
export const USER_AGENT =
  "Poe2TwPriceCheck/1.2.1 (+https://pathofexile.tw/trade2; unofficial price checker)";

export const DEFAULT_SETTINGS: AppSettings = {
  league: "瓦爾克拉斯征服者",
  hotkey: "CommandOrControl+D",
  tradeHotkey: "CommandOrControl+Shift+D",
  status: "securable",
  includeRareStats: true,
  statTolerance: 1,
  junkChaosThreshold: 1,
  requireGameFocus: true,
  gameTitleHints: ["流亡黯道", "Path of Exile 2", "Path of Exile"],
  poesessid: "",
  fetchCount: 10,
  sortView: "grouped",
  sortKey: "price",
  sortDir: "asc",
  fontSize: "xlarge",
  fontSizeMigrated: true,
  showListingDetails: false,
  priceView: "mascot",
  searchMode: "normal",
  mascotSkin: "girl",
  mascotAutoHideSec: 12,
  mascotSize: "medium",
  mascotPosition: "bottom-right",
};

export const COMMON_CURRENCY_IDS = [
  "divine",
  "exalted",
  "chaos",
  "chance",
  "regal",
  "alch",
  "vaal",
  "annul",
  "gcp",
  "fracturing-orb",
  "mirror",
  "artificers",
] as const;
