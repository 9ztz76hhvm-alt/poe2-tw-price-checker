import {
  categoryForItem,
  coveredByPseudo,
  defaultSearchFilters,
  isEquipment,
  isGem,
  isWaystone,
} from "./filters";
import type {
  AppSettings,
  BuiltQuery,
  Catalog,
  ParsedItem,
  RangeFilter,
  SearchFilterStat,
  SearchFilters,
} from "./types";

const EQUIPMENT_RARITIES = new Set(["normal", "magic", "rare", "unique"]);

export function buildTradeQuery(
  item: ParsedItem,
  catalog: Catalog,
  settings: Pick<AppSettings, "status" | "includeRareStats" | "statTolerance" | "searchMode">,
  searchFilters?: SearchFilters,
): BuiltQuery {
  const filtersState = searchFilters || defaultSearchFilters(item, settings);
  const summary: string[] = [];
  const filters: Record<string, unknown> = {};
  const typeFilters: Record<string, unknown> = {};
  const miscFilters: Record<string, unknown> = {};
  const mapFilters: Record<string, unknown> = {};
  const equipmentFilters: Record<string, unknown> = {};
  const tradeFilters: Record<string, unknown> = {};

  const query: Record<string, unknown> = {
    status: { option: filtersState.status || settings.status },
    stats: [{ type: "and", filters: [] as SearchFilterStat[] }],
  };

  const baseCraft = filtersState.searchMode === "base";

  if (!baseCraft && item.rarity === "unique" && item.identified && item.name) {
    query.name = item.name;
    summary.push(`傳奇：${item.name}`);
  }

  if (!baseCraft && filtersState.baseMode === "class") {
    const category = categoryForItem(item, catalog);
    if (category) {
      typeFilters.category = { option: category };
      summary.push(`物品種類：${item.itemClass || category}`);
    } else if (item.baseType) {
      query.type = item.baseType;
      summary.push(`基底：${item.baseType}`);
    }
  } else if (item.baseType) {
    query.type = item.baseType;
    summary.push(`基底：${item.baseType}`);
  }

  if (baseCraft) {
    typeFilters.rarity = { option: "magic" };
    summary.push("稀有度：魔法");
    summary.push("底材模式");
  } else if (filtersState.rarityEnabled) {
    if (item.rarity === "unique") {
      typeFilters.rarity = { option: "unique" };
    } else if (item.rarity === "rare" || item.rarity === "magic" || item.rarity === "normal") {
      if (EQUIPMENT_RARITIES.has(item.rarity) && isEquipment(item)) {
        typeFilters.rarity = { option: item.rarity };
        summary.push(`稀有度：${item.rarityText || item.rarity}`);
      }
    }
  }

  applyRange(typeFilters, summary, "ilvl", "物品等級", filtersState.itemLevel, "");
  if (isGem(item)) {
    applyRange(typeFilters, summary, "quality", "品質", filtersState.gemQuality, "%");
  } else {
    applyRange(typeFilters, summary, "quality", "品質", filtersState.quality, "%");
  }
  applyRange(equipmentFilters, summary, "rune_sockets", "符文插槽", filtersState.runeSockets, "");

  if (!item.identified) {
    miscFilters.identified = { option: "false" };
    summary.push("未鑑定");
  }

  if (filtersState.corrupted === "true" || filtersState.corrupted === "false") {
    miscFilters.corrupted = { option: filtersState.corrupted };
    summary.push(filtersState.corrupted === "true" ? "已汙染" : "未汙染");
  }

  if (isGem(item)) {
    applyRange(miscFilters, summary, "gem_level", "寶石等級", filtersState.gemLevel, "");
  }

  const waystone = isWaystone(item);
  if (filtersState.waystoneTier.enabled && (filtersState.waystoneTier.min != null || filtersState.waystoneTier.max != null)) {
    mapFilters.map_tier = rangeValue(filtersState.waystoneTier);
    summary.push(
      filtersState.waystoneTier.min != null && filtersState.waystoneTier.min === filtersState.waystoneTier.max
        ? `換界石階級 ${filtersState.waystoneTier.min}`
        : `換界石階級 ${formatRange(filtersState.waystoneTier)}`,
    );
  }
  if (waystone) {
    applyRange(mapFilters, summary, "map_iir", "物品稀有度", filtersState.mapItemRarity, "%");
    applyRange(mapFilters, summary, "map_packsize", "怪群大小", filtersState.mapPackSize, "%");
    applyRange(mapFilters, summary, "map_rare_monsters", "怪物稀有度", filtersState.mapMonsterRarity, "%");
    applyRange(mapFilters, summary, "map_bonus", "換界石掉落", filtersState.mapDropChance, "%");
    applyRange(mapFilters, summary, "map_magic_monsters", "怪物效能", filtersState.mapMagicMonsters, "%");
  }

  if (filtersState.indexed) {
    tradeFilters.indexed = { option: filtersState.indexed };
    summary.push(`上架時間：${filtersState.indexed}`);
  }
  if (filtersState.collapse) {
    tradeFilters.collapse = { option: "true" };
    summary.push("每位賣家只看最低價");
  }

  const usedStats: SearchFilterStat[] = [];
  const andFilters: SearchFilterStat[] = [];
  const orGroups: Array<{ type: string; value: { min: number }; filters: SearchFilterStat[] }> = [];

  if (filtersState.pseudoMode) {
    for (const pseudo of filtersState.pseudos) {
      if (!pseudo.enabled) continue;
      const filter: SearchFilterStat = { id: pseudo.id };
      if (pseudo.min != null || pseudo.max != null) {
        filter.value = {};
        if (pseudo.min != null) filter.value.min = pseudo.min;
        if (pseudo.max != null) filter.value.max = pseudo.max;
      }
      andFilters.push(filter);
    }
    if (andFilters.length) summary.push(`綜合屬性 ${andFilters.length} 條`);
  }

  for (const mod of filtersState.mods) {
    if (!mod.enabled || !mod.statId) continue;
    if (filtersState.pseudoMode && coveredByPseudo(mod)) continue;
    const filter = modFilter(mod);
    const ids = mod.altStatIds?.length ? mod.altStatIds : [mod.statId];
    if (ids.length > 1) {
      orGroups.push({
        type: "count",
        value: { min: 1 },
        filters: ids.map((id) => ({ ...filter, id })),
      });
    } else {
      andFilters.push(filter);
    }
  }

  usedStats.push(...andFilters, ...orGroups.flatMap((group) => group.filters));
  const statCount = andFilters.length + orGroups.length;
  if (statCount) {
    summary.push(`詞綴條件 ${statCount} 條`);
  }

  (query.stats as Array<{ type: string; filters: SearchFilterStat[] }>)[0].filters = andFilters;
  if (orGroups.length) {
    (query.stats as unknown[]).push(...orGroups);
  }

  if (Object.keys(typeFilters).length) filters.type_filters = { filters: typeFilters };
  if (Object.keys(equipmentFilters).length) filters.equipment_filters = { filters: equipmentFilters };
  if (Object.keys(miscFilters).length) filters.misc_filters = { filters: miscFilters };
  if (Object.keys(mapFilters).length) filters.map_filters = { filters: mapFilters };
  if (Object.keys(tradeFilters).length) filters.trade_filters = { filters: tradeFilters };
  if (Object.keys(filters).length) query.filters = filters;

  return {
    body: {
      query,
      sort: { price: "asc" },
    },
    summary,
    usedStats,
  };
}

