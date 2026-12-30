const FULLWIDTH_COLON = /\uFF1A/g;

export function normalizeNewlines(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function normalizeColon(line: string): string {
  return line.replace(FULLWIDTH_COLON, ":");
}

export function isSeparator(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length >= 4 && /^-+$/.test(trimmed);
}

export function stripMarkup(text: string): string {
  return text
    .replace(/<<[^>]+>>/g, "")
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2")
    .replace(/\[([^\]]+)\]/g, "$1");
}

export function stripAdvancedRanges(text: string): string {
  return text.replace(/\((\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\)/g, "");
}

const TAG_RE =
  /\s*\((implicit|enchant|rune|crafted|fractured|desecrated|scourge|crucible|veiled|mutated|sanctum|固定|附魔|增幅|工藝|破裂|褻瀆)\)\s*$/i;

export function splitModTag(line: string): { text: string; tag?: string } {
  const match = line.match(TAG_RE);
  if (!match) return { text: line.trim() };
  return { text: line.slice(0, match.index).trim(), tag: match[1].toLowerCase() };
}

export function tagToKind(tag?: string): ParsedKind {
  switch ((tag || "").toLowerCase()) {
    case "implicit":
    case "固定":
      return "implicit";
    case "enchant":
    case "附魔":
      return "enchant";
    case "rune":
    case "增幅":
      return "rune";
    case "crafted":
    case "工藝":
      return "crafted";
    case "fractured":
    case "破裂":
      return "fractured";
    case "desecrated":
    case "褻瀆":
      return "desecrated";
    case "sanctum":
      return "sanctum";
    default:
      return "explicit";
  }
}

type ParsedKind =
  | "explicit"
  | "implicit"
  | "enchant"
  | "rune"
  | "crafted"
  | "fractured"
  | "desecrated"
  | "sanctum";

export function extractNumbers(text: string): number[] {
  const cleaned = stripAdvancedRanges(text);
  const matches = cleaned.match(/[+-]?\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map((value) => Number(value)).filter((value) => Number.isFinite(value));
}

export function signatureOf(text: string): string {
  return stripMarkup(stripAdvancedRanges(normalizeColon(text)))
    .replace(/\s+/g, "")
    .replace(/^[+＋]/, "")
    .replace(/[+-]?\d+(?:\.\d+)?/g, "#")
    .replace(/＃/g, "#")
    .replace(/\+#/g, "#")
    .replace(/一個/g, "一名");
}

export function signatureKeys(text: string): string[] {
  const base = signatureOf(text);
  const keys = new Set<string>();
  if (base) keys.add(base);
  if (base.startsWith("#") && base.length > 1) keys.add(`${base.slice(1)}#`);
  if (base.endsWith("#") && !base.startsWith("#") && base.length > 1) keys.add(`#${base.slice(0, -1)}`);
  return [...keys];
}

export function readLabeledNumber(line: string, labels: string[]): number | undefined {
  const normalized = normalizeColon(line).trim();
  for (const label of labels) {
    if (normalized.startsWith(label)) {
      const rest = normalized.slice(label.length);
      const match = rest.match(/[+-]?\d+(?:\.\d+)?/);
      if (match) return Number(match[0]);
    }
  }
  return undefined;
}

export function startsWithLabel(line: string, labels: string[]): boolean {
  const normalized = normalizeColon(line).trim();
  return labels.some((label) => normalized.startsWith(label));
}

export function labelValue(line: string, labels: string[]): string | undefined {
  const normalized = normalizeColon(line).trim();
  for (const label of labels) {
    if (normalized.startsWith(label)) {
      return normalized.slice(label.length).trim();
    }
  }
  return undefined;
}
