import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import { tradeSearchHomeUrl, validateHotkeyPair } from "../src/shared/hotkeys";
import { TRADE_HOST } from "../src/shared/defaults";
import { tradeSearchUrl } from "../src/shared/query";

describe("熱鍵與台服網址", () => {
  it("預設開啟交易站熱鍵是 Ctrl+Shift+D，且不與查價熱鍵相同", () => {
    expect(DEFAULT_SETTINGS.hotkey).toBe("CommandOrControl+D");
    expect(DEFAULT_SETTINGS.tradeHotkey).toBe("CommandOrControl+Shift+D");
    expect(validateHotkeyPair(DEFAULT_SETTINGS.hotkey, DEFAULT_SETTINGS.tradeHotkey).ok).toBe(true);
  });

  it("兩個熱鍵相同時判定衝突", () => {
    const result = validateHotkeyPair("CommandOrControl+D", "Control+D");
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/不能相同/);
  });

  it("交易站網址只指向台服 pathofexile.tw", () => {
    expect(TRADE_HOST).toBe("https://pathofexile.tw");
    expect(tradeSearchHomeUrl("瓦爾克拉斯征服者")).toBe(
      "https://pathofexile.tw/trade2/search/poe2/%E7%93%A6%E7%88%BE%E5%85%8B%E6%8B%89%E6%96%AF%E5%BE%81%E6%9C%8D%E8%80%85",
    );
    expect(tradeSearchUrl("標準模式", "abc")).toMatch(/^https:\/\/pathofexile\.tw\/trade2\/search\/poe2\//);
    expect(tradeSearchUrl("標準模式", "abc")).not.toMatch(/pathofexile\.com/);
  });
});
