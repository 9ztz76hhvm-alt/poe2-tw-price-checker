const titleEl = document.getElementById("title");
const subtitleEl = document.getElementById("subtitle");
const headlineEl = document.getElementById("headline");
const cheapHost = document.getElementById("cheap-host");
const filtersEl = document.getElementById("filters");
const resultsEl = document.getElementById("results");
const advancedHost = document.getElementById("advanced-host");
const footerEl = document.getElementById("footer");
const openTradeBtn = document.getElementById("open-trade");
const detailsToggle = document.getElementById("details-toggle");
const closeBtn = document.getElementById("close");
const currencyBtn = document.getElementById("currency");
const fontSmallerBtn = document.getElementById("font-smaller");
const fontLargerBtn = document.getElementById("font-larger");
const researchBtn = document.getElementById("research-btn");
const modeToggle = document.getElementById("mode-toggle");
const toolsEl = document.getElementById("tools");
const toolStatusEl = document.getElementById("tool-status");
const valuableBtn = document.getElementById("valuable-btn");
const valuableCancelBtn = document.getElementById("valuable-cancel");
const valuablePanel = document.getElementById("valuable-panel");
const valuableBody = document.getElementById("valuable-body");
const groupsToggle = document.getElementById("groups-toggle");
const undercutBtn = document.getElementById("undercut-btn");

let currentTradeUrl = "";
let currentResult = null;
let currentFilters = null;
let currentSort = { view: "grouped", key: "price", dir: "asc" };
let currentSettings = { fontSize: "xlarge", showListingDetails: false };
let searchTimer = 0;
let searchSeq = 0;
let advancedOpen = false;
let expandedRows = new Set();
let filterSignature = "";
let groupsOpen = false;
let filtersDirty = false;
let showMaxBoxes = false;
let lastFilterItemKey = "";

openTradeBtn.addEventListener("click", () => {
  if (currentTradeUrl) window.poe2.openTrade(currentTradeUrl);
});
detailsToggle.addEventListener("click", async () => {
  currentSettings.showListingDetails = !currentSettings.showListingDetails;
  await window.poe2.setListingDetails(currentSettings.showListingDetails);
  detailsToggle.textContent = currentSettings.showListingDetails ? "隱藏賣家和上架時間" : "點箭頭看賣家和上架時間";
  renderListingsOnly();
});
closeBtn.addEventListener("click", () => window.poe2.closeOverlay());
currencyBtn.addEventListener("click", () => window.poe2.openCurrencyPanel());
fontSmallerBtn.addEventListener("click", () => changeFont(-1));
fontLargerBtn.addEventListener("click", () => changeFont(1));
researchBtn.addEventListener("click", () => {
  clearTimeout(searchTimer);
  researchNow();
});
groupsToggle.addEventListener("click", () => {
  groupsOpen = !groupsOpen;
  groupsToggle.textContent = groupsOpen ? "收合依通貨分組" : "依通貨分組";
  resultsEl.hidden = !groupsOpen;
  renderListingsOnly();
});
undercutBtn.addEventListener("click", async () => {
  undercutBtn.disabled = true;
  try {
    await window.poe2.addSellWatch();
    toolStatusEl.textContent = "已開啟被削價提醒，24 小時後自動結束。";
    undercutBtn.textContent = "已開啟被削價提醒";
  } catch (error) {
    toolStatusEl.textContent = error && error.message ? error.message : String(error);
  } finally {
    undercutBtn.disabled = false;
  }
});
modeToggle.querySelectorAll("button").forEach((button) => {
  button.addEventListener("click", async () => {
    const mode = button.getAttribute("data-mode") === "base" ? "base" : "normal";
    if ((currentFilters && currentFilters.searchMode) === mode) return;
    modeToggle.querySelectorAll("button").forEach((entry) => {
      entry.disabled = true;
    });
    try {
      const next = await window.poe2.setSearchMode(mode);
      if (next) renderResult(next, false);
    } finally {
      modeToggle.querySelectorAll("button").forEach((entry) => {
        entry.disabled = false;
      });
    }
  });
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.poe2.closeOverlay();
  if ((event.ctrlKey || event.metaKey) && (event.key === "=" || event.key === "+" || event.key === "-" || event.key === "_")) {
    event.preventDefault();
    changeFont(event.key === "-" || event.key === "_" ? -1 : 1);
  }
});
window.addEventListener("wheel", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  changeFont(event.deltaY < 0 ? 1 : -1);
}, { passive: false });
window.addEventListener("resize", () => {
  if (currentResult) renderHeadline(currentResult, false);
});

window.poe2.getUiSettings().then((settings) => applySettings(settings));
window.poe2.onUiSettings((settings) => applySettings(settings));

window.poe2.onOverlayState((payload) => {
  if (!payload) return;
  if (payload.status === "loading") {
    titleEl.textContent = "查價中";
    subtitleEl.textContent = "台服 · 只比對詞綴相同的掛單";
    footerEl.hidden = true;
    toolsEl.hidden = true;
    currentTradeUrl = "";
    renderModeToggle(currentFilters);
    headlineEl.innerHTML = `<p class="status-line muted">${escapeHtml(payload.message || "查詢中…")}</p>`;
    if (cheapHost) {
      cheapHost.hidden = true;
      cheapHost.innerHTML = "";
    }
    resultsEl.hidden = true;
    resultsEl.innerHTML = `<div class="skeleton">正在查台服市集，左邊條件欄會留在原位。</div>`;
    setResearchVisible(false);
    return;
  }
  if (payload.status === "error") {
    titleEl.textContent = "查價失敗";
    subtitleEl.textContent = "台服 · 只比對詞綴相同的掛單";
    footerEl.hidden = true;
    toolsEl.hidden = true;
    currentTradeUrl = "";
    headlineEl.innerHTML = `<p class="error">${escapeHtml(payload.message || "未知錯誤")}</p>`;
    if (cheapHost) {
      cheapHost.hidden = true;
      cheapHost.innerHTML = "";
    }
    resultsEl.hidden = true;
    resultsEl.innerHTML = `<div class="skeleton">這次沒有掛單可顯示。</div>`;
    setResearchVisible(false);
    return;
  }
  if (payload.status === "result") renderResult(payload.result, payload.searching);
});

