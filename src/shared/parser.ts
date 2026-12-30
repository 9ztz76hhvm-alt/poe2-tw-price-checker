import type { Catalog, ModKind, ParsedItem, ParsedMod, Rarity } from "./types";
import { equivalentStatIds, findBaseSuffix, matchStat } from "./catalog";
import {
  extractNumbers,
  isSeparator,
  labelValue,
  normalizeColon,
  normalizeNewlines,
  readLabeledNumber,
  splitModTag,
  startsWithLabel,
  stripAdvancedRanges,
  stripMarkup,
  tagToKind,
} from "./text";

const RARITY_MAP: Record<string, Rarity> = {
  普通: "normal",
  一般: "normal",
  正常: "normal",
  中: "normal",
  Normal: "normal",
  魔法: "magic",
  Magic: "magic",
  稀有: "rare",
  Rare: "rare",
  傳奇: "unique",
  Unique: "unique",
  寶石: "gem",
  Gem: "gem",
  通貨: "currency",
  Currency: "currency",
  命運卡: "currency",
  任務: "quest",
};

const PROPERTY_LABELS = [
  "品質:",
  "消耗:",
  "使用時間:",
  "物理傷害:",
  "元素傷害:",
  "閃電傷害:",
  "冰冷傷害:",
  "火焰傷害:",
  "混沌傷害:",
  "暴擊率:",
  "每秒攻擊次數:",
  "護甲值:",
  "閃避值:",
  "能量護盾:",
  "保護:",
  "格擋機率:",
  "精魂:",
  "護符欄位:",
  "重新裝填時間:",
  "裝填時間:",
  "堆疊數量:",
  "物品等級:",
  "等級:",
  "需求:",
  "插槽:",
  "換界石階級:",
  "地圖階級:",
  "區域等級:",
  "地區等級:",
  "怪物等級:",
  "可用的復活數:",
  "怪群大小:",
  "怪物群大小:",
  "怪物稀有度:",
  "怪物效能:",
  "怪物效用:",
  "物品數量:",
  "物品稀有度:",
  "換界石掉落機率:",
  "找到黃金:",
  "賦予技能:",
];

const FLAG_LINES = new Set([
  "已汙染",
  "已複製",
  "聖化的",
  "破裂之物",
  "不可調整的",
  "未鑑定",
  "貼模傳奇",
  "雙重 Corrupted",
]);

const HELP_PREFIXES = [
  "將此",
  "右鍵",
  "放置",
  "使用此",
  "可與",
  "可以和",
  "在你的",
  "點擊",
];

export function looksLikeItemText(text: string): boolean {
  const normalized = normalizeColon(normalizeNewlines(text));
  return normalized.includes("物品種類:") || normalized.includes("稀有度:");
}

export function parseItemText(raw: string, catalog?: Catalog): ParsedItem {
  const text = normalizeNewlines(raw).trim();
  if (!looksLikeItemText(text)) {
    throw new Error("剪貼簿內容不是物品資料。請在遊戲中把滑鼠移到物品上再查價。");
  }

  const sections = splitSections(text);
  const header = sections[0] || [];
  const item: ParsedItem = {
    raw: text,
    itemClass: "",
    rarity: "unknown",
    rarityText: "",
    name: "",
    baseType: "",
    displayName: "",
    sockets: "",
    runeSockets: 0,
    identified: true,
    corrupted: false,
    mirrored: false,
    sanctified: false,
    fractured: false,
    mods: [],
    warnings: [],
  };

  parseHeader(header, item);

  for (const section of sections.slice(1)) {
    parseSection(section, item);
  }

  resolveNames(item, catalog);
  resolveMods(item, catalog);
  if (item.waystoneTier == null) {
    const tier = `${item.baseType} ${item.name}`.match(/階級\s*(\d+)/);
    if (tier && /換界石|引路石/.test(`${item.itemClass} ${item.baseType} ${item.name}`)) {
      item.waystoneTier = Number(tier[1]);
    }
  }

  if (!item.displayName) {
    item.displayName = item.name || item.baseType || "未知物品";
  }
  return item;
}

function splitSections(text: string): string[][] {
  const lines = text.split("\n").map((line) => line.replace(/\s+$/g, ""));
  const sections: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (isSeparator(line)) {
      sections.push(current);
      current = [];
      continue;
    }
    if (line.trim() === "") continue;
    current.push(line);
  }
  sections.push(current);
  return sections.filter((section, index) => section.length > 0 || index === 0);
}

