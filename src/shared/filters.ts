import type {
  AppSettings,
  Catalog,
  ModFilter,
  ModKind,
  ParsedItem,
  ParsedMod,
  PseudoFilter,
  RangeFilter,
  SearchFilters,
  SearchMode,
} from "./types";

export const KIND_LABELS: Record<ModKind, string> = {
  explicit: "隨機",
  implicit: "固定",
  enchant: "附魔",
  rune: "增幅",
  crafted: "工藝",
  fractured: "破裂",
  desecrated: "褻瀆",
  sanctum: "聖域",
  unknown: "其他",
};

const DEFAULT_ON_KINDS = new Set<ModKind>([
  "explicit",
  "implicit",
  "enchant",
  "rune",
  "crafted",
  "fractured",
  "desecrated",
  "sanctum",
  "unknown",
]);

const CLASS_CATEGORY: Array<[RegExp, string]> = [
  [/戒指/, "accessory.ring"],
  [/項鍊/, "accessory.amulet"],
  [/腰帶/, "accessory.belt"],
  [/鞋子|長靴/, "armour.boots"],
  [/手套/, "armour.gloves"],
  [/頭部|頭盔/, "armour.helmet"],
  [/胸甲|身體/, "armour.chest"],
  [/箭袋/, "armour.quiver"],
  [/塔盾/, "armour.towershield"],
  [/輕盾/, "armour.buckler"],
  [/法器/, "armour.focus"],
  [/盾/, "armour.shield"],
  [/十字弓|弩/, "weapon.crossbow"],
  [/弓/, "weapon.bow"],
  [/法杖/, "weapon.wand"],
  [/權杖/, "weapon.sceptre"],
  [/長杖/, "weapon.staff"],
  [/細杖/, "weapon.warstaff"],
  [/長鋒|長矛/, "weapon.spear"],
  [/鏈錘/, "weapon.flail"],
  [/魔符/, "weapon.talisman"],
  [/爪/, "weapon.claw"],
  [/匕首/, "weapon.dagger"],
  [/雙手劍/, "weapon.twosword"],
  [/單手劍|劍/, "weapon.onesword"],
  [/雙手斧/, "weapon.twoaxe"],
  [/單手斧|斧/, "weapon.oneaxe"],
  [/雙手錘/, "weapon.twomace"],
  [/單手錘|錘/, "weapon.onemace"],
  [/技能寶石/, "gem.activegem"],
  [/輔助寶石/, "gem.supportgem"],
  [/寶石/, "gem"],
  [/珠寶/, "jewel"],
  [/換界石|引路石/, "map.waystone"],
  [/生命藥劑/, "flask.life"],
  [/魔力藥劑/, "flask.mana"],
  [/護符/, "flask.charm"],
  [/藥劑/, "flask"],
];

export function categoryForItem(item: ParsedItem, catalog?: Catalog): string | undefined {
  const cls = item.itemClass || "";
  for (const [pattern, category] of CLASS_CATEGORY) {
    if (pattern.test(cls)) return category;
  }
  const entry = catalog?.itemsByType.get(item.baseType)?.[0];
  return entry?.category;
}

export function isWaystone(item: ParsedItem): boolean {
  return Boolean(item.waystoneTier) || /換界石|引路石/.test(`${item.itemClass} ${item.baseType}`);
}

export function isEquipment(item: ParsedItem): boolean {
  const cls = item.itemClass;
  if (!cls) return item.mods.length > 0;
  return !/(通貨|寶石|命運卡|地圖碎片|換界石)/.test(cls) || item.mods.length > 0;
}

export function isGem(item: ParsedItem): boolean {
  return item.rarity === "gem" || item.itemClass.includes("寶石");
}

function emptyRange(value?: number, enabled = false): RangeFilter {
  if (value == null || !Number.isFinite(value)) return { enabled: false };
  return { enabled, min: value };
}

/** 交易站的「X 至 Y」詞綴只有一個數值欄，比對的是兩次擲骰的平均。 */
export function isAveragedRangeMod(mod: Pick<ParsedMod, "text" | "values">): boolean {
  return mod.values.length >= 2 && /至/.test(mod.text);
}