function applySettings(settings) {
  currentSettings = { ...currentSettings, ...(settings || {}) };
  window.applyUiSettings(currentSettings);
  detailsToggle.textContent = currentSettings.showListingDetails ? "隱藏賣家和上架時間" : "點箭頭看賣家和上架時間";
  if (currentResult) renderListingsOnly();
}

function renderResult(result, searching) {
  const resultsScroll = resultsEl.scrollTop;
  const filtersScroll = filtersEl.scrollTop;
  currentResult = result;
  currentFilters = clone(result.filters);
  currentSort = result.sort || currentSort;
  const item = result.item || {};
  const itemKey = `${item.displayName || item.name || ""}|${item.baseType || ""}|${(result.filters?.mods || []).map((mod) => mod.key).join(",")}`;
  if (itemKey !== lastFilterItemKey) {
    showMaxBoxes = false;
    lastFilterItemKey = itemKey;
    filterSignature = "";
  }
  const name = item.displayName || item.name || "查價結果";
  const base = item.baseType && item.baseType !== name ? ` · ${item.baseType}` : "";
  titleEl.textContent = `${name}${base}`;
  const baseCraft = (result.filters && result.filters.searchMode) === "base";
  subtitleEl.textContent = `台服 · ${result.league || "市集"} · ${result.relaxed ? "已放寬條件" : baseCraft ? "只查同底材、同詞綴的魔法裝" : "只比對詞綴相同的掛單"}`;
  renderModeToggle(result.filters, item);
  renderHeadline(result, searching);
  renderCheapList(result);
  renderFiltersIfNeeded(item, currentFilters);
  renderListingsOnly();
  renderAdvanced(item, currentFilters, currentSort, result);
  currentTradeUrl = result.tradeUrl || "";
  footerEl.hidden = !currentTradeUrl;
  toolsEl.hidden = false;
  undercutBtn.disabled = false;
  undercutBtn.textContent = "被削價提醒我";
  groupsToggle.textContent = groupsOpen ? "收合依通貨分組" : "依通貨分組";
  resultsEl.hidden = !groupsOpen;
  setResearchVisible(false);
  void restoreValuable();
  resultsEl.scrollTop = resultsScroll;
  filtersEl.scrollTop = filtersScroll;
}

