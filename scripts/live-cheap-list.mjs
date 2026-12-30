import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");
const { defaultSearchFilters } = require("../dist/shared/filters.js");
const { parseItemText } = require("../dist/shared/parser.js");
const { buildTradeQuery } = require("../dist/shared/query.js");
const { listingsFromFetch } = require("../dist/shared/prices.js");
const { groupAndSortListings } = require("../dist/shared/sort.js");
const { buildCheapList } = require("../dist/shared/cheap-list.js");

const TRADE_HOST = "https://pathofexile.tw";
const USER_AGENT = "Poe2TwPriceCheck/1.2.1 (+https://pathofexile.tw/trade2; unofficial price checker)";
const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-cheap-")), () => settings);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tradeFetch(path, init = {}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${TRADE_HOST}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        Origin: TRADE_HOST,
        Referer: `${TRADE_HOST}/trade2`,
        "X-Requested-With": "XMLHttpRequest",
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(25000),
    });
    const json = await response.json();
    if (response.status === 429) {
      await delay(65000);
      continue;
    }
    if (!response.ok || json.error) {
      throw new Error(json.error?.message || `HTTP ${response.status} ${path}`);
    }
    return json;
  }
  throw new Error(`交易站流量限制中：${path}`);
}

function listingMods(item) {
  return [
    ...(item.implicitMods || []),
    ...(item.explicitMods || []),
    ...(item.runeMods || []),
    ...(item.enchantMods || []),
    ...(item.craftedMods || []),
    ...(item.fracturedMods || []),
    ...(item.desecratedMods || []),
    ...(item.sanctumMods || []),
  ];
}

function stripMarkup(text) {
  return String(text || "")
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1");
}

function listingToItemText(item, itemClass) {
  const rarity = item.rarity === "Magic" || item.rarity === "magic" ? "魔法" : "稀有";
  const lines = [
    `物品種類: ${itemClass}`,
    `稀有度: ${rarity}`,
    item.name || item.typeLine || item.baseType,
    item.baseType || item.typeLine,
    "--------",
    `物品等級: ${item.ilvl || 1}`,
    "--------",
  ];
  const pushMods = (mods, tag) => {
    for (const mod of mods || []) {
      const text = stripMarkup(mod.description || mod);
      if (text) lines.push(tag ? `${text} (${tag})` : text);
    }
  };
  pushMods(item.implicitMods, "implicit");
  pushMods(item.runeMods, "rune");
  pushMods(item.enchantMods, "enchant");
  pushMods(item.explicitMods, "");
  pushMods(item.craftedMods, "crafted");
  pushMods(item.fracturedMods, "fractured");
  pushMods(item.desecratedMods, "desecrated");
  if (item.corrupted) lines.push("已汙染");
  return `${lines.join("\n")}\n`;
}

async function sampleLive(label, itemClass, baseType, rarity) {
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify({
      query: {
        status: { option: "securable" },
        type: baseType,
        stats: [{ type: "and", filters: [] }],
        filters: { type_filters: { filters: { rarity: { option: rarity } } } },
      },
      sort: { price: "asc" },
    }),
  });
  const id = (search.result || [])[0];
  if (!id) throw new Error(`${label} 沒有可取樣的掛單`);
  await delay(12000);
  const fetched = await tradeFetch(`/api/trade2/fetch/${id}?query=${encodeURIComponent(search.id)}&realm=poe2`);
  return listingToItemText(fetched.result[0].item, itemClass);
}

function sellerDedupKeepOrder(listings) {
  const best = new Map();
  listings.forEach((listing, index) => {
    const key = `${listing.currency}::${listing.account || `anon-${index}`}`;
    const current = best.get(key);
    if (!current || listing.amount < current.amount) best.set(key, listing);
  });
  const kept = new Set([...best.values()]);
  return listings.filter((listing) => kept.has(listing));
}

function rowKey(row) {
  return `${row.amount} ${row.currency}`;
}

function compareCheapLists(appRows, officialRows) {
  const mismatches = [];
  if (appRows.length !== officialRows.length) {
    mismatches.push(`筆數 ${appRows.length} != ${officialRows.length}`);
  }
  const n = Math.min(appRows.length, officialRows.length);
  let index = 0;
  while (index < n) {
    const appValue = appRows[index].convertedExalted;
    const officialValue = officialRows[index].convertedExalted;
    const tie = appValue != null && officialValue != null && Math.abs(appValue - officialValue) < 0.011;
    if (!tie) {
      if (rowKey(appRows[index]) !== rowKey(officialRows[index])) {
        mismatches.push(`第 ${index + 1} 筆 ${rowKey(appRows[index])} != ${rowKey(officialRows[index])}`);
      }
      index += 1;
      continue;
    }
    let end = index + 1;
    while (
      end < n &&
      appRows[end].convertedExalted != null &&
      officialRows[end].convertedExalted != null &&
      Math.abs(appRows[end].convertedExalted - appValue) < 0.011 &&
      Math.abs(officialRows[end].convertedExalted - officialValue) < 0.011
    ) {
      end += 1;
    }
    const appTie = appRows.slice(index, end).map(rowKey).sort();
    const officialTie = officialRows.slice(index, end).map(rowKey).sort();
    if (appTie.join("|") !== officialTie.join("|")) {
      mismatches.push(`第 ${index + 1}-${end} 筆同價內容不同：${appTie.join("、")} != ${officialTie.join("、")}`);
    }
    index = end;
  }
  return mismatches;
}