export function defaultModRange(mod: ParsedMod, tolerance: number): { min?: number; max?: number } {
  if (!mod.values.length) return {};
  const text = mod.text;
  const statText = mod.statText;
  const negated = /減少|降低/.test(text) && /增加|提高/.test(statText || "");
  const reductionBonus = !negated && /減少/.test(statText || "");
  const lowerIsBetter = negated || (!reductionBonus && /降低|更少/.test(text));
  const rolled = isAveragedRangeMod(mod) ? (mod.values[0] + mod.values[1]) / 2 : mod.values[0];
  const raw = negated ? -Math.abs(rolled) : rolled;
  const exact = !(tolerance < 1);
  if (negated || lowerIsBetter || raw < 0) {
    return { max: exact ? exactBound(raw) : defaultUpperBound(raw, tolerance) };
  }
  return { min: exact ? exactBound(raw) : defaultLowerBound(raw, tolerance) };
}

function exactBound(raw: number): number {
  return isWholeNumber(raw) ? Math.round(raw) : raw;
}

/** Skill levels, sockets, and other small whole-number rolls. */
const SMALL_INTEGER = 10;

function defaultLowerBound(raw: number, tolerance: number): number {
  if (isWholeNumber(raw)) {
    const item = Math.round(raw);
    if (Math.abs(item) <= SMALL_INTEGER) return item;
    const relaxed = item * tolerance;
    return Math.min(item, Math.ceil(relaxed - 1e-9));
  }
  if (Math.abs(raw) < 2) return raw;
  return roundNice(raw * tolerance);
}

function defaultUpperBound(raw: number, tolerance: number): number {
  const relaxed = raw >= 0 ? raw / Math.max(tolerance, 0.1) : raw * tolerance;
  if (isWholeNumber(raw)) {
    const item = Math.round(raw);
    if (Math.abs(item) <= SMALL_INTEGER) return item;
    return Math.max(item, Math.floor(relaxed + 1e-9));
  }
  return roundNice(relaxed);
}

export function supportsBaseMode(item: ParsedItem): boolean {
  return isEquipment(item) && !isGem(item) && !isWaystone(item) && item.rarity !== "currency";
}

export function resolveSearchMode(
  item: ParsedItem,
  settings: Pick<AppSettings, "searchMode">,
  requested?: SearchMode,
): SearchMode {
  if (!supportsBaseMode(item)) return "normal";
  if (requested === "base" || requested === "normal") return requested;
  if (item.rarity === "magic") return "base";
  return settings.searchMode === "base" ? "base" : "normal";
}

export function defaultSearchFilters(
  item: ParsedItem,
  settings: Pick<AppSettings, "status" | "includeRareStats" | "statTolerance" | "searchMode">,
  searchMode?: SearchMode,
): SearchFilters {
  const waystone = isWaystone(item);
  const gem = isGem(item);
  const mode = resolveSearchMode(item, settings, searchMode);
  const baseCraft = mode === "base";
  const matchMods =
    settings.includeRareStats &&
    item.identified &&
    item.rarity !== "gem" &&
    item.rarity !== "currency";

  const mods: ModFilter[] = item.mods.map((mod, index) => {
    const range = defaultModRange(mod, settings.statTolerance);
    const enabled = Boolean(matchMods && mod.statId && DEFAULT_ON_KINDS.has(mod.kind));
    return {
      key: `${mod.kind}-${index}-${mod.statId || "none"}`,
      text: mod.text,
      kind: mod.kind,
      kindLabel: KIND_LABELS[mod.kind] || "其他",
      statId: mod.statId,
      altStatIds: mod.altStatIds,
      unmatched: mod.unmatched || !mod.statId,
      enabled,
      min: range.min,
      max: range.max,
      values: [...mod.values],
      rangeAverage: isAveragedRangeMod(mod),
    };
  });

  return {
    status: settings.status,
    indexed: "",
    collapse: false,
    baseMode: "base",
    searchMode: mode,
    rarityEnabled: true,
    itemLevel: emptyRange(item.itemLevel, baseCraft),
    quality: emptyRange(item.quality, false),
    runeSockets: socketRange(item),
    corrupted: baseCraft ? "false" : item.corrupted ? "true" : "false",
    gemLevel: emptyRange(item.gemLevel, Boolean(gem && item.gemLevel)),
    gemQuality: emptyRange(item.quality, Boolean(gem && item.quality != null)),
    waystoneTier: item.waystoneTier
      ? { enabled: true, min: item.waystoneTier, max: item.waystoneTier }
      : { enabled: false },
    mapItemRarity: emptyRange(item.mapItemRarity, Boolean(waystone && item.mapItemRarity != null)),
    mapPackSize: emptyRange(item.mapPackSize, Boolean(waystone && item.mapPackSize != null)),
    mapMonsterRarity: emptyRange(item.mapMonsterRarity, Boolean(waystone && item.mapMonsterRarity != null)),
    mapDropChance: emptyRange(item.mapDropChance, Boolean(waystone && item.mapDropChance != null)),
    mapMagicMonsters: emptyRange(item.mapMagicMonsters, false),
    pseudoMode: false,
    mods,
    pseudos: computePseudos(item, settings.statTolerance),
  };
}