export function relaxQuery(built: BuiltQuery): BuiltQuery {
  const body = structuredClone(built.body) as {
    query: { stats: Array<{ type: string; filters: SearchFilterStat[] }> };
  };
  body.query.stats = [{ type: "and", filters: [] }];
  return {
    body: body as unknown as Record<string, unknown>,
    summary: [...built.summary.filter((line) => !line.startsWith("詞綴條件") && !line.startsWith("綜合屬性")), "已放寬：改查同基底、不限詞綴"],
    usedStats: [],
  };
}

function modFilter(mod: { statId?: string; min?: number; max?: number }): SearchFilterStat {
  const filter: SearchFilterStat = { id: mod.statId || "" };
  if (mod.min != null || mod.max != null) {
    filter.value = {};
    if (mod.min != null && Number.isFinite(mod.min)) filter.value.min = mod.min;
    if (mod.max != null && Number.isFinite(mod.max)) filter.value.max = mod.max;
  }
  return filter;
}

function applyRange(
  target: Record<string, unknown>,
  summary: string[],
  key: string,
  label: string,
  range: RangeFilter,
  suffix: string,
): void {
  if (!range?.enabled) return;
  if (range.min == null && range.max == null) return;
  target[key] = rangeValue(range);
  summary.push(`${label} ${formatRange(range)}${suffix}`);
}

function rangeValue(range: RangeFilter): { min?: number; max?: number } {
  const value: { min?: number; max?: number } = {};
  if (range.min != null && Number.isFinite(range.min)) value.min = range.min;
  if (range.max != null && Number.isFinite(range.max)) value.max = range.max;
  return value;
}

function formatRange(range: RangeFilter): string {
  if (range.min != null && range.max != null && range.min === range.max) return String(range.min);
  if (range.min != null && range.max != null) return `${range.min}–${range.max}`;
  if (range.min != null) return `≥ ${range.min}`;
  if (range.max != null) return `≤ ${range.max}`;
  return "";
}

export function currencyIdForItem(item: ParsedItem, catalog: Catalog): string | undefined {
  return catalog.currencyIdByName.get(item.baseType) || catalog.currencyIdByName.get(item.name);
}

export function tradeSearchUrl(league: string, queryId: string): string {
  return `https://pathofexile.tw/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(queryId)}`;
}

export { defaultSearchFilters, relaxFilters } from "./filters";
