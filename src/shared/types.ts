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

export interface PriceListing {
  amount: number;
  currency: string;
  currencyName: string;
  account: string;
  indexed?: string;
  itemName: string;
  itemLevel?: number;
  whisper?: string;
}

export interface PriceGroup {
  currency: string;
  currencyName: string;
  count: number;
  min: number;
  median: number;
  samples: number[];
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
  notes: string[];
}

export interface AppSettings {
  league: string;
  hotkey: string;
  status: "securable" | "available" | "online" | "any";
  includeRareStats: boolean;
  statTolerance: number;
  requireGameFocus: boolean;
  gameTitleHints: string[];
  poesessid: string;
  fetchCount: number;
}
