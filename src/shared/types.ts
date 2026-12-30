export type Rarity =
  | "normal"
  | "magic"
  | "rare"
  | "unique"
  | "gem"
  | "currency"
  | "quest"
  | "unknown";

export type ModKind =
  | "explicit"
  | "implicit"
  | "enchant"
  | "rune"
  | "crafted"
  | "fractured"
  | "desecrated"
  | "sanctum"
  | "unknown";

export type TradeStatus = "securable" | "available" | "online" | "any";
export type ListingAge =
  | ""
  | "1hour"
  | "3hours"
  | "12hours"
  | "1day"
  | "3days"
  | "1week"
  | "2weeks"
  | "1month"
  | "2months";
export type BaseMode = "base" | "class";
export type CorruptedMode = "any" | "true" | "false";
export type SortKey = "price" | "itemLevel" | "seller" | "age" | "value";
export type SortDir = "asc" | "desc";
export type ListingView = "grouped" | "unified";
export type FontSize = "small" | "medium" | "large" | "xlarge" | "huge";
export type PriceView = "mascot" | "overlay";
export type SearchMode = "normal" | "base";
export type MascotSkin = "girl" | "robot";
export type MascotSize = "small" | "medium" | "large";
export type MascotPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export interface ParsedMod {
  text: string;
  kind: ModKind;
  values: number[];
  statId?: string;
  statText?: string;
  altStatIds?: string[];
  unmatched: boolean;
}

export interface ParsedItem {
  raw: string;
  itemClass: string;
  rarity: Rarity;
  rarityText: string;
  name: string;
  baseType: string;
  displayName: string;
  itemLevel?: number;
  quality?: number;
  gemLevel?: number;
  stackSize?: number;
  stackMax?: number;
  sockets: string;
  runeSockets: number;
  requirementsLevel?: number;
  waystoneTier?: number;
  mapItemRarity?: number;
  mapPackSize?: number;
  mapMonsterRarity?: number;
  mapDropChance?: number;
  mapMagicMonsters?: number;
  areaLevel?: number;
  identified: boolean;
  corrupted: boolean;
  mirrored: boolean;
  sanctified: boolean;
  fractured: boolean;
  unidentifiedTier?: number;
  mods: ParsedMod[];
  warnings: string[];
}

export interface StatEntry {
  id: string;
  text: string;
  type: string;
}

export interface ItemEntry {
  type: string;
  name?: string;
  text?: string;
  disc?: string;
  flags?: { unique?: boolean };
  category: string;
}

export interface Catalog {
  basesByLength: string[];
  baseSet: Set<string>;
  uniqueNames: Set<string>;
  uniqueByName: Map<string, ItemEntry[]>;
  itemsByType: Map<string, ItemEntry[]>;
  currencyIdByName: Map<string, string>;
  currencyNameById: Map<string, string>;
  stats: StatEntry[];
  statsBySignature: Map<string, StatEntry[]>;
}

export interface TradeLeague {
  id: string;
  realm: string;
  text: string;
}

export interface SearchFilterStat {
  id: string;
  value?: { min?: number; max?: number };
  disabled?: boolean;
}

export interface BuiltQuery {
  body: Record<string, unknown>;
  summary: string[];
  usedStats: SearchFilterStat[];
}

export interface RangeFilter {
  enabled: boolean;
  min?: number;
  max?: number;
}

export interface ModFilter {
  key: string;
  text: string;
  kind: ModKind;
  kindLabel: string;
  statId?: string;
  altStatIds?: string[];
  unmatched: boolean;
  enabled: boolean;
  min?: number;
  max?: number;
  values: number[];
  /** 交易站只接受「X 至 Y」的平均值。 */
  rangeAverage?: boolean;
}

export interface PseudoFilter {
  id: string;
  label: string;
  enabled: boolean;
  min?: number;
  max?: number;
  value: number;
}

export interface SearchFilters {
  status: TradeStatus;
  indexed: ListingAge;
  collapse: boolean;
  baseMode: BaseMode;
  searchMode: SearchMode;
  rarityEnabled: boolean;
  itemLevel: RangeFilter;
  quality: RangeFilter;
  runeSockets: RangeFilter;
  corrupted: CorruptedMode;
  gemLevel: RangeFilter;
  gemQuality: RangeFilter;
  waystoneTier: RangeFilter;
  mapItemRarity: RangeFilter;
  mapPackSize: RangeFilter;
  mapMonsterRarity: RangeFilter;
  mapDropChance: RangeFilter;
  mapMagicMonsters: RangeFilter;
  pseudoMode: boolean;
  mods: ModFilter[];
  pseudos: PseudoFilter[];
}