function renderHeadline(result, searching) {
  const sell = result.sell || {};
  const item = result.item || {};
  const parts = [];
  parts.push(`<p class="status-line muted" id="search-status">${searching ? "正在依目前條件重查…" : ""}</p>`);
  const count = sell.comparableCount || result.total || 0;
  const countLabel = (result.filters && result.filters.searchMode) === "base" ? `同底材魔法裝 ${count} 筆` : `詞綴相同 ${count} 筆`;
  if (sell.junk) {
    parts.push(`<div class="sell-card"><div class="sell-right"><div class="label">建議掛</div><div class="big empty">不太值錢，賣商店就好</div>`);
    parts.push(`<p class="sell-meta">${escapeHtml(sell.junkReason || "")}</p></div>`);
    parts.push(`<div class="sell-left"><div class="label">最低賣（${countLabel}）</div></div>`);
    if (sell.offerRelax) parts.push(`<div class="sell-extra"><button type="button" class="relax-btn" id="relax">放寬條件</button></div>`);
    parts.push(`</div>`);
  } else if (sell.source === "none" || sell.noIdentical) {
    const gemOrCurrency = item.rarity === "gem" || item.rarity === "currency" || String(item.itemClass || "").includes("寶石");
    const emptyText = (result.filters && result.filters.searchMode) === "base"
      ? "沒有同底材掛單"
      : gemOrCurrency
        ? "沒有一模一樣的掛單"
        : "沒有詞綴相同的掛單，可能很稀有";
    parts.push(`<div class="sell-card"><div class="sell-right"><div class="label">建議掛</div><div class="big empty">${emptyText}</div>`);
    parts.push(`<p class="sell-meta">沒有自動放寬條件。</p></div>`);
    parts.push(`<div class="sell-left"><div class="label">最低賣（${countLabel}）</div></div>`);
    if (sell.offerRelax) parts.push(`<div class="sell-extra"><button type="button" class="relax-btn" id="relax">放寬條件</button></div>`);
    parts.push(`</div>`);
  } else {
    const compact = window.innerHeight <= 820;
    parts.push(`<div class="sell-card${compact ? " compact" : ""}">`);
    if (compact) {
      parts.push(`<div class="sell-hero-row">`);
      parts.push(`<div class="sell-right"><span class="label">建議掛</span><div class="suggest-row">`);
      parts.push(`<strong title="${escapeHtml(sell.rule || "")}">${escapeHtml(sell.suggestedText || "—")}</strong>`);
      if (sell.copyText) parts.push(`<button type="button" class="copy-btn" id="copy-suggest">複製</button>`);
      parts.push(`</div></div>`);
      parts.push(`<span class="hero-sep" aria-hidden="true">|</span>`);
      parts.push(`<div class="sell-left"><span class="label">最低賣</span><div class="low-row">`);
      if (sell.ignoredOutliers) {
        parts.push(`<div class="big">${escapeHtml(sell.lowestText || "—")}<span class="skip-note">${escapeHtml("（疑似誤標，已略過）")}</span></div>`);
      } else {
        parts.push(`<div class="big">${escapeHtml(sell.lowestText || "—")}</div>`);
      }
      if (sell.secondLowestText) {
        const secondAmount = String(sell.secondLowestText).trim().split(/\s+/)[0] || sell.secondLowestText;
        parts.push(`<div class="other-lows">· 第二低 ${escapeHtml(secondAmount)}</div>`);
      }
      parts.push(`</div></div></div>`);
    } else {
      parts.push(`<div class="sell-right"><div class="label">建議掛</div><div class="suggest-row">`);
      parts.push(`<strong title="${escapeHtml(sell.rule || "")}">${escapeHtml(sell.suggestedText || "—")}</strong>`);
      if (sell.copyText) parts.push(`<button type="button" class="copy-btn" id="copy-suggest">複製</button>`);
      parts.push(`</div>`);
      if (sell.suggestedEquivalentText) {
        parts.push(`<div class="equiv">${escapeHtml(sell.suggestedEquivalentText)}</div>`);
      }
      parts.push(`</div><div class="sell-left"><div class="label">最低賣（${countLabel}）</div><div class="low-row">`);
      if (sell.ignoredOutliers) {
        parts.push(`<div class="big">${escapeHtml(`最低 ${sell.lowestText || "—"}`)}<span class="skip-note">${escapeHtml("（疑似誤標，已略過）")}</span></div>`);
      } else {
        parts.push(`<div class="big">${escapeHtml(sell.lowestText || "—")}</div>`);
      }
      if (!sell.ignoredOutliers && sell.lowestEquivalentText) {
        parts.push(`<div class="equiv">${escapeHtml(sell.lowestEquivalentText)}</div>`);
      }
      if (sell.secondLowestText) {
        parts.push(`<div class="other-lows">第二低 ${escapeHtml(sell.secondLowestText)}</div>`);
      }
      parts.push(`</div></div>`);
    }
    const extras = [];
    if (sell.relaxedOnly) extras.push("只找到放寬後的掛單。");
    if (sell.fewListings) extras.push("一模一樣詞綴的掛單很少。");
    if (result.relaxed && result.relaxChanges && result.relaxChanges.length) {
      extras.push(`已放寬：${result.relaxChanges.map(escapeHtml).join("；")}`);
    }
    if (extras.length || sell.offerRelax) {
      parts.push(`<div class="sell-extra">`);
      if (extras.length) parts.push(`<p class="sell-meta">${extras.join(" ")}</p>`);
      if (sell.offerRelax) parts.push(`<button type="button" class="relax-btn" id="relax">放寬條件</button>`);
      parts.push(`</div>`);
    }
    parts.push(`</div>`);
  }
  headlineEl.innerHTML = parts.join("");
  const copyBtn = document.getElementById("copy-suggest");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      await window.poe2.copyText(sell.copyText);
      copyBtn.textContent = "已複製";
    });
  }
  const relaxBtn = document.getElementById("relax");
  if (relaxBtn) {
    relaxBtn.addEventListener("click", async () => {
      relaxBtn.disabled = true;
      const next = await window.poe2.relaxSearch();
      if (next) renderResult(next, false);
    });
  }
}

function renderFiltersIfNeeded(item, filters) {
  const signature = JSON.stringify({
    searchMode: filters.searchMode,
    corrupted: filters.corrupted,
    sockets: filters.runeSockets,
    itemLevel: filters.itemLevel,
    showMaxBoxes,
    mods: (filters.mods || []).map((mod) => [mod.key, mod.enabled, mod.min, mod.max]),
  });
  if (signature === filterSignature && filtersEl.querySelector("[data-mod-enabled-input], #corrupted")) return;
  const active = document.activeElement;
  const activeKey = active && active.getAttribute ? active.getAttribute("data-mod-enabled-input") || active.id : "";
  filtersEl.innerHTML = renderMainFilters(item, filters);
  filterSignature = signature;
  bindFilterEvents(filtersEl);
  const maxToggle = document.getElementById("show-max-toggle");
  if (maxToggle) {
    maxToggle.addEventListener("click", () => {
      currentFilters = readFiltersFromDom();
      showMaxBoxes = !showMaxBoxes;
      filterSignature = "";
      if (currentResult) renderFiltersIfNeeded(currentResult.item, currentFilters);
    });
  }
  if (activeKey) {
    const restore = filtersEl.querySelector(`[data-mod-enabled-input="${activeKey}"]`) || document.getElementById(activeKey);
    if (restore) restore.focus();
  }
}

function rangeRuleLabel(mod) {
  if (!mod || !mod.rangeAverage) return "";
  if (mod.min != null && mod.min !== "") return `平均 ≥ ${mod.min}（交易站規則）`;
  if (mod.max != null && mod.max !== "") return `平均 ≤ ${mod.max}（交易站規則）`;
  return "";
}

function modUsesMaxBound(mod) {
  return Boolean(mod) && (mod.min == null || mod.min === "") && mod.max != null && mod.max !== "";
}

