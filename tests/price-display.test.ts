/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { groupSummaryText, renderGroupSummaryHtml, sellSpeechHtml } from "../src/shared/price-display";
import { buildSellSummary } from "../src/shared/sell";
import { buildCheapList } from "../src/shared/cheap-list";
import { groupAndSortListings } from "../src/shared/sort";
import type { CurrencyPanel, PriceCheckResult, PriceListing } from "../src/shared/types";

const rendererDir = join(__dirname, "../src/renderer");

const panel: CurrencyPanel = {
  league: "瓦爾克拉斯征服者",
  fetchedAt: "",
  unit: "exalted",
  unitName: "崇高石",
  source: "trade2-exchange",
  sourceNote: "",
  rates: [
    { id: "exalted", name: "崇高石", exaltedPerUnit: 1 },
    { id: "chaos", name: "混沌石", exaltedPerUnit: 50 },
    { id: "divine", name: "神聖石", exaltedPerUnit: 820 },
  ],
};

function listing(amount: number, currency: string, account: string): PriceListing {
  const names: Record<string, string> = { chaos: "混沌石", divine: "神聖石" };
  const rates: Record<string, number> = { chaos: 50, divine: 820 };
  return {
    amount,
    currency,
    currencyName: names[currency] || currency,
    account,
    itemName: "金光戒指",
    itemLevel: 80,
    convertedAmount: amount * (rates[currency] || 1),
  };
}

