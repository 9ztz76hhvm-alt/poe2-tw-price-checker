import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");
const { checkedMods, filtersWithoutMod, rankValuableMods, valuableSummary } = require("../dist/shared/valuable.js");
const { listingCheaperThanListed, sellWatchAlertText, unseenWatchHits } = require("../dist/shared/watches.js");
const { chaosValue, suggestSellFromListings, undercutPrice } = require("../dist/shared/sell.js");
const { sellWatchSuggestionText } = require("../dist/shared/watches.js");

const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-features-")), () => settings);
const rareText = readFileSync(new URL("../tests/fixtures/rare-ring.txt", import.meta.url), "utf8");
const bowText = readFileSync(new URL("../tests/fixtures/rare-bow.txt", import.meta.url), "utf8");
const cheapText = readFileSync(new URL("../tests/fixtures/cheap-rare.txt", import.meta.url), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await client.ensureData(true);
const rare = await client.checkClipboardText(rareText);
assert(rare.ok, "稀有戒指查價失敗");
assert(String(rare.tradeUrl || "").startsWith("https://pathofexile.tw/"), "查價網址不是台服");
const rareRanked = [...(rare.listings || [])]
  .filter((listing) => listing.convertedAmount != null)
  .sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0));
const rareShouldDrop = rareRanked.length >= 3
  && (rareRanked[1].convertedAmount || 0) > 0
  && (rareRanked[0].convertedAmount || 0) < (rareRanked[1].convertedAmount || 0) * 0.5;
assert((rare.sell?.ignoredOutliers || 0) <= 1, "建議價略過了超過一筆掛單");
assert((rare.sell?.ignoredOutliers || 0) === (rareShouldDrop ? 1 : 0), "建議價略過規則與最低／第二低不符");
if (rareShouldDrop) {
  assert(String(rare.sell?.speech || "").includes("疑似誤標，已略過"), "略過誤標時沒有寫出已略過");
}
if (rare.total === 5 && rare.sell?.lowestText === "1 混沌石" && rareRanked.some((listing) => listing.amount === 5 && listing.currency === "divine")) {
  assert(rare.sell?.suggestedText === "4 神聖石", `戒指建議價應為 4 神聖石，實際是 ${rare.sell?.suggestedText}`);
}
console.log("ring sell:", rare.sell?.lowestText, rare.sell?.suggestedText, "ignored", rare.sell?.ignoredOutliers, rare.sell?.speech);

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
if (hits[0]) {
  const suggestion = suggestSellFromListings(saved.listings, saved.currencyPanel);
  console.log("sell alert:", sellWatchAlertText(hits[0], sellWatchSuggestionText(hits[0], suggestion, undercutPrice(hits[0].amount))));
}

const bow = await client.checkClipboardText(bowText);
assert(bow.ok, "稀有弓查價失敗");
assert(String(bow.tradeUrl || "").startsWith("https://pathofexile.tw/"), "稀有弓網址不是台服");
assert(bow.total === 0, "這次稀有弓預期沒有相同掛單，市場變了就重找樣本");
assert(bow.sell?.junk === false, "0 筆相同掛單不該判定為垃圾");
assert(bow.sell?.speech === "沒有詞綴相同的掛單，可能很稀有", "0 筆相同掛單的說明不正確");
assert(!String(bow.sell?.speech || "").includes("賣商店"), "0 筆相同掛單不該叫人賣商店");
assert(bow.sell?.offerRelax === true, "0 筆相同掛單應保留放寬條件");
console.log("zero listings:", bow.sell?.speech, "relax", bow.sell?.offerRelax);

const cheap = await client.checkClipboardText(cheapText);
assert(cheap.ok, "低價稀有裝查價失敗");
assert(String(cheap.tradeUrl || "").startsWith("https://pathofexile.tw/"), "低價稀有裝網址不是台服");
const cheapChaos = chaosValue(cheap.sell?.lowestAmount, cheap.sell?.headlineCurrency, cheap.currencyPanel);
assert(cheap.total > 0, "低價稀有裝沒有相同掛單，市場變了就重找樣本");
assert(cheapChaos != null && cheapChaos < 1, `低價稀有裝最低價沒有低於 1 混沌石：${cheapChaos}`);
assert(cheap.sell?.junk === true, "有相同掛單且最低價低於 1 混沌石時應判定為垃圾");
assert(String(cheap.sell?.speech || "").includes("不太值錢，賣商店就好"), "垃圾判定沒有說賣商店");
assert(String(cheap.sell?.junkReason || "").includes("混沌石"), "垃圾判定沒有寫換算後的混沌石原因");
console.log("cheap junk:", cheap.total, cheap.sell?.lowestText, cheapChaos, cheap.sell?.speech);

const ringChaos = chaosValue(rare.sell?.lowestAmount, rare.sell?.headlineCurrency, rare.currencyPanel);
assert(rare.total > 0, "稀有戒指沒有相同掛單");
assert(ringChaos != null && ringChaos >= 1, "稀有戒指最低價已低於 1 混沌石，不能拿來當非垃圾對照");
assert(rare.sell?.junk === false, "最低相同掛單達到 1 混沌石時不該叫垃圾");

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
  zeroListings: {
    total: bow.total,
    junk: bow.sell?.junk,
    speech: bow.sell?.speech,
    offerRelax: bow.sell?.offerRelax,
    tradeUrl: bow.tradeUrl,
  },
  cheapJunk: {
    total: cheap.total,
    lowestText: cheap.sell?.lowestText,
    lowestChaos: cheapChaos,
    junk: cheap.sell?.junk,
    junkReason: cheap.sell?.junkReason,
    speech: cheap.sell?.speech,
    tradeUrl: cheap.tradeUrl,
  },
  ringNotJunk: {
    total: rare.total,
    lowestText: rare.sell?.lowestText,
    lowestChaos: ringChaos,
    junk: rare.sell?.junk,
  },
};
writeFileSync(new URL("../docs/live-features-report.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
assert(ranked.length === mods.length, "最值錢的詞沒有查完每一條");
assert(ranked.every((row) => String(row.explanation).includes("拿掉這條")), "說明文字不正確");
assert(saved.tradeUrl.startsWith("https://pathofexile.tw/"), "提醒搜尋網址不是台服");
console.log("live TW feature check passed");