function renderMainFilters(item, filters) {
  if (!filters) return "";
  filtersEl.classList.toggle("show-max", showMaxBoxes);
  const parts = ['<h2>詞綴（勾選 = 必須有）</h2>'];
  if (filters.mods && filters.mods.length) {
    filters.mods.forEach((mod, index) => {
      const prefix = mod.kind && mod.kind !== "explicit" ? `${mod.kindLabel}：` : "";
      const rangeLabel = rangeRuleLabel(mod);
      const fullText = `${prefix}${mod.text}${mod.unmatched ? "（尚未對上）" : ""}${rangeLabel ? ` ${rangeLabel}` : ""}`;
      const visibleText = `${mod.text}${mod.unmatched ? "（尚未對上）" : ""}`;
      const minTitle = rangeLabel || "下限";
      const maxOnly = !showMaxBoxes && modUsesMaxBound(mod);
      const boundInputs = showMaxBoxes
        ? `<input type="number" data-mod-min="${index}" value="${mod.min ?? ""}" placeholder="${rangeLabel ? "平均" : "下限"}" title="${escapeHtml(minTitle)}" ${mod.unmatched ? "disabled" : ""}/>
          <input type="number" data-mod-max="${index}" value="${mod.max ?? ""}" placeholder="上限" title="上限" ${mod.unmatched ? "disabled" : ""}/>`
        : maxOnly
          ? `<input type="number" data-mod-max="${index}" value="${mod.max ?? ""}" placeholder="上限" title="上限" ${mod.unmatched ? "disabled" : ""}/>`
          : `<input type="number" data-mod-min="${index}" value="${mod.min ?? ""}" placeholder="${rangeLabel ? "平均" : "下限"}" title="${escapeHtml(minTitle)}" ${mod.unmatched ? "disabled" : ""}/>`;
      parts.push(
        `<div class="mod-row ${mod.unmatched ? "unmatched" : ""}" data-mod-index="${index}" data-mod-enabled="${mod.enabled ? "1" : "0"}">
          <input type="checkbox" data-mod-enabled-input="${index}" ${mod.enabled ? "checked" : ""} ${mod.unmatched ? "disabled" : ""}/>
          <span class="mod-text" title="${escapeHtml(fullText)}">${escapeHtml(visibleText)}</span>
          ${boundInputs}
        </div>`,
      );
    });
    parts.push(`<button type="button" class="max-toggle" id="show-max-toggle">${showMaxBoxes ? "隱藏上限" : "顯示上限"}</button>`);
  } else {
    parts.push('<p class="muted">這件物品沒有可比對的詞綴。</p>');
  }
  parts.push('<div class="quick-filters">');
  parts.push(`<label>汙染
    <select id="corrupted">
      <option value="any" ${filters.corrupted === "any" ? "selected" : ""}>不限</option>
      <option value="true" ${filters.corrupted === "true" ? "selected" : ""}>是</option>
      <option value="false" ${filters.corrupted === "false" ? "selected" : ""}>否</option>
    </select>
  </label>`);
  const sockets = filters.runeSockets || { enabled: false };
  const showSockets = item.rarity !== "gem" && item.rarity !== "currency" && !/換界石|引路石/.test(`${item.itemClass || ""} ${item.baseType || ""}`);
  if (showSockets) {
    parts.push(`<label><input id="runeSockets-enabled" type="checkbox" ${sockets.enabled ? "checked" : ""}/> 插槽
      <input id="runeSockets-count" type="number" min="0" value="${sockets.min ?? item.runeSockets ?? 0}"/>
    </label>`);
  }
  if (filters.searchMode === "base") {
    const ilvl = filters.itemLevel || { enabled: false };
    parts.push(`<label class="ilvl-filter"><input id="itemLevel-enabled" type="checkbox" ${ilvl.enabled ? "checked" : ""}/> 物品等級
      <input id="itemLevel-min" type="number" value="${ilvl.min ?? ""}" placeholder="下限" title="物品等級下限"/>
      <input id="itemLevel-max" type="number" value="${ilvl.max ?? ""}" placeholder="上限" title="物品等級上限"/>
    </label>`);
  }
  parts.push("</div>");
  return parts.join("");
}

function renderModeToggle(filters, item) {
  if (!modeToggle) return;
  const equipment = item ? item.rarity !== "gem" && item.rarity !== "currency" && !/換界石|引路石/.test(`${item.itemClass || ""} ${item.baseType || ""}`) : Boolean(filters);
  modeToggle.hidden = !equipment;
  const mode = filters && filters.searchMode === "base" ? "base" : "normal";
  modeToggle.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-mode") === mode);
  });
}

function renderCheapList(result) {
  if (!cheapHost) return;
  const list = result && result.cheapList;
  const rows = list && Array.isArray(list.rows) ? list.rows : [];
  if (!rows.length) {
    cheapHost.hidden = true;
    cheapHost.innerHTML = "";
    return;
  }
  cheapHost.hidden = false;
  const parts = [`<div class="cheap-head"><h2>前 10 便宜</h2><p class="cheap-rate">${escapeHtml(list.rateText || "")}</p></div>`];
  parts.push('<ol class="cheap-list">');
  rows.forEach((row) => {
    const skip = row.skippedOutlier ? `<span class="cheap-skip">疑似誤標</span>` : "";
    const equiv = row.equivalentText ? `<span class="cheap-equiv">${escapeHtml(row.equivalentText)}</span>` : "";
    const ilvl = row.itemLevel ? `<span class="cheap-ilvl">物品等級 ${escapeHtml(String(row.itemLevel))}</span>` : "";
    parts.push(`<li class="cheap-row${row.skippedOutlier ? " skipped" : ""}">
      <span class="cheap-rank">${escapeHtml(String(row.rank))}</span>
      <span class="cheap-price">${escapeHtml(row.priceText || "")}</span>${skip}<span class="cheap-meta">${equiv}${ilvl}</span>
    </li>`);
  });
  parts.push("</ol>");
  cheapHost.innerHTML = parts.join("");
}

