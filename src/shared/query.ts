import type { AppSettings, BuiltQuery, Catalog, ParsedItem, SearchFilterStat } from "./types";

const EQUIPMENT_RARITIES = new Set(["normal", "magic", "rare", "unique"]);

export function buildTradeQuery(
  item: ParsedItem,
  catalog: Catalog,
  settings: Pick<AppSettings, "status" | "includeRareStats" | "statTolerance">,
): BuiltQuery {
  const summary: string[] = [];
  const filters: Record<string, unknown> = {};
  const typeFilters: Record<string, unknown> = {};
  const miscFilters: Record<string, unknown> = {};
  const mapFilters: Record<string, unknown> = {};

  const query: Record<string, unknown> = {
    status: { option: settings.status },
    stats: [{ type: "and", filters: [] as SearchFilterStat[] }],
  };

  if (item.rarity === "unique" && item.identified && item.name) {
    query.name = item.name;
    summary.push(`傳奇：${item.name}`);
  }

  if (item.baseType) {
    query.type = item.baseType;
    summary.push(`基底：${item.baseType}`);
  }

  if (item.rarity === "unique") {
    typeFilters.rarity = { option: "unique" };
  } else if (item.rarity === "rare" || item.rarity === "magic" || item.rarity === "normal") {
    if (EQUIPMENT_RARITIES.has(item.rarity) && isEquipment(item)) {
      typeFilters.rarity = { option: item.rarity };
      summary.push(`稀有度：${item.rarityText || item.rarity}`);
    }
  }

  if (!item.identified) {
    miscFilters.identified = { option: "false" };
    summary.push("未鑑定");
  }

  if (item.corrupted) {
    miscFilters.corrupted = { option: "true" };
    summary.push("已汙染");
  }

  if (item.gemLevel && (item.rarity === "gem" || item.itemClass.includes("寶石"))) {
    miscFilters.gem_level = { min: item.gemLevel };
    summary.push(`寶石等級 ≥ ${item.gemLevel}`);
  }

  if (item.quality && (item.rarity === "gem" || item.itemClass.includes("寶石"))) {
    typeFilters.quality = { min: item.quality };
    summary.push(`品質 ≥ ${item.quality}%`);
  }

  const waystone = isWaystone(item);
  if (item.waystoneTier) {
    mapFilters.map_tier = { min: item.waystoneTier, max: item.waystoneTier };
    summary.push(`換界石階級 ${item.waystoneTier}`);
  }
  if (waystone) {
    addMapMinimum(mapFilters, summary, "map_iir", "物品稀有度", item.mapItemRarity);
    addMapMinimum(mapFilters, summary, "map_packsize", "怪群大小", item.mapPackSize);
    addMapMinimum(mapFilters, summary, "map_rare_monsters", "怪物稀有度", item.mapMonsterRarity);
    addMapMinimum(mapFilters, summary, "map_bonus", "換界石掉落", item.mapDropChance);
  }

  const usedStats: SearchFilterStat[] = [];
  const andFilters: SearchFilterStat[] = [];
  const orGroups: Array<{ type: string; value: { min: number }; filters: SearchFilterStat[] }> = [];
  const shouldUseStats =
    settings.includeRareStats &&
    (item.rarity === "rare" || item.rarity === "magic") &&
    item.identified &&
    !waystone;

  if (shouldUseStats) {
    for (const mod of item.mods) {
      if (!mod.statId || mod.kind === "implicit" || mod.kind === "enchant") continue;
      const filter = statFilter(mod.statId, mod.text, mod.statText, mod.values, settings.statTolerance);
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
      summary.push(`詞綴條件 ${statCount} 條（容差 ${Math.round(settings.statTolerance * 100)}%）`);
    }
  }

  (query.stats as Array<{ type: string; filters: SearchFilterStat[] }>)[0].filters = andFilters;
  if (orGroups.length) {
    (query.stats as unknown[]).push(...orGroups);
  }

  if (Object.keys(typeFilters).length) {
    filters.type_filters = { filters: typeFilters };
  }
  if (Object.keys(miscFilters).length) {
    filters.misc_filters = { filters: miscFilters };
  }
  if (Object.keys(mapFilters).length) {
    filters.map_filters = { filters: mapFilters };
  }
  if (Object.keys(filters).length) {
    query.filters = filters;
  }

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
    summary: [...built.summary.filter((line) => !line.startsWith("詞綴條件")), "已放寬：改查同基底、不限詞綴"],
    usedStats: [],
  };
}

function isEquipment(item: ParsedItem): boolean {
  const cls = item.itemClass;
  if (!cls) return item.mods.length > 0;
  return !/(通貨|寶石|命運卡|地圖碎片|換界石)/.test(cls) || item.mods.length > 0;
}

function isWaystone(item: ParsedItem): boolean {
  return Boolean(item.waystoneTier) || /換界石|引路石/.test(`${item.itemClass} ${item.baseType}`);
}

function addMapMinimum(
  mapFilters: Record<string, unknown>,
  summary: string[],
  key: string,
  label: string,
  value: number | undefined,
): void {
  if (value == null || !Number.isFinite(value)) return;
  mapFilters[key] = { min: value };
  summary.push(`${label} ≥ ${value}%`);
}

function statFilter(
  id: string,
  text: string,
  statText: string | undefined,
  values: number[],
  tolerance: number,
): SearchFilterStat {
  if (!values.length) return { id };
  const negated = /減少|降低/.test(text) && /增加|提高/.test(statText || "");
  const reductionBonus = !negated && /減少/.test(statText || "");
  const lowerIsBetter = negated || (!reductionBonus && /降低|更少/.test(text));
  const signed = negated ? -Math.abs(values.length >= 2 && /至/.test(text) ? (values[0] + values[1]) / 2 : values[0]) : null;
  if (signed != null) return ranged(id, signed, true, tolerance);
  if (values.length >= 2 && /至/.test(text)) {
    const avg = (values[0] + values[1]) / 2;
    return ranged(id, avg, lowerIsBetter, tolerance);
  }
  return ranged(id, values[0], lowerIsBetter, tolerance);
}

function ranged(
  id: string,
  value: number,
  lowerIsBetter: boolean,
  tolerance: number,
): SearchFilterStat {
  if (lowerIsBetter || value < 0) {
    const max = value >= 0 ? roundNice(value / Math.max(tolerance, 0.1)) : roundNice(value * tolerance);
    return { id, value: { max } };
  }
  const min = Math.abs(value) < 2 ? value : roundNice(value * tolerance);
  return { id, value: { min } };
}

function roundNice(value: number): number {
  if (Number.isInteger(value)) return value;
  return Math.round(value * 10) / 10;
}

export function currencyIdForItem(item: ParsedItem, catalog: Catalog): string | undefined {
  return catalog.currencyIdByName.get(item.baseType) || catalog.currencyIdByName.get(item.name);
}

export function tradeSearchUrl(league: string, queryId: string): string {
  return `https://pathofexile.tw/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(queryId)}`;
}
