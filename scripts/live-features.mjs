import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");
const { checkedMods, filtersWithoutMod, rankValuableMods, valuableSummary } = require("../dist/shared/valuable.js");
const { listingCheaperThanListed, sellWatchAlertText, unseenWatchHits } = require("../dist/shared/watches.js");
const { undercutPrice } = require("../dist/shared/sell.js");

const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-features-")), () => settings);
const rareText = readFileSync(new URL("../tests/fixtures/rare-ring.txt", import.meta.url), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await client.ensureData(true);
const rare = await client.checkClipboardText(rareText);
assert(rare.ok, "稀有戒指查價失敗");
assert(String(rare.tradeUrl || "").startsWith("https://pathofexile.tw/"), "查價網址不是台服");

const mods = checkedMods(rare.filters);
assert(mods.length > 0, "沒有勾選詞綴");
const baselineListing = [...(rare.listings || [])]
  .filter((listing) => listing.convertedAmount != null)
  .sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0))[0];
const rows = [];
for (const mod of mods) {
  const found = await client.searchSaved(rareText, filtersWithoutMod(rare.filters, mod.key), rare.league);
  assert(String(found.tradeUrl || "").startsWith("https://pathofexile.tw/"), "拿掉詞綴後的網址不是台服");
  rows.push({
    key: mod.key,
    text: mod.text,
    total: found.total,
    lowestText: found.lowestText,
    lowestExalted: found.lowestExalted,
  });
  console.log("valuable", mod.text, found.total, found.lowestText);
}
const ranked = rankValuableMods(
  {
    total: rare.total || 0,
    lowestExalted: baselineListing?.convertedAmount ?? null,
    lowestText: rare.sell?.lowestText || "",
  },
  rows,
);
const summary = valuableSummary(ranked);
console.log("valuable summary:", summary);

const listed = {
  amount: rare.sell?.suggestedAmount,
  currency: rare.sell?.suggestedCurrency,
  currencyName: rare.sell?.suggestedCurrencyName,
};
const saved = await client.searchSaved(rareText, rare.filters, rare.league);
const hits = unseenWatchHits(saved.listings, { kind: "sell", targetAmount: listed.amount, targetCurrency: listed.currency, seenIds: [] }, saved.currencyPanel);
const comparable = saved.listings.filter((listing) =>
  listingCheaperThanListed(listing, listed.amount, listed.currency, saved.currencyPanel),
);
console.log("sell watch listed:", listed, "cheaper:", comparable.length, "unseen:", hits.length);
if (hits[0]) console.log("sell alert:", sellWatchAlertText(hits[0], undercutPrice(hits[0].amount)));

const report = {
  league: rare.league,
  baselineTotal: rare.total,
  baselineLowest: rare.sell?.lowestText || "",
  valuable: ranked,
  summary,
  listed,
  watchMatches: comparable.map((listing) => ({
    id: listing.id,
    amount: listing.amount,
    currency: listing.currencyName,
    seller: listing.account,
  })),
  tradeUrl: rare.tradeUrl,
};
writeFileSync(new URL("../docs/live-features-report.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
assert(ranked.length === mods.length, "最值錢的詞沒有查完每一條");
assert(ranked.every((row) => String(row.explanation).includes("拿掉這條")), "說明文字不正確");
assert(saved.tradeUrl.startsWith("https://pathofexile.tw/"), "提醒搜尋網址不是台服");
console.log("live TW feature check passed");