function parseHeader(lines: string[], item: ParsedItem): void {
  const names: string[] = [];
  for (const rawLine of lines) {
    const line = normalizeColon(stripMarkup(rawLine)).trim();
    const itemClass = labelValue(line, ["物品種類:", "Item Class:"]);
    if (itemClass !== undefined) {
      item.itemClass = itemClass.replace(/\(.*\)$/, "").trim();
      continue;
    }
    const rarityText = labelValue(line, ["稀有度:", "Rarity:"]);
    if (rarityText !== undefined) {
      item.rarityText = rarityText;
      item.rarity = RARITY_MAP[rarityText] || "unknown";
      continue;
    }
    if (line.startsWith("你無法使用這項裝備")) continue;
    names.push(line);
  }

  if (names.length >= 2) {
    item.name = names[0];
    item.baseType = names[1];
  } else if (names.length === 1) {
    item.name = names[0];
    item.baseType = names[0];
  }
}

function parseSection(lines: string[], item: ParsedItem): void {
  if (lines.length === 0) return;
  const first = normalizeColon(lines[0]).trim();

  if (startsWithLabel(first, ["需求:", "需求"])) {
    parseRequirements(lines, item);
    return;
  }

  if (lines.every((line) => isPropertyOrFlag(line))) {
    for (const line of lines) applyPropertyOrFlag(line, item);
    return;
  }

  if (lines.some((line) => FLAG_LINES.has(normalizeColon(line).trim()) || /^未鑑定/.test(normalizeColon(line).trim()))) {
    for (const line of lines) applyPropertyOrFlag(line, item);
    const leftover = lines.filter((line) => !isFlagLine(line) && !isNoteOrHelp(line));
    if (leftover.length) parseMods(leftover, item);
    return;
  }

  if (isNoteOrHelp(first) || lines.every((line) => isNoteOrHelp(line) || isFlavour(line))) {
    for (const line of lines) applyPropertyOrFlag(line, item);
    return;
  }

  parseMods(lines, item);
}

function isPropertyOrFlag(line: string): boolean {
  const normalized = normalizeColon(line).trim();
  if (isFlagLine(normalized) || isNoteOrHelp(normalized)) return true;
  return PROPERTY_LABELS.some((label) => normalized.startsWith(label) || normalized === label.replace(/:$/, ""));
}

function isFlagLine(line: string): boolean {
  const normalized = normalizeColon(line).trim();
  return FLAG_LINES.has(normalized) || /^未鑑定/.test(normalized);
}