await client.ensureData(true);
const catalog = client.getCatalog();
const league = settings.league;
const report = [];

async function checkItem(name, text, expectMode) {
  const item = parseItemText(text, catalog);
  const filters = defaultSearchFilters(item, { ...settings, searchMode: expectMode || "normal" });
  if (expectMode === "base") filters.searchMode = "base";
  const built = buildTradeQuery(item, catalog, settings, filters);
  const previousMode = settings.searchMode;
  settings.searchMode = expectMode === "base" ? "base" : "normal";
  const app = await client.checkClipboardText(text, filters);
  settings.searchMode = previousMode;
  assert(app.ok, `${name} 查價失敗`);
  assert(String(app.tradeUrl || "").startsWith("https://pathofexile.tw/"), `${name} 網址不是台服`);
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(app.league || league)}`, {
    method: "POST",
    body: JSON.stringify(built.body),
  });
  const ids = (search.result || []).slice(0, 10);
  await delay(12000);
  const fetched = ids.length
    ? (await tradeFetch(`/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(search.id)}&realm=poe2`)).result || []
    : [];
  const officialListings = listingsFromFetch(fetched, catalog);
  const arranged = groupAndSortListings(officialListings, { view: "grouped", key: "price", dir: "asc" }, app.currencyPanel);
  const officialCheap = buildCheapList(arranged.listings, app.currencyPanel, app.sell?.ignoredOutliers || 0);
  const convertedOfficial = officialListings.map((listing) => {
    const converted = arranged.listings.find((entry) => entry.id && entry.id === listing.id);
    return converted || listing;
  });
  const officialSearchRows = sellerDedupKeepOrder(convertedOfficial).slice(0, 10).map((listing, index) => ({
    rank: index + 1,
    amount: listing.amount,
    currency: listing.currency,
    priceText: `${listing.amount} ${listing.currencyName}`,
    convertedExalted: listing.convertedAmount ?? null,
  }));
  const appRows = app.cheapList?.rows || [];
  const mismatches = [
    ...compareCheapLists(appRows, officialCheap.rows),
    ...compareCheapLists(appRows, officialSearchRows).map((line) => `官方搜尋順序 ${line}`),
  ];
  const currencies = [...new Set(appRows.map((row) => row.currency))];
  const officialOrder = officialListings.map((listing) => `${listing.amount} ${listing.currency}`);
  const convertedOrder = [...officialListings]
    .filter((listing) => listing.convertedAmount != null || true)
    .map((listing) => listing);
  const row = {
    name,
    item: item.displayName || item.name,
    searchMode: app.filters?.searchMode,
    total: app.total,
    officialTotal: search.total,
    currencies,
    multiCurrency: currencies.length > 1,
    rateText: app.cheapList?.rateText || "",
    app: appRows.map((entry) => ({
      rank: entry.rank,
      price: entry.priceText,
      equivalent: entry.equivalentText,
      itemLevel: entry.itemLevel ?? null,
      skipped: entry.skippedOutlier,
      convertedExalted: entry.convertedExalted,
    })),
    official: officialCheap.rows.map((entry) => ({
      rank: entry.rank,
      price: entry.priceText,
      equivalent: entry.equivalentText,
      convertedExalted: entry.convertedExalted,
    })),
    officialSearchOrder: officialOrder,
    mismatches,
  };
  report.push(row);
  console.log(JSON.stringify(row, null, 2));
  assert(app.total === search.total, `${name} total mismatch app=${app.total} official=${search.total}`);
  assert(appRows.length > 0, `${name} 沒有可對照的前 10 便宜清單`);
  assert(mismatches.length === 0, `${name} cheap list mismatches: ${mismatches.join("; ")}`);
  void convertedOrder;
}

async function checkLive(name, itemClass, baseType, rarity, mode) {
  const text = await sampleLive(name, itemClass, baseType, rarity);
  await checkItem(name, text, mode);
}

const ringText = readFileSync(new URL("../tests/fixtures/rare-ring.txt", import.meta.url), "utf8");

await checkItem("rare-ring", ringText, "normal");
await delay(12000);
await checkLive("live-rare-ring", "戒指", "金光戒指", "rare", "normal");
await delay(12000);
await checkLive("live-rare-amulet", "項鍊", "赤紅項鍊", "rare", "normal");
await delay(12000);
await checkLive("live-magic-spear", "長矛", "宏偉長矛", "magic", "base");
await delay(12000);
await checkLive("live-magic-ring", "戒指", "金光戒指", "magic", "base");

const mismatchCount = report.reduce((sum, row) => sum + row.mismatches.length, 0);
const multi = report.filter((row) => row.multiCurrency).length;
assert(report.length >= 5, "live cheap-list items < 5");
assert(report.every((row) => (row.app || []).length > 0), "有樣本沒有前 10 便宜清單");
assert(multi >= 1, "沒有跨通貨樣本");
assert(report.some((row) => row.searchMode === "base"), "沒有底材樣本");
assert(report.some((row) => row.searchMode !== "base"), "沒有稀有樣本");
writeFileSync(new URL("../docs/live-cheap-list-report.json", import.meta.url), `${JSON.stringify({ mismatchCount, report }, null, 2)}\n`);
console.log(`cheap-list TW comparison passed, mismatches=${mismatchCount}, items=${report.length}, multiCurrency=${multi}`);
