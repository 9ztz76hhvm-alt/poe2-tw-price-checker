const titleEl = document.getElementById("title");
const subtitleEl = document.getElementById("subtitle");
const contentEl = document.getElementById("content");
const footerEl = document.getElementById("footer");
const openTradeBtn = document.getElementById("open-trade");
const closeBtn = document.getElementById("close");
let currentTradeUrl = "";

openTradeBtn.addEventListener("click", () => {
  if (currentTradeUrl) window.poe2.openTrade(currentTradeUrl);
});

closeBtn.addEventListener("click", () => window.poe2.closeOverlay());
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.poe2.closeOverlay();
});

window.poe2.onOverlayState((payload) => {
  if (!payload) return;
  if (payload.status === "loading") {
    titleEl.textContent = "查價中";
    subtitleEl.textContent = "台服市集";
    footerEl.hidden = true;
    currentTradeUrl = "";
    contentEl.innerHTML = `<p class="muted">${escapeHtml(payload.message || "查詢中…")}</p>`;
    return;
  }
  if (payload.status === "error") {
    titleEl.textContent = "查價失敗";
    subtitleEl.textContent = "台服市集";
    footerEl.hidden = true;
    currentTradeUrl = "";
    contentEl.innerHTML = `<p class="error">${escapeHtml(payload.message || "未知錯誤")}</p>`;
    return;
  }
  if (payload.status === "result") renderResult(payload.result);
});

function renderResult(result) {
  const item = result.item || {};
  titleEl.textContent = item.displayName || item.name || "查價結果";
  subtitleEl.textContent = `${result.league || ""} · ${item.baseType || item.itemClass || ""}`;

  const parts = [];
  parts.push(
    `<p class="muted">稀有度 ${escapeHtml(item.rarityText || "")}${item.itemLevel ? ` · 物品等級 ${item.itemLevel}` : ""}${item.corrupted ? " · 已汙染" : ""}</p>`,
  );

  const currencyItem = item.rarity === "currency";
  if (currencyItem && result.exchange && result.exchange.length) {
    const best = result.exchange[0];
    parts.push(
      `<div class="price-hero"><div>交易所最低<br><strong>${formatAmount(best.ratio)} ${escapeHtml(best.haveName)}</strong></div><div>物品掛單<br><strong>${result.total}</strong></div></div>`,
    );
  } else if (result.listings && result.listings.length) {
    const cheapest = result.listings[0];
    const group = (result.groups || []).find((entry) => entry.currency === cheapest.currency);
    const median = group ? group.median : cheapest.amount;
    parts.push(
      `<div class="price-hero"><div>最低價<br><strong>${formatAmount(cheapest.amount)} ${escapeHtml(cheapest.currencyName)}</strong></div><div>同幣別中位<br><strong>${formatAmount(median)} ${escapeHtml(cheapest.currencyName)}</strong></div><div>掛單<br><strong>${result.total}</strong></div></div>`,
    );
    for (const group of result.groups || []) {
      parts.push(
        `<p class="muted">${escapeHtml(group.currencyName)}：${group.samples.map(formatAmount).join("、 ")}（此幣別賣家 ${group.count} 位）</p>`,
      );
    }
  } else if (result.exchange && result.exchange.length) {
    const best = result.exchange[0];
    parts.push(
      `<div class="price-hero"><div>交易所最低<br><strong>${formatAmount(best.ratio)} ${escapeHtml(best.haveName)}</strong></div><div>物品掛單<br><strong>${result.total}</strong></div></div>`,
    );
  } else {
    parts.push(`<p class="muted">目前沒有符合的標價掛單。總筆數 ${result.total || 0}。</p>`);
  }

  if (result.exchange && result.exchange.length) {
    parts.push('<p class="muted">通貨交易所</p><ul class="notes">');
    for (const quote of result.exchange.slice(0, 5)) {
      parts.push(
        `<li>1 ${escapeHtml(quote.wantName)} ≈ ${formatAmount(quote.ratio)} ${escapeHtml(quote.haveName)}${quote.stock != null ? ` · 存量 ${quote.stock}` : ""}</li>`,
      );
    }
    parts.push("</ul>");
  }

  if (result.listings && result.listings.length) {
    parts.push("<table><thead><tr><th>價格</th><th>物品</th><th>賣家</th></tr></thead><tbody>");
    for (const listing of result.listings) {
      parts.push(
        `<tr><td>${formatAmount(listing.amount)} ${escapeHtml(listing.currencyName)}</td><td>${escapeHtml(listing.itemName || "")}${listing.itemLevel ? ` · ${listing.itemLevel}` : ""}</td><td>${escapeHtml(listing.account || "")}</td></tr>`,
      );
    }
    parts.push("</tbody></table>");
  }

  if (result.querySummary && result.querySummary.length) {
    parts.push('<ul class="summary">' + result.querySummary.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }

  const unmatched = (item.mods || []).filter((mod) => mod.unmatched).map((mod) => mod.text);
  if (unmatched.length) {
    parts.push(
      `<p class="muted">尚未對上交易站詞綴：</p><ul class="mods">${unmatched.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
    );
  }

  if (result.notes && result.notes.length) {
    parts.push('<ul class="notes">' + result.notes.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }

  currentTradeUrl = result.tradeUrl || "";
  footerEl.hidden = !currentTradeUrl;
  contentEl.innerHTML = parts.join("");
}

function medianAmount(values) {
  const sorted = values.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

function formatAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