function renderListingsOnly() {
  if (!currentResult) return;
  const scroll = resultsEl.scrollTop;
  resultsEl.innerHTML = renderListings(currentResult, currentSort);
  bindListingEvents();
  bindSortEvents();
  bindGroupToggle();
  resultsEl.scrollTop = scroll;
}

function renderListings(result, sort) {
  const details = currentSettings.showListingDetails;
  const hasListings = Boolean((result.listings && result.listings.length) || (result.groups && result.groups.length));
  if (!hasListings) {
    return `<div class="skeleton">目前沒有符合的標價掛單。總筆數 ${result.total || 0}。</div>`;
  }
  if (!groupsOpen) return "";
  if (sort.view === "unified") {
    return `<section class="section"><h2>換算後總價</h2>${listingRows(result.listings || [], details)}</section>`;
  }
  if (!result.groups || !result.groups.length) {
    return `<div class="skeleton">目前沒有符合的標價掛單。總筆數 ${result.total || 0}。</div>`;
  }
  return result.groups
    .map((group) => {
      const summary = [`最低 ${formatAmount(group.min)}`];
      if (group.secondMin != null) summary.push(`第二低 ${formatAmount(group.secondMin)}`);
      summary.push(`${group.count} 位賣家`);
      const chips = (group.samples || [])
        .slice(0, 5)
        .map((amount) => `<span class="price-chip">${formatAmount(amount)} ${escapeHtml(group.currencyName)}</span>`)
        .join("");
      return `<section class="group" data-currency="${escapeHtml(group.currency)}">
        <p class="group-summary">${escapeHtml(group.currencyName)} <span class="rest">${summary.join(" · ")}</span></p>
        ${chips ? `<p class="price-chips">${chips}</p>` : ""}
        ${listingRows(group.listings || [], details)}
      </section>`;
    })
    .join("");
}

function listingRows(listings, showDetails) {
  if (!listings.length) return `<p class="muted">沒有可顯示的掛單</p>`;
  return listings
    .map((listing, index) => {
      const key = `${listing.currency}-${listing.account}-${index}`;
      const open = showDetails || expandedRows.has(key);
      const converted =
        listing.convertedAmount != null
          ? ` <span class="muted">≈ ${formatAmount(listing.convertedAmount)} ${escapeHtml(listing.convertedCurrencyName || "崇高石")}</span>`
          : "";
      return `<div class="listing" data-row="${escapeHtml(key)}">
        <div>
          <div class="price">${formatAmount(listing.amount)} ${escapeHtml(listing.currencyName)}${converted}</div>
          <div class="item-line">${escapeHtml(listing.itemName || "")}${listing.itemLevel ? ` · 物品等級 ${listing.itemLevel}` : ""}</div>
          <div class="detail" ${open ? "" : "hidden"}>賣家 ${escapeHtml(listing.account || "—")} · 上架 ${escapeHtml(formatAge(listing.indexed) || "—")}</div>
        </div>
        <button type="button" class="expand" data-expand="${escapeHtml(key)}" aria-label="展開詳情">${open ? "▾" : "▸"}</button>
      </div>`;
    })
    .join("");
}

