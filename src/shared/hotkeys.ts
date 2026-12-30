import { looksLikeItemText } from "./parser";

export interface HotkeyConflict {
  ok: boolean;
  message?: string;
  warning?: string;
}

const GAME_BINDS: Record<string, string> = {
  "CommandOrControl+D": "《流亡黯道 2》預設用 Ctrl+D 引爆地雷。若你有用地雷技能，請改查價熱鍵。",
  "CommandOrControl+Z": "《流亡黯道 2》預設用 Ctrl+Z 撿取物品。",
  "CommandOrControl+U": "《流亡黯道 2》預設用 Ctrl+U 開啟輿圖天賦。",
  "CommandOrControl+Q": "《流亡黯道 2》預設用 Ctrl+Q 切到第二組技能。",
  "CommandOrControl+E": "《流亡黯道 2》預設用 Ctrl+E 切到第二組技能。",
  "CommandOrControl+R": "《流亡黯道 2》預設用 Ctrl+R 切到第二組技能。",
  "CommandOrControl+T": "《流亡黯道 2》預設用 Ctrl+T 切到第二組技能。",
  "CommandOrControl+F": "《流亡黯道 2》預設用 Ctrl+F 切到第二組技能。",
};

export function normalizeAccelerator(value: string): string {
  return String(value || "")
    .replace(/\s+/g, "")
    .replace(/CmdOrCtrl/gi, "CommandOrControl")
    .replace(/(^|\+)Control(\+|$)/gi, "$1CommandOrControl$2")
    .replace(/(^|\+)Ctrl(\+|$)/gi, "$1CommandOrControl$2");
}

export function prettyHotkey(accelerator: string): string {
  return normalizeAccelerator(accelerator).replace("CommandOrControl", "Ctrl").replaceAll("+", "+");
}

export function validateHotkeyPair(priceHotkey: string, tradeHotkey: string): HotkeyConflict {
  const price = normalizeAccelerator(priceHotkey);
  const trade = normalizeAccelerator(tradeHotkey);
  if (!price) return { ok: false, message: "請設定查價熱鍵。" };
  if (!trade) return { ok: false, message: "請設定開啟交易站熱鍵。" };
  if (price.toLowerCase() === trade.toLowerCase()) {
    return { ok: false, message: "查價熱鍵與開啟交易站熱鍵不能相同。" };
  }
  const warning = [GAME_BINDS[price], GAME_BINDS[trade]].filter(Boolean).join(" ");
  return warning ? { ok: true, warning } : { ok: true };
}

export function tradeSearchHomeUrl(league: string): string {
  return `https://pathofexile.tw/trade2/search/poe2/${encodeURIComponent(league)}`;
}

export function tradeOpenTarget(text: string, league: string): { home: boolean; url: string } {
  const url = tradeSearchHomeUrl(league);
  if (!String(text || "").trim() || !looksLikeItemText(text)) {
    return { home: true, url };
  }
  return { home: false, url };
}