export interface PriceListing {
  id?: string;
  amount: number;
  currency: string;
  currencyName: string;
  account: string;
  indexed?: string;
  itemName: string;
  itemLevel?: number;
  whisper?: string;
  convertedAmount?: number;
  convertedCurrency?: string;
  convertedCurrencyName?: string;
}

export interface PriceGroup {
  currency: string;
  currencyName: string;
  count: number;
  min: number;
  secondMin: number | null;
  samples: number[];
  listings: PriceListing[];
}

export interface ExchangeQuote {
  want: string;
  wantName: string;
  have: string;
  haveName: string;
  ratio: number;
  stock?: number;
  account: string;
}

export interface CurrencyRate {
  id: string;
  name: string;
  exaltedPerUnit?: number;
  divinePerUnit?: number;
  chaosPerUnit?: number;
  sampleHave?: string;
  sampleHaveName?: string;
  sampleRatio?: number;
  stock?: number;
  missing?: boolean;
}

export interface CurrencyPanel {
  league: string;
  fetchedAt: string;
  unit: "exalted";
  unitName: string;
  rates: CurrencyRate[];
  source: "trade2-exchange";
  sourceNote: string;
}

export interface SortPreference {
  view: ListingView;
  key: SortKey;
  dir: SortDir;
}

export interface SellPriceLine {
  currency: string;
  currencyName: string;
  amount: number;
  text: string;
}

export interface SellSummary {
  source: "listings" | "exchange" | "none";
  searchMode: SearchMode;
  comparableCount: number;
  fewListings: boolean;
  noIdentical: boolean;
  offerRelax: boolean;
  headlineCurrency: string;
  headlineCurrencyName: string;
  lowestAmount: number | null;
  lowestText: string;
  lowestEquivalentText: string;
  secondLowestText: string;
  otherLows: SellPriceLine[];
  suggestedAmount: number | null;
  suggestedCurrency: string;
  suggestedCurrencyName: string;
  suggestedText: string;
  suggestedEquivalentText: string;
  copyText: string;
  ignoredOutliers: number;
  relaxed: boolean;
  junk: boolean;
  junkReason: string;
  relaxedOnly: boolean;
  rule: string;
  speech: string;
}

export interface CheapListRow {
  rank: number;
  id?: string;
  amount: number;
  currency: string;
  currencyName: string;
  priceText: string;
  equivalentText: string;
  itemLevel?: number;
  skippedOutlier: boolean;
  convertedExalted: number | null;
  account: string;
}

export interface CheapListView {
  rows: CheapListRow[];
  rateText: string;
  fetchedAt: string;
}

export interface PriceCheckResult {
  ok: boolean;
  error?: string;
  item: ParsedItem;
  league: string;
  total: number;
  queryId?: string;
  tradeUrl?: string;
  listings: PriceListing[];
  groups: PriceGroup[];
  exchange: ExchangeQuote[];
  querySummary: string[];
  relaxed: boolean;
  relaxChanges: string[];
  unmatchedMods: string[];
  notes: string[];
  filters: SearchFilters;
  sort: SortPreference;
  currencyPanel?: CurrencyPanel;
  usedStatCount: number;
  sell: SellSummary;
  cheapList?: CheapListView;
}

export interface AppSettings {
  league: string;
  hotkey: string;
  tradeHotkey: string;
  status: TradeStatus;
  includeRareStats: boolean;
  statTolerance: number;
  junkChaosThreshold: number;
  requireGameFocus: boolean;
  gameTitleHints: string[];
  poesessid: string;
  fetchCount: number;
  sortView: ListingView;
  sortKey: SortKey;
  sortDir: SortDir;
  fontSize: FontSize;
  fontSizeMigrated: boolean;
  showListingDetails: boolean;
  priceView: PriceView;
  searchMode: SearchMode;
  mascotSkin: MascotSkin;
  mascotAutoHideSec: number;
  mascotSize: MascotSize;
  mascotPosition: MascotPosition;
}
