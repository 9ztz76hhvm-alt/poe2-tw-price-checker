/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PriceCheckResult } from "../src/shared/types";

const rendererDir = join(__dirname, "../src/renderer");

function sampleResult(): PriceCheckResult {
  return {
    ok: true,
    item: {
      raw: "",
      itemClass: "頭部",
      rarity: "rare",
      rarityText: "稀有",
      name: "測試盔",
      baseType: "鐵盔",
      displayName: "測試盔",
      identified: true,
      corrupted: false,
      mirrored: false,
      sanctified: false,
      fractured: false,
      sockets: "",
      runeSockets: 0,
      mods: [],
      warnings: [],
    },
    filters: {
      searchMode: "normal",
      corrupted: "any",
      mods: [
        {
          key: "explicit-0",
          text: "+40 最大生命",
          kind: "explicit",
          kindLabel: "隨機",
          unmatched: false,
          enabled: true,
          min: 40,
          values: [40],
        },
        {
          key: "explicit-1",
          text: "減少 15% 能力值需求",
          kind: "explicit",
          kindLabel: "隨機",
          unmatched: false,
          enabled: true,
          max: -15,
          values: [15],
        },
      ],
    },
    listings: [],
    groups: [],
    exchange: [],
    total: 0,
    league: "瓦爾克拉斯征服者",
    tradeUrl: "",
    relaxed: false,
  } as PriceCheckResult;
}

async function loadOverlay(result: PriceCheckResult) {
  document.documentElement.innerHTML = readFileSync(join(rendererDir, "overlay.html"), "utf8").replace(/<link[^>]*>/g, "");
  let overlayHandler: ((payload: unknown) => void) | undefined;
  (window as unknown as { poe2: Record<string, unknown> }).poe2 = {
    getUiSettings: async () => ({ fontSize: "xlarge", showListingDetails: false }),
    onUiSettings: () => undefined,
    onOverlayState: (handler: (payload: unknown) => void) => {
      overlayHandler = handler;
    },
    closeOverlay: () => undefined,
    openCurrencyPanel: () => undefined,
    openTrade: () => undefined,
    setListingDetails: async () => undefined,
    setSearchMode: async () => result,
    copyText: async () => undefined,
    relaxSearch: async () => result,
    runValuable: async () => null,
    cancelValuable: () => undefined,
    getValuableCache: async () => null,
    onValuableProgress: () => undefined,
    addWatch: async () => undefined,
    addSellWatch: async () => undefined,
    openWatchList: () => undefined,
  };
  window.eval(readFileSync(join(rendererDir, "font.js"), "utf8"));
  window.eval(readFileSync(join(rendererDir, "overlay.js"), "utf8"));
  overlayHandler?.({ status: "result", result, searching: false });
}

describe("詞綴一列與上限欄", () => {
  it("預設只顯示一個數值欄，越低越好的詞綴顯示上限，點顯示上限才出現上限欄", async () => {
    await loadOverlay(sampleResult());
    expect(document.querySelector("[data-mod-min='0']")).toBeTruthy();
    expect(document.querySelector("[data-mod-max='0']")).toBeNull();
    expect(document.querySelector("[data-mod-min='1']")).toBeNull();
    expect(document.querySelector("[data-mod-max='1']")).toBeTruthy();
    expect(document.getElementById("show-max-toggle")?.textContent).toBe("顯示上限");
    document.getElementById("show-max-toggle")?.dispatchEvent(new window.Event("click"));
    expect(document.querySelector("[data-mod-min='0']")).toBeTruthy();
    expect(document.querySelector("[data-mod-max='0']")).toBeTruthy();
    expect(document.querySelector("[data-mod-min='1']")).toBeTruthy();
    expect(document.querySelector("[data-mod-max='1']")).toBeTruthy();
    expect(document.getElementById("show-max-toggle")?.textContent).toBe("隱藏上限");
  });
});