function renderAdvanced(item, filters, sort, result) {
  if (!filters) {
    advancedHost.innerHTML = "";
    return;
  }
  const parts = [`<details class="advanced" id="advanced" ${advancedOpen ? "open" : ""}><summary>進階（品質、物品等級、上架時間…）</summary>`];
  parts.push(
    `<p class="muted">稀有度 ${escapeHtml(item.rarityText || "")}${item.itemLevel ? ` · 物品等級 ${item.itemLevel}` : ""}${item.corrupted ? " · 已汙染" : ""}</p>`,
  );
  if (item.rarity !== "currency" && result.exchange && result.exchange.length) {
    parts.push('<p class="muted">通貨交易所</p><ul class="notes">');
    for (const quote of result.exchange.slice(0, 5)) {
      parts.push(
        `<li>1 ${escapeHtml(quote.wantName)} ≈ ${formatAmount(quote.ratio)} ${escapeHtml(quote.haveName)}${quote.stock != null ? ` · 存量 ${quote.stock}` : ""}</li>`,
      );
    }
    parts.push("</ul>");
  }
  parts.push('<section class="section"><h2>搜尋條件</h2><div class="grid">');
  parts.push(selectField("status", "掛單狀態", filters.status, [
    ["securable", "即刻購買"],
    ["available", "即刻購買以及面對面"],
    ["online", "面對面交易（在線）"],
    ["any", "任何"],
  ]));
  parts.push(selectField("indexed", "上架時間", filters.indexed || "", [
    ["", "任何時間"],
    ["1day", "1 天內"],
    ["3days", "3 天內"],
    ["1week", "1 週內"],
    ["1month", "1 個月內"],
  ]));
  parts.push(`<label class="check"><input id="collapse" type="checkbox" ${filters.collapse ? "checked" : ""}/> 每位賣家只看一筆</label>`);
  parts.push(selectField("baseMode", "比對方式", filters.baseMode, [
    ["base", "同基底"],
    ["class", "同物品種類"],
  ]));
  parts.push(`<label class="check"><input id="rarityEnabled" type="checkbox" ${filters.rarityEnabled ? "checked" : ""}/> 限定稀有度</label>`);
  if (filters.searchMode !== "base") parts.push(rangeField("itemLevel", "物品等級", filters.itemLevel));
  if (item.rarity === "gem" || String(item.itemClass || "").includes("寶石")) {
    parts.push(rangeField("gemLevel", "寶石等級", filters.gemLevel));
    parts.push(rangeField("gemQuality", "寶石品質", filters.gemQuality));
  } else {
    parts.push(rangeField("quality", "品質", filters.quality));
  }
  if (item.waystoneTier || /換界石/.test(`${item.itemClass} ${item.baseType}`)) {
    parts.push(rangeField("waystoneTier", "換界石階級", filters.waystoneTier));
    parts.push(rangeField("mapItemRarity", "物品稀有度", filters.mapItemRarity));
    parts.push(rangeField("mapPackSize", "怪群大小", filters.mapPackSize));
    parts.push(rangeField("mapMonsterRarity", "怪物稀有度", filters.mapMonsterRarity));
    parts.push(rangeField("mapDropChance", "換界石掉落", filters.mapDropChance));
    parts.push(rangeField("mapMagicMonsters", "怪物效能", filters.mapMagicMonsters));
  }
  parts.push(`<label class="check"><input id="pseudoMode" type="checkbox" ${filters.pseudoMode ? "checked" : ""}/> 改用綜合屬性（總生命、總抗性）</label>`);
  parts.push("</div></section>");

  if (filters.pseudos && filters.pseudos.length) {
    parts.push('<section class="section"><h2>綜合屬性</h2>');
    filters.pseudos.forEach((row, index) => {
      parts.push(
        `<div class="mod-row" data-pseudo-index="${index}">
          <input type="checkbox" data-pseudo-enabled="${index}" ${row.enabled ? "checked" : ""}/>
          <span class="kind">綜合</span>
          <span>${escapeHtml(row.label)} ${formatAmount(row.value)}</span>
          <input type="number" data-pseudo-min="${index}" value="${row.min ?? ""}" placeholder="下限"/>
          <input type="number" data-pseudo-max="${index}" value="${row.max ?? ""}" placeholder="上限"/>
        </div>`,
      );
    });
    parts.push("</section>");
  }

  parts.push(`<section class="section"><h2>掛單排列</h2>
    <label class="check"><input id="unifiedSort" type="checkbox" ${sort.view === "unified" ? "checked" : ""}/> 改用換算後總價一起排（預設依通貨分組）</label>
  </section>`);
  if (result.querySummary && result.querySummary.length) {
    parts.push('<ul class="summary">' + result.querySummary.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }
  if (result.notes && result.notes.length) {
    parts.push('<ul class="notes">' + result.notes.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }
  parts.push("</details>");
  advancedHost.innerHTML = parts.join("");
  bindFilterEvents(advancedHost);
  bindAdvancedEvents();
  bindSortEvents();
}

function bindListingEvents() {
  resultsEl.querySelectorAll("[data-expand]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.getAttribute("data-expand");
      if (expandedRows.has(key)) expandedRows.delete(key);
      else expandedRows.add(key);
      renderListingsOnly();
    });
  });
}

function bindFilterEvents(root) {
  root.querySelectorAll("input, select").forEach((el) => {
    el.addEventListener("change", onFilterChanged);
    if (el.matches('input[type="number"]')) el.addEventListener("input", onFilterChanged);
  });
}

function bindAdvancedEvents() {
  const advanced = document.getElementById("advanced");
  if (!advanced) return;
  advanced.addEventListener("toggle", () => {
    advancedOpen = advanced.open;
  });
}

function bindGroupToggle() {
  if (groupsToggle) groupsToggle.textContent = groupsOpen ? "收合依通貨分組" : "依通貨分組";
}

function bindSortEvents() {
  const unified = document.getElementById("unifiedSort");
  if (unified && !unified.dataset.bound) {
    unified.dataset.bound = "1";
    unified.addEventListener("change", () => {
      applySort({
        view: unified.checked ? "unified" : "grouped",
        key: unified.checked ? "value" : "price",
        dir: "asc",
      });
    });
  }
}

function onFilterChanged() {
  currentFilters = readFiltersFromDom();
  filterSignature = "";
  setResearchVisible(true);
  scheduleResearch();
}

function setResearchVisible(visible) {
  filtersDirty = Boolean(visible);
  if (researchBtn) researchBtn.hidden = !filtersDirty;
  const host = researchBtn && researchBtn.parentElement;
  if (host) host.hidden = !filtersDirty;
}

async function researchNow() {
  const seq = ++searchSeq;
  const status = document.getElementById("search-status");
  if (status) status.textContent = "正在依目前條件重查…";
  try {
    const result = await window.poe2.research(currentFilters);
    if (seq !== searchSeq || !result) return;
    renderResult(result, false);
  } catch (error) {
    const line = document.getElementById("search-status");
    if (line) line.textContent = error && error.message ? error.message : "重查失敗";
  }
}

