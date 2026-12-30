import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, TRADE_HOST } from "../src/shared/defaults";
import { tradeOpenTarget, tradeSearchHomeUrl, validateHotkeyPair } from "../src/shared/hotkeys";
import { tradeSearchUrl } from "../src/shared/query";

const rareRing = readFileSync(new URL("./fixtures/rare-ring.txt", import.meta.url), "utf8");
const league = "瓦爾克拉斯征服者";
const home = "https://pathofexile.tw/trade2/search/poe2/%E7%93%A6%E7%88%BE%E5%85%8B%E6%8B%89%E6%96%AF%E5%BE%81%E6%9C%8D%E8%80%85";

describe("熱鍵與台服網址", () => {
  it("預設開啟交易站熱鍵是 Ctrl+Shift+D，且不與查價熱鍵相同", () => {
    expect(DEFAULT_SETTINGS.hotkey).toBe("CommandOrControl+D");
    expect(DEFAULT_SETTINGS.tradeHotkey).toBe("CommandOrControl+Shift+D");
    const pair = validateHotkeyPair(DEFAULT_SETTINGS.hotkey, DEFAULT_SETTINGS.tradeHotkey);
    expect(pair.ok).toBe(true);
    expect(pair.warning || "").not.toMatch(/Ctrl\+Shift\+D/);
  });

  it("兩個熱鍵相同時判定衝突", () => {
    const result = validateHotkeyPair("CommandOrControl+D", "Control+D");
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/不能相同/);
  });

  it("沒有物品文字時改開目前聯盟的台服搜尋頁", () => {
    expect(tradeOpenTarget("", league)).toEqual({ home: true, url: home });
    expect(tradeOpenTarget("   ", league)).toEqual({ home: true, url: home });
    expect(tradeOpenTarget("這不是物品文字", league)).toEqual({ home: true, url: home });
    expect(tradeOpenTarget(rareRing, league).home).toBe(false);
  });

  it("交易站網址只指向台服 pathofexile.tw", () => {
    expect(TRADE_HOST).toBe("https://pathofexile.tw");
    expect(tradeSearchHomeUrl(league)).toBe(home);
    expect(tradeSearchUrl("標準模式", "abc")).toMatch(/^https:\/\/pathofexile\.tw\/trade2\/search\/poe2\//);
    expect(tradeSearchUrl("標準模式", "abc")).not.toMatch(/pathofexile\.com/);
  });
});
