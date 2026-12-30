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
const { dropCheapOutliers, undercutPrice } = require("../dist/shared/sell.js");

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
  const firstIds = (search.result || []).slice(0, 10);
  const extraIds = (search.result || []).slice(10, Math.min(search.total || 0, 20));
  const firstTen = firstIds.length
    ? (await tradeFetch(`/api/trade2/fetch/${firstIds.join(",")}?query=${encodeURIComponent(search.id)}&realm=poe2`)).result || []
    : [];
  let extraRows = [];
  if (extraIds.length) {
    await delay(12000);
    extraRows = (await tradeFetch(`/api/trade2/fetch/${extraIds.join(",")}?query=${encodeURIComponent(search.id)}&realm=poe2`)).result || [];
  }
  const fetchedRows = [...firstTen, ...extraRows];
  const mismatches = [];
  for (const row of firstTen) {
    const missing = listingHasRequiredMods(row.item || {}, filters);
    if (missing.length) mismatches.push({ id: row.id, missing });
  }
  const currencies = [...new Set(fetchedRows.map((row) => row?.listing?.price?.currency).filter(Boolean).concat(["divine", "chaos", "exalted"]))];
  await delay(12000);
  const panel = firstTen.length ? await client.getCurrencyPanel(league, false, currencies) : null;
  const officialRanked = rankOfficial(firstTen, panel);
  const officialCheapest = officialRanked[0] || null;
  const widerCheapest = rankOfficial(fetchedRows, panel)[0] || null;
  const officialChoice = officialSuggestion(officialRanked);
  const officialReal = officialChoice.real || officialCheapest;
  const officialSuggested = officialChoice.suggested;
  const row = {
    name,
    item: item.displayName || item.name,
    enabledMods: filters.mods.filter((mod) => mod.enabled).map((mod) => ({
      text: mod.text,
      min: mod.min ?? null,
      max: mod.max ?? null,
      rangeAverage: Boolean(mod.rangeAverage),
    })),
    usedStatCount: app.usedStatCount,
    relaxed: app.relaxed,
    appTotal: app.total,
    officialTotal: search.total,
    sameBaseTotal: loose.total,
    unmatchedMods: app.unmatchedMods || [],
    appLowest: app.sell?.lowestText || "",
    appLowestEquivalent: app.sell?.lowestEquivalentText || "",
    appSuggested: app.sell?.suggestedText || "",
    officialHeadlineLowest: officialCheapest?.amount ?? null,
    officialHeadlineCurrency: officialCheapest?.currency || "",
    officialHeadlineExalted: officialCheapest?.exalted ?? null,
    officialSuggestedAmount: officialSuggested,
    officialSuggestedCurrency: officialReal?.currency || "",
    headlineCurrency: app.sell?.headlineCurrency || "",
    listingMismatches: mismatches.length,
    queryHasAllEnabledMods: built.usedStats.length >= filters.mods.filter((mod) => mod.enabled && mod.statId).length,
    cheaperBeyondFetchWindow: Boolean(
      widerCheapest && officialCheapest && widerCheapest.exalted + 0.001 < officialCheapest.exalted,
    ),
  };
  report.push(row);
  console.log(JSON.stringify(row, null, 2));
  await delay(12000);
  assert(app.relaxed === false, `${name} was silently relaxed`);
  assert(app.total === search.total, `${name} total mismatch app=${app.total} official=${search.total}`);
  assert(search.total <= loose.total, `${name} identical-mod total ${search.total} exceeded same-base total ${loose.total}`);
  assert(row.queryHasAllEnabledMods, `${name} query missing enabled mods`);
  assert(mismatches.length === 0, `${name} official listings missing required mods: ${JSON.stringify(mismatches)}`);
  if (officialCheapest) {
    assert(app.sell?.headlineCurrency === officialCheapest.currency, `${name} headline currency ${app.sell?.headlineCurrency} != official ${officialCheapest.currency}`);
    assert(app.sell?.lowestAmount === officialCheapest.amount, `${name} headline ${app.sell?.lowestAmount} != official converted cheapest ${officialCheapest.amount} ${officialCheapest.currency}`);
  }
  if (officialReal && officialSuggested != null) {
    assert(app.sell?.suggestedAmount === officialSuggested, `${name} suggestion ${app.sell?.suggestedAmount} != official ${officialSuggested}`);
    const suggestedCurrency = (app.sell?.suggestedText || "").includes(currencyName(officialReal.currency, panel))
      ? officialReal.currency
      : "";
    assert(suggestedCurrency === officialReal.currency, `${name} suggestion currency mismatch: ${app.sell?.suggestedText}`);
  }
  assert(!row.cheaperBeyondFetchWindow, `${name} found a cheaper converted listing beyond the first 10 search results`);
}

function currencyName(currency, panel) {
  return panel?.rates?.find((rate) => rate.id === currency)?.name || currency;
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
      best.set(key, {
        amount,
        currency,
        account,
        exalted: Math.round(amount * rate * 100) / 100,
      });
    }
  });
  return [...best.values()].sort((a, b) => a.exalted - b.exalted || a.amount - b.amount);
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