function readFiltersFromDom() {
  const filters = clone(currentFilters);
  filters.status = valueOf("status") || filters.status;
  filters.indexed = valueOf("indexed") || "";
  filters.collapse = checked("collapse");
  filters.baseMode = valueOf("baseMode") || "base";
  filters.rarityEnabled = checked("rarityEnabled");
  filters.corrupted = valueOf("corrupted") || filters.corrupted || "any";
  filters.pseudoMode = checked("pseudoMode");
  const socketEnabled = document.getElementById("runeSockets-enabled");
  const socketCount = document.getElementById("runeSockets-count");
  if (socketEnabled || socketCount) {
    const count = socketCount ? numberOrUndef(socketCount.value) : filters.runeSockets?.min;
    filters.runeSockets = {
      enabled: socketEnabled ? socketEnabled.checked : Boolean(filters.runeSockets?.enabled),
      min: count,
      max: count,
    };
  }
  for (const key of ["itemLevel", "quality", "gemLevel", "gemQuality", "waystoneTier", "mapItemRarity", "mapPackSize", "mapMonsterRarity", "mapDropChance", "mapMagicMonsters"]) {
    if (filters[key]) filters[key] = readRange(key, filters[key]);
  }
  (filters.mods || []).forEach((mod, index) => {
    const enabled = document.querySelector(`[data-mod-enabled-input="${index}"]`);
    const min = document.querySelector(`[data-mod-min="${index}"]`);
    const max = document.querySelector(`[data-mod-max="${index}"]`);
    if (enabled) mod.enabled = enabled.checked;
    if (min) mod.min = numberOrUndef(min.value);
    if (max) mod.max = numberOrUndef(max.value);
  });
  (filters.pseudos || []).forEach((row, index) => {
    const enabled = document.querySelector(`[data-pseudo-enabled="${index}"]`);
    const min = document.querySelector(`[data-pseudo-min="${index}"]`);
    const max = document.querySelector(`[data-pseudo-max="${index}"]`);
    if (enabled) row.enabled = enabled.checked;
    if (min) row.min = numberOrUndef(min.value);
    if (max) row.max = numberOrUndef(max.value);
  });
  if (filters.pseudoMode) {
    (filters.pseudos || []).forEach((row) => {
      if (!row.enabled && row.value) row.enabled = true;
    });
  }
  return filters;
}

function readRange(key, current) {
  const enabled = document.getElementById(`${key}-enabled`);
  const min = document.getElementById(`${key}-min`);
  const max = document.getElementById(`${key}-max`);
  return {
    enabled: enabled ? enabled.checked : current.enabled,
    min: min ? numberOrUndef(min.value) : current.min,
    max: max ? numberOrUndef(max.value) : current.max,
  };
}

function scheduleResearch() {
  clearTimeout(searchTimer);
  const status = document.getElementById("search-status");
  if (status) status.textContent = "條件已改，稍候重查…";
  resultsEl.innerHTML = `<div class="skeleton">正在依目前條件重查，左邊條件欄會留在原位。</div>`;
  searchTimer = setTimeout(() => {
    researchNow();
  }, 500);
}

async function applySort(next) {
  currentSort = next;
  const result = await window.poe2.setSort(next);
  if (result) renderResult(result, false);
}

async function changeFont(delta) {
  const next = window.stepFontSize(currentSettings.fontSize, delta);
  const saved = await window.poe2.setFontSize(next);
  applySettings(saved);
}

function selectField(id, label, value, options) {
  return `<label class="field">${escapeHtml(label)}<select id="${id}">${options
    .map(([key, text]) => `<option value="${key}" ${String(value) === String(key) ? "selected" : ""}>${text}</option>`)
    .join("")}</select></label>`;
}

function rangeField(key, label, range) {
  const data = range || { enabled: false };
  return `<label class="field">${escapeHtml(label)}
    <span class="check"><input id="${key}-enabled" type="checkbox" ${data.enabled ? "checked" : ""}/> 使用</span>
    <input id="${key}-min" type="number" value="${data.min ?? ""}" placeholder="下限"/>
    <input id="${key}-max" type="number" value="${data.max ?? ""}" placeholder="上限"/>
  </label>`;
}

