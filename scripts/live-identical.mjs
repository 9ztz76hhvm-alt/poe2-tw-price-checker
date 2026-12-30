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

const TRADE_HOST = "https://pathofexile.tw";
const USER_AGENT = "Poe2TwPriceCheck/1.1.1 (+https://pathofexile.tw/trade2; unofficial price checker)";
const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-identical-")), () => settings);

const ITEMS = [
  ["rare-ring", "tests/fixtures/rare-ring.txt"],
  ["rare-bow", "tests/fixtures/rare-bow.txt"],
  ["magic-spear", "tests/fixtures/magic-spear.txt"],
];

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

function rolledValue(mod) {
  const text = String(mod.description || "");
  const described = text.match(/-?\d+(?:\.\d+)?/g) || [];
  if (!described.length) return undefined;
  if (described.length >= 2 && /至/.test(text)) {
    return (Number(described[0]) + Number(described[1])) / 2;
  }
  return Number(described[0]);
}

function statKey(id) {
  return String(id || "").replace(/^stat\./, "").replace(/^[a-z]+\./, "");
}

function listingHasRequiredMods(item, filters) {
  const mods = listingMods(item);
  const missing = [];
  for (const filter of filters.mods.filter((entry) => entry.enabled && entry.statId)) {
    const ids = (filter.altStatIds?.length ? filter.altStatIds : [filter.statId]).map(statKey);
    const found = mods.find((mod) => {
      const hash = String(mod.hash || "");
      if (!ids.includes(statKey(hash))) return false;
      if (filter.kind === "implicit") return hash.includes(".implicit.");
      if (filter.kind === "explicit") return !hash.includes(".implicit.");
      return hash.includes(`.${filter.kind}.`) || !hash.includes(".implicit.");
    });
    if (!found) {
      missing.push(filter.text);
      continue;
    }
    const value = rolledValue(found);
    if (filter.min != null && Number.isFinite(value) && value + 0.05 < filter.min) missing.push(`${filter.text} 低於下限`);
    if (filter.max != null && Number.isFinite(value) && value - 0.05 > filter.max) missing.push(`${filter.text} 高於上限`);
  }
  return missing;
}

function stripMarkup(text) {
  return String(text || "")
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1");
}

function listingToItemText(item, itemClass) {
  const rarity = item.rarity === "Unique" || item.frameType === 3 ? "傳奇" : item.rarity === "Magic" || item.frameType === 1 ? "魔法" : "稀有";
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
  const sockets = Array.isArray(item.sockets)
    ? item.sockets.map((socket) => socket.sColour || socket.attr || "S").join(" ")
    : item.sockets;
  if (sockets) lines.push(`插槽: ${sockets}`);
  if (item.corrupted) lines.push("已汙染");
  return `${lines.join("\n")}\n`;
}

async function sampleLiveRare(label, itemClass, baseType) {
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify({
      query: {
        status: { option: "securable" },
        type: baseType,
        stats: [{ type: "and", filters: [] }],
        filters: { type_filters: { filters: { rarity: { option: "rare" } } } },
      },
      sort: { price: "asc" },
    }),
  });
  const id = (search.result || [])[0];
  if (!id) throw new Error(`${label} 沒有可取樣的稀有掛單`);
  await delay(12000);
  const fetched = await tradeFetch(`/api/trade2/fetch/${id}?query=${encodeURIComponent(search.id)}&realm=poe2`);
  return listingToItemText(fetched.result[0].item, itemClass);
}

await client.ensureData(true);
const catalog = client.getCatalog();
const league = settings.league;
const report = [];

async function checkText(name, text) {
  const item = parseItemText(text, catalog);
  const filters = defaultSearchFilters(item, settings);
  const built = buildTradeQuery(item, catalog, settings, filters);
  const app = await client.checkClipboardText(text);
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify(built.body),
  });
  const looseBody = structuredClone(built.body);
  looseBody.query.stats = [{ type: "and", filters: [] }];
  await delay(12000);
  const loose = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify(looseBody),
  });
  const ids = (search.result || []).slice(0, 10);
  const fetched = ids.length
    ? await tradeFetch(`/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(search.id)}&realm=poe2`)
    : { result: [] };
  const officialLows = {};
  const mismatches = [];
  for (const row of fetched.result || []) {
    const amount = row?.listing?.price?.amount;
    const currency = row?.listing?.price?.currency;
    if (amount != null && currency && (officialLows[currency] == null || amount < officialLows[currency])) {
      officialLows[currency] = amount;
    }
    const missing = listingHasRequiredMods(row.item || {}, filters);
    if (missing.length) mismatches.push({ id: row.id, missing });
  }
  const headlineCurrency = app.sell?.headlineCurrency;
  const officialHeadline = headlineCurrency ? officialLows[headlineCurrency] : undefined;
  const row = {
    name,
    item: item.displayName || item.name,
    enabledMods: filters.mods.filter((mod) => mod.enabled).map((mod) => mod.text),
    usedStatCount: app.usedStatCount,
    relaxed: app.relaxed,
    appTotal: app.total,
    officialTotal: search.total,
    sameBaseTotal: loose.total,
    unmatchedMods: app.unmatchedMods || [],
    appLowest: app.sell?.lowestText || "",
    officialHeadlineLowest: officialHeadline ?? null,
    headlineCurrency,
    listingMismatches: mismatches.length,
    queryHasAllEnabledMods: built.usedStats.length >= filters.mods.filter((mod) => mod.enabled && mod.statId).length,
  };
  report.push(row);
  console.log(JSON.stringify(row, null, 2));
  await delay(12000);
  assert(app.relaxed === false, `${name} was silently relaxed`);
  assert(app.total === search.total, `${name} total mismatch app=${app.total} official=${search.total}`);
  assert(search.total <= loose.total, `${name} identical-mod total ${search.total} exceeded same-base total ${loose.total}`);
  assert(row.queryHasAllEnabledMods, `${name} query missing enabled mods`);
  assert(mismatches.length === 0, `${name} official listings missing required mods: ${JSON.stringify(mismatches)}`);
  if (app.sell?.lowestAmount != null && officialHeadline != null) {
    assert(app.sell.lowestAmount === officialHeadline, `${name} headline ${app.sell.lowestAmount} != official ${officialHeadline}`);
  }
}

for (const [name, file] of ITEMS) {
  await checkText(name, readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
}

const liveRing = await sampleLiveRare("live-ring", "戒指", "金光戒指");
await checkText("live-rare-ring", liveRing);
const liveBow = await sampleLiveRare("live-bow", "弓", "狂熱者之弓");
await checkText("live-rare-bow", liveBow);
const liveAmulet = await sampleLiveRare("live-amulet", "項鍊", "赤紅項鍊");
await checkText("live-rare-amulet", liveAmulet);

writeFileSync(new URL("../docs/live-identical-report.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.log("identical-mod TW comparison passed");