function isNoteOrHelp(line: string): boolean {
  const normalized = normalizeColon(line).trim();
  if (normalized.startsWith("備註:") || normalized.startsWith("Note:")) return true;
  return HELP_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isFlavour(line: string): boolean {
  const normalized = line.trim();
  return normalized.startsWith("\"") || normalized.startsWith("「") || normalized.startsWith("『");
}

function applyPropertyOrFlag(rawLine: string, item: ParsedItem): void {
  const line = normalizeColon(stripMarkup(rawLine)).trim();
  if (!line) return;

  if (line === "已汙染" || line === "雙重 Corrupted") item.corrupted = true;
  if (line === "已複製") item.mirrored = true;
  if (line === "聖化的") item.sanctified = true;
  if (line === "破裂之物") item.fractured = true;
  const unidentified = line.match(/^未鑑定(?:\s*\(階級\s*(\d+)\))?$/);
  if (unidentified) {
    item.identified = false;
    if (unidentified[1]) item.unidentifiedTier = Number(unidentified[1]);
  }

  const quality = readLabeledNumber(line, ["品質:"]);
  if (quality !== undefined) item.quality = quality;

  const itemLevel = readLabeledNumber(line, ["物品等級:"]);
  if (itemLevel !== undefined) item.itemLevel = itemLevel;

  const gemLevel = readLabeledNumber(line, ["等級:"]);
  if (gemLevel !== undefined && (item.rarity === "gem" || item.itemClass.includes("寶石"))) {
    item.gemLevel = gemLevel;
  }

  const waystone = readLabeledNumber(line, ["換界石階級:", "地圖階級:"]);
  if (waystone !== undefined) item.waystoneTier = waystone;

  const mapItemRarity = readLabeledNumber(line, ["物品稀有度:"]);
  if (mapItemRarity !== undefined) item.mapItemRarity = mapItemRarity;

  const mapPackSize = readLabeledNumber(line, ["怪群大小:", "怪物群大小:"]);
  if (mapPackSize !== undefined) item.mapPackSize = mapPackSize;

  const mapMonsterRarity = readLabeledNumber(line, ["怪物稀有度:"]);
  if (mapMonsterRarity !== undefined) item.mapMonsterRarity = mapMonsterRarity;

  const mapDropChance = readLabeledNumber(line, ["換界石掉落機率:"]);
  if (mapDropChance !== undefined) item.mapDropChance = mapDropChance;

  const mapMagicMonsters = readLabeledNumber(line, ["怪物效能:", "怪物效用:"]);
  if (mapMagicMonsters !== undefined) item.mapMagicMonsters = mapMagicMonsters;

  const area = readLabeledNumber(line, ["區域等級:", "地區等級:"]);
  if (area !== undefined) item.areaLevel = area;

  if (startsWithLabel(line, ["堆疊數量:"])) {
    const match = line.match(/堆疊數量:\s*(\d+)\s*(?:\/\s*(\d+))?/);
    if (match) {
      item.stackSize = Number(match[1]);
      if (match[2]) item.stackMax = Number(match[2]);
    }
  }

  if (startsWithLabel(line, ["插槽:"])) {
    item.sockets = labelValue(line, ["插槽:"]) || "";
    item.runeSockets = (item.sockets.match(/[A-Za-z]/g) || []).length;
  }

  if (startsWithLabel(line, ["需求:"])) {
    const level = line.match(/等級\s*:?\s*(\d+)/);
    if (level) item.requirementsLevel = Number(level[1]);
  }
}

function parseRequirements(lines: string[], item: ParsedItem): void {
  for (const raw of lines) {
    const line = normalizeColon(stripMarkup(raw)).trim();
    const level = line.match(/等級\s*:?\s*(\d+)/);
    if (level) item.requirementsLevel = Number(level[1]);
  }
}

function parseMods(lines: string[], item: ParsedItem): void {
  let pendingKind: ModKind | undefined;
  for (const raw of lines) {
    const line = normalizeColon(stripMarkup(raw)).trim();
    if (!line || isNoteOrHelp(line) || isFlavour(line)) continue;
    if (isFlagLine(line)) {
      applyPropertyOrFlag(line, item);
      continue;
    }
    if (isPropertyOrFlag(line)) {
      applyPropertyOrFlag(line, item);
      continue;
    }

    const advanced = line.match(/^\{\s*(.+)\}$/);
    if (advanced) {
      pendingKind = kindFromAdvancedHeader(advanced[1]);
      continue;
    }

    const { text, tag } = splitModTag(line);
    const cleaned = stripAdvancedRanges(text).replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const kind = tag ? tagToKind(tag) : pendingKind || "explicit";
    pendingKind = undefined;
    item.mods.push({
      text: cleaned,
      kind,
      values: extractNumbers(text),
      unmatched: true,
    });
  }
}

function kindFromAdvancedHeader(header: string): ModKind {
  if (header.includes("固定")) return "implicit";
  if (header.includes("附魔") || header.includes("汙染")) return "enchant";
  if (header.includes("增幅") || header.includes("符文")) return "rune";
  if (header.includes("工藝")) return "crafted";
  if (header.includes("破裂")) return "fractured";
  if (header.includes("褻瀆")) return "desecrated";
  if (header.includes("傳奇")) return "explicit";
  return "explicit";
}

function resolveNames(item: ParsedItem, catalog?: Catalog): void {
  item.name = item.name.replace(/^精良的\s+/, "").replace(/^卓越的?\s+/, "").trim();
  item.baseType = item.baseType.replace(/^精良的\s+/, "").replace(/^卓越的?\s+/, "").trim();

  if (!catalog) {
    item.displayName = item.rarity === "rare" || item.rarity === "unique" ? item.name : item.baseType || item.name;
    return;
  }

  if (item.rarity === "unique" && catalog.uniqueNames.has(item.name)) {
    const options = catalog.uniqueByName.get(item.name) || [];
    if (!catalog.baseSet.has(item.baseType) && options[0]) {
      item.baseType = options[0].type;
    }
    item.displayName = item.name;
    return;
  }

  if (catalog.baseSet.has(item.baseType)) {
    item.displayName =
      item.rarity === "rare" || item.rarity === "unique" || item.rarity === "magic"
        ? item.name
        : item.baseType;
    return;
  }

  const suffix = findBaseSuffix(item.name, catalog) || findBaseSuffix(item.baseType, catalog);
  if (suffix) {
    item.baseType = suffix;
    if (item.rarity === "normal" || item.rarity === "currency" || item.rarity === "gem") {
      item.name = suffix;
    }
  } else if (!catalog.baseSet.has(item.baseType)) {
    item.warnings.push(`無法對應基底「${item.baseType || item.name}」到台服交易資料。`);
  }

  item.displayName =
    item.rarity === "rare" || item.rarity === "unique" || item.rarity === "magic"
      ? item.name
      : item.baseType || item.name;
}

function resolveMods(item: ParsedItem, catalog?: Catalog): void {
  if (!catalog) return;
  for (const mod of item.mods) {
    const matched = matchStat(mod.text, mod.kind, catalog);
    if (matched) {
      mod.statId = matched.id;
      mod.statText = matched.text;
      const equivalents = equivalentStatIds(matched, catalog);
      if (equivalents.length > 1) mod.altStatIds = equivalents;
      mod.unmatched = false;
    }
  }
}

export function unmatchedMods(item: ParsedItem): ParsedMod[] {
  return item.mods.filter((mod) => mod.unmatched);
}