function sampleResult(): PriceCheckResult {
  const listings = [
    listing(10, "chaos", "a"),
    listing(15, "chaos", "b"),
    listing(30, "chaos", "c"),
    listing(4, "divine", "d"),
    listing(5, "divine", "e"),
  ];
  const arranged = groupAndSortListings(listings, { view: "grouped", key: "price", dir: "asc" }, panel);
  const sell = buildSellSummary({
    total: listings.length,
    listings: arranged.listings,
    groups: arranged.groups,
    exchange: [],
    itemIsCurrency: false,
    relaxed: false,
    usedStatCount: 4,
    panel,
  });
  return {
    ok: true,
    item: {
      raw: "",
      itemClass: "戒指",
      rarity: "rare",
      rarityText: "稀有",
      name: "龍災 螺旋",
      baseType: "金光戒指",
      displayName: "龍災 螺旋",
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
    league: "瓦爾克拉斯征服者",
    total: listings.length,
    listings: arranged.listings,
    groups: arranged.groups,
    exchange: [],
    querySummary: [],
    relaxChanges: [],
    unmatchedMods: [],
    sort: { view: "grouped", key: "price", dir: "asc" },
    filters: {
      status: "securable",
      indexed: "",
      collapse: false,
      baseMode: "base",
      searchMode: "normal",
      rarityEnabled: true,
      itemLevel: { enabled: false },
      quality: { enabled: false },
      runeSockets: { enabled: true, min: 0, max: 0 },
      corrupted: "false",
      gemLevel: { enabled: false },
      gemQuality: { enabled: false },
      waystoneTier: { enabled: false },
      mapItemRarity: { enabled: false },
      mapPackSize: { enabled: false },
      mapMonsterRarity: { enabled: false },
      mapDropChance: { enabled: false },
      mapMagicMonsters: { enabled: false },
      pseudoMode: false,
      mods: [],
      pseudos: [],
    },
    usedStatCount: 4,
    relaxed: false,
    sell,
    cheapList: buildCheapList(arranged.listings, panel, sell.ignoredOutliers),
    currencyPanel: panel,
    notes: [],
    tradeUrl: "https://pathofexile.tw/trade2/search/poe2/test",
  };
}

function assertNoMedianWords(text: string) {
  expect(text).not.toContain("中位");
  expect(text).not.toContain("平均");
}

async function loadOverlay(result: PriceCheckResult) {
  document.documentElement.innerHTML = readFileSync(join(rendererDir, "overlay.html"), "utf8").replace(/<link[^>]*>/g, "");
  let overlayHandler: ((payload: unknown) => void) | undefined;
  (window as unknown as { poe2: Record<string, unknown> }).poe2 = {
    getUiSettings: async () => ({ fontSize: "large", showListingDetails: false }),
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
  return document.body.innerText || document.body.textContent || "";
}

async function loadMascot(html: string, text: string) {
  document.documentElement.innerHTML = readFileSync(join(rendererDir, "mascot.html"), "utf8").replace(/<link[^>]*>/g, "");
  let mascotHandler: ((payload: unknown) => void) | undefined;
  (window as unknown as { poe2: Record<string, unknown> }).poe2 = {
    getUiSettings: async () => ({ fontSize: "large", mascotSkin: "girl", mascotAutoHideSec: 0 }),
    onUiSettings: () => undefined,
    onMascotState: (handler: (payload: unknown) => void) => {
      mascotHandler = handler;
    },
    copyText: async () => undefined,
    setSearchMode: () => undefined,
    relaxSearch: () => undefined,
    installUpdate: () => undefined,
    openUpdateDownload: () => undefined,
    openFullOverlay: () => undefined,
    hideMascot: () => undefined,
    setMascotInteractive: () => undefined,
    mascotHover: () => undefined,
  };
  window.eval(readFileSync(join(rendererDir, "font.js"), "utf8"));
  window.eval(readFileSync(join(rendererDir, "mascot.js"), "utf8"));
  mascotHandler?.({ mood: "happy", html, text, searchMode: "normal" });
  return document.getElementById("speech")?.textContent || "";
}

describe("畫面只顯示真實掛單價", () => {
  it("分組摘要用最低與第二低，不含中位或平均", () => {
    const result = sampleResult();
    const chaos = result.groups.find((group) => group.currency === "chaos")!;
    expect(groupSummaryText(chaos)).toBe("最低 10 · 第二低 15 · 3 位賣家");
    const html = renderGroupSummaryHtml(chaos);
    expect(html).toContain("最低 10");
    expect(html).toContain("第二低 15");
    expect(html).toContain("10 混沌石");
    expect(html).toContain("15 混沌石");
    expect(html).toContain("30 混沌石");
    assertNoMedianWords(html);
    expect(result.sell.lowestText).toBe("10 混沌石");
    expect(result.sell.secondLowestText).toBe("15 混沌石");
    expect(result.sell.suggestedText).toBe("9 混沌石");
    assertNoMedianWords(result.sell.rule);
    assertNoMedianWords(result.sell.speech);
  });

  it("浮窗實際渲染後沒有中位或平均", async () => {
    const text = await loadOverlay(sampleResult());
    expect(text).toContain("前 10 便宜");
    expect(text).toContain("1 神聖石 = 820 崇高石");
    expect(text).toContain("10 混沌石");
    expect(text).toContain("≈ 500 崇高石");
    expect(text).toContain("4 神聖石");
    expect(text).toContain("依通貨分組");
    expect(text).not.toContain("3 位賣家");
    expect(text).toContain("最低賣");
    expect(text).toContain("建議掛");
    expect(text).toContain("複製");
    expect(text).not.toContain("加入提醒");
    document.getElementById("groups-toggle")?.dispatchEvent(new window.Event("click"));
    const opened = document.body.innerText || document.body.textContent || "";
    expect(opened).toContain("最低 10");
    expect(opened).toContain("第二低 15");
    expect(opened).toContain("3 位賣家");
    assertNoMedianWords(text);
    assertNoMedianWords(document.body.innerHTML);
  });

  it("附加範圍詞綴會保留原文，並標示交易站用的平均值", async () => {
    const result = sampleResult();
    result.filters.mods = [
      {
        key: "explicit-0",
        text: "附加 2 至 49 閃電傷害",
        kind: "explicit",
        kindLabel: "隨機",
        statId: "explicit.stat_3336890334",
        unmatched: false,
        enabled: true,
        min: 25.5,
        values: [2, 49],
        rangeAverage: true,
      },
    ];
    const text = await loadOverlay(result);
    expect(text).toContain("附加 2 至 49 閃電傷害");
    const title = `${document.querySelector(".mod-text")?.getAttribute("title") || ""} ${document.querySelector("[data-mod-min]")?.getAttribute("title") || ""}`;
    expect(title).toContain("平均 ≥ 25.5（交易站規則）");
    expect(text).not.toContain("中位");
    expect(result.sell.speech).not.toContain("平均");
  });

  it("小價對話框實際渲染後沒有中位或平均", async () => {
    const result = sampleResult();
    const html = sellSpeechHtml(result.sell);
    const text = await loadMascot(html, result.sell.speech);
    expect(text).toContain("最低賣 10 混沌石");
    expect(text).toContain("第二低 15 混沌石");
    expect(text).toContain("建議掛 9 混沌石");
    assertNoMedianWords(text);
    assertNoMedianWords(html);
  });

  it("略過誤標時，浮窗第一眼寫出最低價與已略過", async () => {
    const listings = [
      listing(1, "chaos", "a"),
      listing(5, "divine", "b"),
      listing(65, "divine", "c"),
      listing(87, "divine", "d"),
      listing(120, "divine", "e"),
    ];
    const arranged = groupAndSortListings(listings, { view: "grouped", key: "price", dir: "asc" }, panel);
    const sell = buildSellSummary({
      total: listings.length,
      listings: arranged.listings,
      groups: arranged.groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 5,
      panel,
    });
    const result = sampleResult();
    result.listings = arranged.listings;
    result.groups = arranged.groups;
    result.total = listings.length;
    result.sell = sell;
    result.currencyPanel = panel;
    result.cheapList = buildCheapList(arranged.listings, panel, sell.ignoredOutliers);
    const text = await loadOverlay(result);
    expect(text.includes("最低 1 混沌石") || (text.includes("最低賣") && text.includes("1 混沌石"))).toBe(true);
    expect(text).toContain("（疑似誤標，已略過）");
    expect(text).toContain("4 神聖石");
    expect(text).toContain("前 10 便宜");
    expect(text).toContain("1 混沌石");
    expect(text).toContain("疑似誤標");
    expect(text).toContain("≈ 50 崇高石");
    expect(text).toContain("≈ 5 神聖石");
    expect(text).toContain("1 神聖石 = 820 崇高石");
    expect(text).not.toContain("64 神聖石");
    const html = sellSpeechHtml(sell);
    expect(html).toContain("最低 1 混沌石");
    expect(html).toContain("（疑似誤標，已略過）");
    expect(html).toContain("4 神聖石");
  });
});
