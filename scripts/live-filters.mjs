import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");
const { defaultSearchFilters } = require("../dist/shared/filters.js");
const { buildTradeQuery } = require("../dist/shared/query.js");
const { parseItemText } = require("../dist/shared/parser.js");

const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-cache-")), () => settings);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await client.ensureData(true);
const catalog = client.getCatalog();
const rareText = readFileSync(new URL("../tests/fixtures/rare-bow.txt", import.meta.url), "utf8");
const rareItem = parseItemText(rareText, catalog);
const baseFilters = defaultSearchFilters(rareItem, settings);
const enabled = baseFilters.mods.find((mod) => mod.enabled);
assert(enabled, "rare bow has no enabled mod");

const first = await client.checkClipboardText(rareText, baseFilters, { relax: false });
console.log("rare default total", first.total, "stats", first.usedStatCount, "relaxed", first.relaxed, "groups", first.groups.map((g) => g.currency));
assert(first.ok, "rare default search failed");
assert(first.usedStatCount > 0, "default rare search did not apply mod filters");
assert(first.tradeUrl?.startsWith("https://pathofexile.tw/"), "trade url is not Taiwan");
assert(first.sort.view === "grouped", "default listing view is not grouped");

const loosened = {
  ...baseFilters,
  mods: baseFilters.mods.map((mod) => ({ ...mod, enabled: false })),
};
const builtLoose = buildTradeQuery(rareItem, catalog, settings, loosened);
assert(builtLoose.usedStats.length === 0, "loosened query still has stats");
const second = await client.checkClipboardText(rareText, loosened, { relax: false });
console.log("rare loosened total", second.total, "stats", second.usedStatCount);
assert(second.usedStatCount === 0, "toggle did not clear stat filters");
if (first.total > 0) {
  assert(second.total >= first.total, "loosening mods did not keep or increase listing count");
}

const tightened = {
  ...baseFilters,
  itemLevel: { enabled: true, min: 80 },
};
const third = await client.checkClipboardText(rareText, tightened, { relax: false });
console.log("rare ilvl>=80 total", third.total, "default total", first.total);
assert(third.querySummary.some((line) => line.includes("物品等級")), "item level filter missing from summary");
assert(third.total <= Math.max(first.total, second.total), "raising item level did not tighten or keep the result count");

const waystoneText = `物品種類: 換界石
稀有度: 稀有
褻瀆的秩序
換界石（階級 15）
--------
物品稀有度: +25%
怪群大小: +21%
怪物稀有度: +23%
怪物效能: +29%
換界石掉落機率: +85%
物品等級: 82
--------
已汙染
`;
const waystone = await client.checkClipboardText(waystoneText);
const waystoneItem = parseItemText(waystoneText, catalog);
const wayFilters = defaultSearchFilters(waystoneItem, settings);
wayFilters.mapItemRarity.enabled = false;
const wayLoose = await client.checkClipboardText(waystoneText, wayFilters, { relax: false });
console.log("waystone default", waystone.total, "without iir", wayLoose.total);
assert(wayLoose.total >= waystone.total, "disabling waystone iir did not keep or increase listings");

const panel = await client.getCurrencyPanel(settings.league, false);
console.log("currency panel", panel.fetchedAt, panel.rates.filter((rate) => !rate.missing).map((rate) => `${rate.id}:${rate.exaltedPerUnit}`));
assert(panel.source === "trade2-exchange", "currency panel source is not trade2 exchange");
assert(panel.rates.some((rate) => rate.id === "divine" || rate.id === "chaos"), "currency panel missing main currencies");
assert(
  panel.rates.some((rate) => ["regal", "alch", "vaal", "gcp", "mirror", "fracturing-orb", "artificers"].includes(rate.id) && !rate.missing),
  "currency panel did not convert non-exalted exchange quotes",
);

const tradeUrl = await client.searchForTradeUrl(readFileSync(new URL("../tests/fixtures/unique-ring.txt", import.meta.url), "utf8"));
assert(tradeUrl.url.startsWith("https://pathofexile.tw/trade2/search/poe2/"), "trade hotkey url is not Taiwan");
console.log("trade search url", tradeUrl.url);
console.log("live filter check passed");