export function relaxFilters(filters: SearchFilters): SearchFilters {
  return {
    ...filters,
    mods: filters.mods.map((mod) => ({ ...mod, enabled: false })),
    pseudos: filters.pseudos.map((row) => ({ ...row, enabled: false })),
    pseudoMode: false,
  };
}

export function enabledModTexts(filters: SearchFilters): string[] {
  return filters.mods.filter((mod) => mod.enabled).map((mod) => mod.text);
}

function socketRange(item: ParsedItem): RangeFilter {
  if (!showsSocketFilter(item)) return { enabled: false };
  return { enabled: true, min: item.runeSockets, max: item.runeSockets };
}

export function showsSocketFilter(item: ParsedItem): boolean {
  if (isGem(item) || isWaystone(item) || item.rarity === "currency") return false;
  return Boolean(item.sockets) || item.runeSockets > 0 || isEquipment(item);
}

export function computePseudos(item: ParsedItem, tolerance: number): PseudoFilter[] {
  const totals = {
    life: 0,
    mana: 0,
    fire: 0,
    cold: 0,
    lightning: 0,
    chaos: 0,
    move: 0,
    str: 0,
    dex: 0,
    int: 0,
  };
  for (const mod of item.mods) {
    const value = mod.values[0];
    if (value == null) continue;
    const text = mod.text;
    if (/最大生命/.test(text) && !/每秒/.test(text)) totals.life += value;
    else if (/最大魔力/.test(text) && !/每秒/.test(text)) totals.mana += value;
    else if (/火焰抗性/.test(text)) totals.fire += value;
    else if (/冰冷抗性/.test(text)) totals.cold += value;
    else if (/閃電抗性/.test(text)) totals.lightning += value;
    else if (/混沌抗性/.test(text)) totals.chaos += value;
    else if (/移動速度/.test(text)) totals.move += value;
    else if (/力量/.test(text) && !/需求/.test(text)) totals.str += value;
    else if (/敏捷/.test(text) && !/需求/.test(text)) totals.dex += value;
    else if (/智慧/.test(text) && !/需求/.test(text)) totals.int += value;
  }
  const elemental = totals.fire + totals.cold + totals.lightning;
  const rows: Array<[string, string, number]> = [
    ["pseudo.pseudo_total_life", "總生命", totals.life],
    ["pseudo.pseudo_total_mana", "總魔力", totals.mana],
    ["pseudo.pseudo_total_fire_resistance", "總火焰抗性", totals.fire],
    ["pseudo.pseudo_total_cold_resistance", "總冰冷抗性", totals.cold],
    ["pseudo.pseudo_total_lightning_resistance", "總閃電抗性", totals.lightning],
    ["pseudo.pseudo_total_elemental_resistance", "總元素抗性", elemental],
    ["pseudo.pseudo_total_chaos_resistance", "總混沌抗性", totals.chaos],
    ["pseudo.pseudo_increased_movement_speed", "移動速度", totals.move],
    ["pseudo.pseudo_total_strength", "總力量", totals.str],
    ["pseudo.pseudo_total_dexterity", "總敏捷", totals.dex],
    ["pseudo.pseudo_total_intelligence", "總智慧", totals.int],
  ];
  return rows
    .filter(([, , value]) => value !== 0)
    .map(([id, label, value]) => ({
      id,
      label,
      enabled: false,
      min: tolerance < 1 ? defaultLowerBound(value, tolerance) : exactBound(value),
      value,
    }));
}

export function coveredByPseudo(mod: ModFilter): boolean {
  return /最大生命|最大魔力|火焰抗性|冰冷抗性|閃電抗性|混沌抗性|移動速度|力量|敏捷|智慧/.test(mod.text);
}

function isWholeNumber(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value - Math.round(value)) < 1e-8;
}

function roundNice(value: number): number {
  if (Number.isInteger(value)) return value;
  return Math.round(value * 10) / 10;
}
