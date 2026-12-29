import type { Catalog, ItemEntry, StatEntry } from "./types";
import { signatureOf } from "./text";

interface ItemsPayload {
  result: Array<{
    id: string;
    label?: string;
    entries: Array<{
      type?: string;
      name?: string;
      text?: string;
      disc?: string;
      flags?: { unique?: boolean };
    }>;
  }>;
}

interface StatsPayload {
  result: Array<{
    id: string;
    entries: Array<{ id: string; text: string; type?: string }>;
  }>;
}

interface StaticPayload {
  result: Array<{
    id: string;
    entries: Array<{ id: string; text: string }>;
  }>;
}

export function buildCatalog(
  items: ItemsPayload,
  stats: StatsPayload,
  staticData: StaticPayload,
): Catalog {
  const baseSet = new Set<string>();
  const uniqueNames = new Set<string>();
  const uniqueByName = new Map<string, ItemEntry[]>();
  const itemsByType = new Map<string, ItemEntry[]>();

  for (const group of items.result || []) {
    for (const raw of group.entries || []) {
      if (!raw.type) continue;
      const entry: ItemEntry = {
        type: raw.type,
        name: raw.name,
        text: raw.text,
        disc: raw.disc,
        flags: raw.flags,
        category: group.id,
      };
      const list = itemsByType.get(entry.type) || [];
      list.push(entry);
      itemsByType.set(entry.type, list);
      if (!entry.flags?.unique) {
        baseSet.add(entry.type);
      }
      if (entry.name) {
        uniqueNames.add(entry.name);
        const uniques = uniqueByName.get(entry.name) || [];
        uniques.push(entry);
        uniqueByName.set(entry.name, uniques);
        baseSet.add(entry.type);
      }
    }
  }

  const basesByLength = [...baseSet].sort((a, b) => b.length - a.length || a.localeCompare(b, "zh-Hant"));

  const currencyIdByName = new Map<string, string>();
  const currencyNameById = new Map<string, string>();
  for (const group of staticData.result || []) {
    for (const entry of group.entries || []) {
      if (!entry.id || entry.id === "sep" || !entry.text) continue;
      if (!currencyNameById.has(entry.id)) {
        currencyNameById.set(entry.id, entry.text);
      }
      if (!currencyIdByName.has(entry.text)) {
        currencyIdByName.set(entry.text, entry.id);
      }
    }
  }

  const statEntries: StatEntry[] = [];
  const statsBySignature = new Map<string, StatEntry[]>();
  for (const group of stats.result || []) {
    for (const raw of group.entries || []) {
      if (!raw.id || !raw.text) continue;
      const entry: StatEntry = {
        id: raw.id,
        text: raw.text,
        type: raw.type || group.id,
      };
      statEntries.push(entry);
      for (const line of raw.text.split("\n")) {
        const signature = signatureOf(line);
        if (!signature) continue;
        const bucket = statsBySignature.get(signature) || [];
        bucket.push(entry);
        statsBySignature.set(signature, bucket);
      }
    }
  }

  return {
    basesByLength,
    baseSet,
    uniqueNames,
    uniqueByName,
    itemsByType,
    currencyIdByName,
    currencyNameById,
    stats: statEntries,
    statsBySignature,
  };
}

export function findBaseSuffix(name: string, catalog: Catalog): string | undefined {
  const cleaned = name.trim();
  if (catalog.baseSet.has(cleaned)) return cleaned;
  for (const base of catalog.basesByLength) {
    if (cleaned.endsWith(base) && cleaned.length > base.length) {
      return base;
    }
  }
  return undefined;
}

const KIND_ORDER: Record<string, string[]> = {
  implicit: ["implicit", "explicit"],
  enchant: ["enchant", "implicit", "explicit"],
  rune: ["rune", "explicit"],
  crafted: ["crafted", "explicit"],
  fractured: ["fractured", "explicit"],
  desecrated: ["desecrated", "explicit"],
  sanctum: ["sanctum", "explicit"],
  explicit: ["explicit", "crafted", "fractured", "desecrated", "rune", "implicit"],
  unknown: ["explicit", "implicit", "rune", "crafted", "fractured", "desecrated", "enchant"],
};

export function matchStat(
  line: string,
  kind: string,
  catalog: Catalog,
): StatEntry | undefined {
  const signature = signatureOf(line);
  const candidates = catalog.statsBySignature.get(signature);
  if (!candidates || candidates.length === 0) return undefined;
  const order = KIND_ORDER[kind] || KIND_ORDER.unknown;
  for (const preferred of order) {
    const hit = candidates.find((entry) => entry.type === preferred);
    if (hit) return hit;
  }
  return candidates[0];
}
