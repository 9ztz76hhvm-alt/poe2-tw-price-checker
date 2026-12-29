import type { AppSettings } from "./types";

export const TRADE_HOST = "https://pathofexile.tw";
export const USER_AGENT =
  "Poe2TwPriceCheck/1.0.0 (+https://pathofexile.tw/trade2; unofficial price checker)";

export const DEFAULT_SETTINGS: AppSettings = {
  league: "瓦爾克拉斯征服者",
  hotkey: "CommandOrControl+D",
  status: "securable",
  includeRareStats: true,
  statTolerance: 0.8,
  requireGameFocus: true,
  gameTitleHints: ["流亡黯道", "Path of Exile 2", "Path of Exile"],
  poesessid: "",
  fetchCount: 10,
};
