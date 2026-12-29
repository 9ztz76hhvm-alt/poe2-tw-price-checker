import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { TradeClient } = require("../dist/main/trade-client.js");
const { DEFAULT_SETTINGS } = require("../dist/shared/defaults.js");

const settings = { ...DEFAULT_SETTINGS };
const client = new TradeClient(mkdtempSync(join(tmpdir(), "poe2-tw-cache-")), () => settings);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await client.ensureData(true);
const leagues = client.getLeagues();
console.log("leagues:", leagues.map((league) => league.id).join(" | "));
assert(leagues.some((league) => league.id === "瓦爾克拉斯征服者"), "missing current league");

const uniqueText = readFileSync(new URL("../tests/fixtures/unique-ring.txt", import.meta.url), "utf8");
const unique = await client.checkClipboardText(uniqueText);
console.log("unique total:", unique.total, "listings:", unique.listings.slice(0, 3));
assert(unique.ok && unique.total > 0, "unique search returned no listings");
assert(unique.listings[0]?.currency, "unique listing missing currency");

const rareText = readFileSync(new URL("../tests/fixtures/rare-ring.txt", import.meta.url), "utf8");
const rare = await client.checkClipboardText(rareText);
console.log("rare total:", rare.total, "relaxed:", rare.relaxed, "summary:", rare.querySummary, "listings:", rare.listings.slice(0, 2));
assert(rare.ok && rare.total > 0, "rare search returned no listings");
assert(rare.listings.length > 0, "rare fetch returned no priced listings");

const currencyText = readFileSync(new URL("../tests/fixtures/currency-divine.txt", import.meta.url), "utf8");
const currency = await client.checkClipboardText(currencyText);
console.log("currency listings:", currency.total, "exchange:", currency.exchange.slice(0, 3));
assert(currency.exchange.length > 0 || currency.total > 0, "currency price sources empty");

console.log("live TW trade check passed");