function valueOf(id) {
  const el = document.getElementById(id);
  return el ? el.value : "";
}
function checked(id) {
  const el = document.getElementById(id);
  return Boolean(el && el.checked);
}
function numberOrUndef(value) {
  if (value === "" || value == null) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
function formatAge(indexed) {
  if (!indexed) return "";
  const stamp = Date.parse(indexed);
  if (!Number.isFinite(stamp)) return indexed;
  return new Date(stamp).toLocaleString("zh-TW");
}
function formatAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value == null ? "—" : String(value);
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function clone(value) {
  return JSON.parse(JSON.stringify(value || {}));
}

valuableBtn.addEventListener("click", async () => {
  valuableBtn.disabled = true;
  valuableCancelBtn.hidden = false;
  toolStatusEl.textContent = "開始逐條查，會遵守交易站流量限制。";
  try {
    const report = await window.poe2.runValuable();
    renderValuable(report);
  } catch (error) {
    toolStatusEl.textContent = error && error.message ? error.message : String(error);
  } finally {
    valuableBtn.disabled = false;
    valuableCancelBtn.hidden = true;
  }
});
valuableCancelBtn.addEventListener("click", () => window.poe2.cancelValuable());
window.poe2.onValuableProgress((progress) => {
  if (!progress) return;
  toolStatusEl.textContent = progress.report ? "" : progress.message || "";
  valuableCancelBtn.hidden = !progress.running;
  if (progress.report) renderValuable(progress.report);
});

async function restoreValuable() {
  valuablePanel.hidden = true;
  valuablePanel.open = false;
  valuableBody.innerHTML = "";
}

function renderValuable(report, openPanel) {
  if (!report) return;
  valuablePanel.hidden = false;
  valuablePanel.open = openPanel !== false;
  const rows = (report.rows || []).map((row) =>
    `<div class="valuable-row ${row.valuable ? "win" : ""}">${row.valuable ? "最值錢 · " : ""}${escapeHtml(row.text)}：${escapeHtml(row.explanation)}</div>`,
  );
  valuableBody.innerHTML = `<p>${escapeHtml(report.summary || "")}</p>${rows.join("")}`;
}

window.measureFilterAnchor = function measureFilterAnchor() {
  const box = document.querySelector("[data-mod-enabled-input]");
  if (!box) return null;
  const rect = box.getBoundingClientRect();
  return { x: rect.x, y: rect.y, top: rect.top, left: rect.left, width: rect.width, height: rect.height };
};

window.measureOverlayLayout = function measureOverlayLayout() {
  const left = document.getElementById("left");
  const right = document.querySelector(".right");
  const body = document.querySelector(".body");
  if (!left || !right || !body) return null;
  const leftBox = left.getBoundingClientRect();
  const rightBox = right.getBoundingClientRect();
  const style = getComputedStyle(body);
  const rangeInputs = [...document.querySelectorAll(".filters .mod-row input[type='number']")];
  const maxBoxOk = rangeInputs.length > 0 && rangeInputs.every((input) => {
    const box = input.getBoundingClientRect();
    const clipped = input.scrollWidth > input.clientWidth + 1;
    return box.width >= 64 && box.right <= leftBox.right - 2 && box.left >= leftBox.left && leftBox.right - box.right <= 28 && !clipped;
  });
  const modRows = [...document.querySelectorAll(".filters .mod-row")];
  const modOneLineOk = modRows.length > 0 && modRows.every((row) => {
    const text = row.querySelector(".mod-text");
    return text && text.scrollHeight <= text.clientHeight + 2 && row.getBoundingClientRect().height <= 48;
  });
  const filtersBox = filtersEl.getBoundingClientRect();
  const quick = filtersEl.querySelector(".quick-filters");
  const quickBox = quick ? quick.getBoundingClientRect() : null;
  const modsVisibleOk = modRows.length > 0 && modRows.every((row) => {
    const box = row.getBoundingClientRect();
    return box.top >= filtersBox.top - 1 && box.bottom <= filtersBox.bottom + 1;
  }) && Boolean(quickBox && quickBox.bottom <= filtersBox.bottom + 2);
  const filtersNeedScroll = filtersEl.scrollHeight > filtersEl.clientHeight + 2;
  const filtersOverflowPx = Math.max(0, filtersEl.scrollHeight - filtersEl.clientHeight);
  const leftShare = leftBox.width / Math.max(1, leftBox.width + rightBox.width);
  const defaultBoundOk = !showMaxBoxes && modRows.length > 0 && modRows.every((row) => row.querySelectorAll("input[type='number']").length === 1);
  const modTextClipped = modRows.some((row) => {
    const text = row.querySelector(".mod-text");
    return Boolean(text && text.scrollWidth > text.clientWidth + 1);
  });
  const cheapHostEl = document.getElementById("cheap-host");
  const cheapHead = cheapHostEl && cheapHostEl.querySelector(".cheap-head");
  const cheapRow = cheapHostEl && cheapHostEl.querySelector(".cheap-row");
  const hostBox = cheapHostEl && !cheapHostEl.hidden ? cheapHostEl.getBoundingClientRect() : null;
  const headH = cheapHead ? cheapHead.getBoundingClientRect().height + 4 : 0;
  const rowH = cheapRow ? Math.max(1, cheapRow.getBoundingClientRect().height) : 0;
  const cheapFitRows = hostBox && rowH ? Math.floor((hostBox.height - headH) / rowH) : 0;
  const compactHeroEl = document.querySelector(".sell-card.compact");
  const compactHeroRow = compactHeroEl && compactHeroEl.querySelector(".sell-hero-row");
  const compactHeroOneRow = !compactHeroEl || (
    compactHeroEl.getBoundingClientRect().height <= 64 &&
    compactHeroEl.scrollWidth <= compactHeroEl.clientWidth + 2 &&
    (!compactHeroRow || compactHeroRow.scrollWidth <= compactHeroRow.clientWidth + 2)
  );
  const compactHeroMetrics = compactHeroEl
    ? {
        height: compactHeroEl.getBoundingClientRect().height,
        scrollWidth: compactHeroEl.scrollWidth,
        clientWidth: compactHeroEl.clientWidth,
        rowScrollWidth: compactHeroRow ? compactHeroRow.scrollWidth : 0,
        rowClientWidth: compactHeroRow ? compactHeroRow.clientWidth : 0,
      }
    : null;
  const cheapVisibleRows = cheapHostEl
    ? [...cheapHostEl.querySelectorAll(".cheap-row")].filter((row) => {
        const box = row.getBoundingClientRect();
        return hostBox && box.top >= hostBox.top - 1 && box.bottom <= hostBox.bottom + 1;
      }).length
    : 0;
  return {
    columns: style.gridTemplateColumns,
    left: { x: leftBox.x, y: leftBox.y, width: leftBox.width, height: leftBox.height, right: leftBox.right },
    right: { x: rightBox.x, y: rightBox.y, width: rightBox.width, height: rightBox.height },
    twoColumn: leftBox.right <= rightBox.x + 2 && leftBox.width >= 360 && rightBox.width >= 280 && Math.abs(leftBox.top - rightBox.top) <= 4,
    fontPx: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--font")) || 0,
    titleButtons: Boolean(document.getElementById("font-smaller") && document.getElementById("font-larger")),
    maxBoxOk,
    rangeBoxOk: maxBoxOk,
    modCount: modRows.length,
    modOneLineOk,
    modsVisibleOk,
    filtersNeedScroll,
    filtersOverflowPx,
    leftShare,
    showMaxBoxes,
    defaultBoundOk,
    modTextClipped,
    compactHero: Boolean(compactHeroEl),
    compactHeroOneRow,
    compactHeroMetrics,
    cheapFitRows,
    cheapVisibleRows,
    cheapRowHeight: rowH,
  };
};
