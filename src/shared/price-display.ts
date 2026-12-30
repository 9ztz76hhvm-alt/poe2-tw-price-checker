import { formatAmount, priceText } from "./sell";
import type { PriceGroup, SellSummary } from "./types";

export function groupSummaryText(group: Pick<PriceGroup, "min" | "secondMin" | "count">): string {
  const parts = [`最低 ${formatAmount(group.min)}`];
  if (group.secondMin != null) parts.push(`第二低 ${formatAmount(group.secondMin)}`);
  parts.push(`${group.count} 位賣家`);
  return parts.join(" · ");
}

export function groupPriceChips(group: Pick<PriceGroup, "samples" | "currencyName">): string[] {
  return (group.samples || []).slice(0, 5).map((amount) => priceText(amount, group.currencyName));
}

export function renderGroupSummaryHtml(group: PriceGroup): string {
  const chips = groupPriceChips(group)
    .map((text) => `<span class="price-chip">${escapeHtml(text)}</span>`)
    .join("");
  return `<p class="group-summary">${escapeHtml(group.currencyName)} <span class="rest">${escapeHtml(groupSummaryText(group))}</span></p>${
    chips ? `<p class="price-chips">${chips}</p>` : ""
  }`;
}

export function sellSpeechHtml(sell: SellSummary): string {
  if (sell.junk || sell.noIdentical || sell.source === "none") {
    const mode = sell.searchMode === "base" ? "底材" : "一般";
    return `<p class="mode-line">目前：${mode}</p>${escapeHtml(sell.speech)}<span class="hint">點我看完整明細 ▸</span>`;
  }
  const lowest = sell.ignoredOutliers
    ? `<span class="num">${escapeHtml(`最低 ${sell.lowestText}`)}<span class="skip-note">${escapeHtml("（疑似誤標，已略過）")}</span></span>`
    : `<span class="num">${escapeHtml(sell.lowestText)}</span>`;
  const suggested = `<span class="num good">${escapeHtml(sell.suggestedText)}</span>`;
  const lowestEquiv = !sell.ignoredOutliers && sell.lowestEquivalentText ? ` <span class="equiv">${escapeHtml(sell.lowestEquivalentText)}</span>` : "";
  const suggestedEquiv = sell.suggestedEquivalentText ? ` <span class="equiv">${escapeHtml(sell.suggestedEquivalentText)}</span>` : "";
  const second = sell.secondLowestText ? `<p class="price-line">第二低 ${escapeHtml(sell.secondLowestText)}</p>` : "";
  const copy = sell.copyText
    ? ` <button type="button" class="copy-inline" data-copy="${escapeHtml(sell.copyText)}">複製</button>`
    : "";
  const lead =
    sell.searchMode === "base"
      ? sell.fewListings
        ? `同底材、同詞綴的魔法裝很少，只有 <span class="num">${sell.comparableCount}</span> 筆～`
        : `同底材、同詞綴的魔法裝有 <span class="num">${sell.comparableCount}</span> 筆～`
      : sell.fewListings
        ? `詞綴一模一樣的很少，只有 <span class="num">${sell.comparableCount}</span> 筆～`
        : `詞綴一模一樣的有 <span class="num">${sell.comparableCount}</span> 筆～`;
  const mode = sell.searchMode === "base" ? "底材" : "一般";
  const lowestLine = sell.ignoredOutliers ? lowest : `最低賣 ${lowest}${lowestEquiv}`;
  return `<p class="mode-line">目前：${mode}</p><p class="lead">${lead}</p><p class="price-line">${lowestLine}</p>${second}<p>建議掛 ${suggested}${suggestedEquiv}${copy} 就能快賣！</p><span class="hint">點我看完整明細 ▸</span>`;
}

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
