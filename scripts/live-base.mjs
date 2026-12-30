import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");
const { defaultSearchFilters } = require("../dist/shared/filters.js");
const { parseItemText } = require("../dist/shared/parser.js");
const { buildTradeQuery } = require("../dist/shared/query.js");
const { dropCheapOutliers, undercutPrice } = require("../dist/shared/sell.js");

const TRADE_HOST = "https://pathofexile.tw";
const USER_AGENT = "Poe2TwPriceCheck/1.1.1 (+https://pathofexile.tw/trade2; unofficial price checker)";
const settings = { ...DEFAULT_SETTINGS, searchMode: "normal" };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-base-")), () => settings);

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

function stripMarkup(text) {
  return String(text || "")
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1");
}

function listingToItemText(item, itemClass) {
  const lines = [
    `物品種類: ${itemClass}`,
    "稀有度: 魔法",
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

function listingMods(item) {
  return [
    ...(item.implicitMods || []),
    ...(item.explicitMods || []),
    ...(item.runeMods || []),
    ...(item.enchantMods || []),
    ...(item.craftedMods || []),
    ...(item.fracturedMods || []),
    ...(item.desecratedMods || []),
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
    const found = mods.find((mod) => ids.includes(statKey(String(mod.hash || ""))));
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

function exaltedRate(currency, panel) {
  if (currency === "exalted") return 1;
  const rate = panel?.rates?.find((entry) => entry.id === currency)?.exaltedPerUnit;
  return rate != null && Number.isFinite(rate) && rate > 0 ? rate : null;
}

function officialSuggestion(ranked) {
  const outliers = dropCheapOutliers(ranked.map((entry) => entry.exalted));
  let real = ranked[outliers.ignored] || ranked[0] || null;
  if (!real) return { real: null, suggested: null };
  let suggested = undercutPrice(real.amount);
  const second = ranked[1];
  if (second && real.amount > 0) {
    let value = real.exalted * (suggested / real.amount);
    if (value > second.exalted + 1e-6) {
      real = second;
      suggested = undercutPrice(second.amount);
      value = second.amount > 0 ? second.exalted * (suggested / second.amount) : second.exalted;
      if (value > second.exalted + 1e-6) suggested = second.amount;
    }
  }
  return { real, suggested };
}

function rankOfficial(rows, panel) {
  const best = new Map();
  rows.forEach((row, index) => {
    const amount = row?.listing?.price?.amount;
    const currency = row?.listing?.price?.currency;
    const rate = exaltedRate(currency, panel);
    if (amount == null || !currency || rate == null) return;
    const account = row?.listing?.account?.name || `anon-${index}`;
    const key = `${currency}::${account}`;
    const current = best.get(key);
    if (!current || amount < current.amount) {
      best.set(key, { amount, currency, exalted: Math.round(amount * rate * 100) / 100 });
    }
  });
  return [...best.values()].sort((a, b) => a.exalted - b.exalted || a.amount - b.amount);
}

await client.ensureData(true);
const catalog = client.getCatalog();
const league = settings.league;
const report = [];

async function sampleMagic(label, itemClass, baseType) {
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify({
      query: {
        status: { option: "securable" },
        type: baseType,
        stats: [{ type: "and", filters: [] }],
        filters: {
          type_filters: { filters: { rarity: { option: "magic" } } },
          misc_filters: { filters: { corrupted: { option: "false" } } },
        },
      },
      sort: { price: "asc" },
    }),
  });
  const id = (search.result || [])[0];
  if (!id) throw new Error(`${label} 沒有可取樣的魔法掛單`);
  await delay(12000);
  const fetched = await tradeFetch(`/api/trade2/fetch/${id}?query=${encodeURIComponent(search.id)}&realm=poe2`);
  return listingToItemText(fetched.result[0].item, itemClass);
}

async function checkText(name, text) {
  const item = parseItemText(text, catalog);
  const filters = defaultSearchFilters(item, settings);
  const built = buildTradeQuery(item, catalog, settings, filters);
  const query = built.body.query;
  const app = await client.checkClipboardText(text);
  await delay(12000);
  const search = await tradeFetch(`/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify(built.body),
  });
  const ids = (search.result || []).slice(0, 10);
  const fetched = ids.length
    ? await tradeFetch(`/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(search.id)}&realm=poe2`)
    : { result: [] };
  const mismatches = [];
  for (const row of fetched.result || []) {
    const listed = row.item || {};
    const rarity = listed.rarity || "";
    if (rarity && rarity !== "Magic" && listed.frameType !== 1) mismatches.push({ id: row.id, reason: `rarity ${rarity}` });
    if (item.baseType && listed.baseType && listed.baseType !== item.baseType && listed.typeLine !== item.baseType) {
      mismatches.push({ id: row.id, reason: `base ${listed.baseType || listed.typeLine}` });
    }
    if (filters.itemLevel.min != null && listed.ilvl != null && listed.ilvl < filters.itemLevel.min) {
      mismatches.push({ id: row.id, reason: `ilvl ${listed.ilvl}` });
    }
    if (listed.corrupted) mismatches.push({ id: row.id, reason: "corrupted" });
    const missing = listingHasRequiredMods(listed, filters);
    if (missing.length) mismatches.push({ id: row.id, missing });
  }
  const currencies = [...new Set((fetched.result || []).map((row) => row?.listing?.price?.currency).filter(Boolean).concat(["divine", "chaos", "exalted"]))];
  await delay(12000);
  const panel = ids.length ? await client.getCurrencyPanel(league, false, currencies) : null;
  const officialRanked = rankOfficial(fetched.result || [], panel);
  const officialCheapest = officialRanked[0] || null;
  const officialChoice = officialSuggestion(officialRanked);
  const officialReal = officialChoice.real || officialCheapest;
  const officialSuggested = officialChoice.suggested;
  const rarity = query.filters?.type_filters?.filters?.rarity?.option;
  const ilvl = query.filters?.type_filters?.filters?.ilvl;
  const row = {
    name,
    item: item.displayName || item.name,
    rarity: item.rarity,
    searchMode: app.filters?.searchMode,
    itemLevelMin: app.filters?.itemLevel?.min ?? null,
    corrupted: app.filters?.corrupted,
    qualityEnabled: app.filters?.quality?.enabled,
    queryRarity: rarity || "",
    queryIlvl: ilvl || null,
    appTotal: app.total,
    officialTotal: search.total,
    appLowest: app.sell?.lowestText || "",
    appSuggested: app.sell?.suggestedText || "",
    officialHeadlineLowest: officialCheapest?.amount ?? null,
    officialHeadlineCurrency: officialCheapest?.currency || "",
    speech: app.sell?.speech || "",
    listingMismatches: mismatches.length,
    relaxed: app.relaxed,
  };
  report.push(row);
  console.log(JSON.stringify(row, null, 2));
  await delay(12000);
  assert(item.rarity === "magic", `${name} sample was not magic`);
  assert(app.filters?.searchMode === "base", `${name} did not enter 底材 mode`);
  assert(app.relaxed === false, `${name} was silently relaxed`);
  assert(rarity === "magic", `${name} query rarity ${rarity}`);
  assert(query.type === item.baseType, `${name} query type ${query.type} != ${item.baseType}`);
  assert(ilvl?.min === item.itemLevel, `${name} ilvl min ${ilvl?.min} != ${item.itemLevel}`);
  assert(app.filters?.corrupted === "false", `${name} corrupted default was not 否`);
  assert(app.filters?.quality?.enabled === false, `${name} quality was enabled`);
  assert(app.total === search.total, `${name} total mismatch app=${app.total} official=${search.total}`);
  assert(mismatches.length === 0, `${name} official listings failed base checks: ${JSON.stringify(mismatches)}`);
  assert(String(app.sell?.speech || "").includes("同底材"), `${name} speech did not mention 底材: ${app.sell?.speech}`);
  if (officialCheapest) {
    assert(app.sell?.headlineCurrency === officialCheapest.currency, `${name} headline currency mismatch`);
    assert(app.sell?.lowestAmount === officialCheapest.amount, `${name} headline ${app.sell?.lowestAmount} != ${officialCheapest.amount}`);
  }
  if (officialReal && officialSuggested != null) {
    assert(app.sell?.suggestedAmount === officialSuggested, `${name} suggestion ${app.sell?.suggestedAmount} != ${officialSuggested}`);
  }
}

const samples = [
  ["live-magic-ring", "戒指", "金光戒指"],
  ["live-magic-amulet", "項鍊", "赤紅項鍊"],
  ["live-magic-spear", "長矛", "宏偉長矛"],
];

for (const [name, itemClass, baseType] of samples) {
  const text = await sampleMagic(name, itemClass, baseType);
  await checkText(name, text);
}

writeFileSync(new URL("../docs/live-base-report.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.log("base-mode TW comparison passed");
