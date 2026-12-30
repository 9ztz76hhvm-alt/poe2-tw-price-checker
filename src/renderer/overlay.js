const titleEl = document.getElementById("title");
const subtitleEl = document.getElementById("subtitle");
const contentEl = document.getElementById("content");
const footerEl = document.getElementById("footer");
const openTradeBtn = document.getElementById("open-trade");
const closeBtn = document.getElementById("close");
const currencyBtn = document.getElementById("currency");

let currentTradeUrl = "";
let currentResult = null;
let currentFilters = null;
let currentSort = { view: "grouped", key: "price", dir: "asc" };
let searchTimer = 0;
let searchSeq = 0;
let advancedOpen = false;

openTradeBtn.addEventListener("click", () => {
  if (currentTradeUrl) window.poe2.openTrade(currentTradeUrl);
});
closeBtn.addEventListener("click", () => window.poe2.closeOverlay());
currencyBtn.addEventListener("click", () => window.poe2.openCurrencyPanel());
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
  if (payload.status === "result") renderResult(payload.result, payload.searching);
});

function renderResult(result, searching) {
  currentResult = result;
  currentFilters = clone(result.filters);
  currentSort = result.sort || currentSort;
  const item = result.item || {};
  titleEl.textContent = item.displayName || item.name || "查價結果";
  subtitleEl.textContent = `${result.league || ""} · ${item.baseType || item.itemClass || ""}`;

  const parts = [];
  if (searching) {
    parts.push(`<p class="status-line muted" id="search-status">正在依目前條件重查…</p>`);
  }

  const currencyItem = item.rarity === "currency";
  if (currencyItem && result.exchange && result.exchange.length) {
    const best = result.exchange[0];
    parts.push(
      `<div class="price-hero"><div>交易所最低<br><strong>${formatAmount(best.ratio)} ${escapeHtml(best.haveName)}</strong></div><div>物品掛單<br><strong>${result.total}</strong></div></div>`,
    );
  } else if (result.groups && result.groups.length) {
    const first = result.groups[0];
    parts.push(
      `<div class="price-hero"><div>本組最低<br><strong>${formatAmount(first.min)} ${escapeHtml(first.currencyName)}</strong></div><div>本組中位<br><strong>${formatAmount(first.median)} ${escapeHtml(first.currencyName)}</strong></div><div>掛單<br><strong>${result.total}</strong></div></div>`,
    );
  } else if (result.exchange && result.exchange.length) {
    const best = result.exchange[0];
    parts.push(
      `<div class="price-hero"><div>交易所最低<br><strong>${formatAmount(best.ratio)} ${escapeHtml(best.haveName)}</strong></div><div>物品掛單<br><strong>${result.total}</strong></div></div>`,
    );
  } else {
    parts.push(`<p class="muted">目前沒有符合的標價掛單。總筆數 ${result.total || 0}。</p>`);
  }

  parts.push(renderListings(result, currentSort));

  if (currencyItem && result.exchange && result.exchange.length) {
    parts.push('<p class="muted">通貨交易所</p><ul class="notes">');
    for (const quote of result.exchange.slice(0, 5)) {
      parts.push(
        `<li>1 ${escapeHtml(quote.wantName)} ≈ ${formatAmount(quote.ratio)} ${escapeHtml(quote.haveName)}${quote.stock != null ? ` · 存量 ${quote.stock}` : ""}</li>`,
      );
    }
    parts.push("</ul>");
  }

  parts.push(renderMods(currentFilters));
  parts.push(renderAdvanced(item, currentFilters, currentSort, result));

  currentTradeUrl = result.tradeUrl || "";
  footerEl.hidden = !currentTradeUrl;
  contentEl.innerHTML = parts.join("");
  bindFilterEvents();
  bindSortEvents();
  bindAdvancedEvents();
}

function renderMods(filters) {
  if (!filters?.mods?.length) return "";
  const parts = ['<section class="section"><h2>詞綴</h2>'];
  parts.push('<p class="hint">已預先勾選並填好範圍。取消或改數字後會自動重查。</p>');
  filters.mods.forEach((mod, index) => {
    parts.push(
      `<div class="mod-row ${mod.unmatched ? "unmatched" : ""}" data-mod-index="${index}" data-mod-enabled="${mod.enabled ? "1" : "0"}">
        <input type="checkbox" data-mod-enabled-input="${index}" ${mod.enabled ? "checked" : ""} ${mod.unmatched ? "disabled" : ""}/>
        <span class="kind">${escapeHtml(mod.kindLabel)}</span>
        <span>${escapeHtml(mod.text)}${mod.unmatched ? "（尚未對上）" : ""}</span>
        <input type="number" data-mod-min="${index}" value="${mod.min ?? ""}" placeholder="下限" ${mod.unmatched ? "disabled" : ""}/>
        <input type="number" data-mod-max="${index}" value="${mod.max ?? ""}" placeholder="上限" ${mod.unmatched ? "disabled" : ""}/>
      </div>`,
    );
  });
  parts.push("</section>");
  return parts.join("");
}

function renderAdvanced(item, filters, sort, result) {
  if (!filters) return "";
  const parts = [`<details class="advanced" id="advanced" ${advancedOpen ? "open" : ""}><summary>進階</summary>`];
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
  parts.push(selectField("corrupted", "汙染", filters.corrupted, [
    ["any", "不限"],
    ["true", "已汙染"],
    ["false", "未汙染"],
  ]));
  parts.push(rangeField("itemLevel", "物品等級", filters.itemLevel));
  if (item.rarity === "gem" || String(item.itemClass || "").includes("寶石")) {
    parts.push(rangeField("gemLevel", "寶石等級", filters.gemLevel));
    parts.push(rangeField("gemQuality", "寶石品質", filters.gemQuality));
  } else {
    parts.push(rangeField("quality", "品質", filters.quality));
  }
  if (item.runeSockets) parts.push(rangeField("runeSockets", "符文插槽", filters.runeSockets));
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

  parts.push(renderSortBar(sort));
  if (result.querySummary && result.querySummary.length) {
    parts.push('<ul class="summary">' + result.querySummary.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }
  if (result.notes && result.notes.length) {
    parts.push('<ul class="notes">' + result.notes.map((line) => `<li>${escapeHtml(line)}</li>`).join("") + "</ul>");
  }
  parts.push("</details>");
  return parts.join("");
}

function renderSortBar(sort) {
  return `<section class="section"><h2>掛單排列</h2>
    <label class="check"><input id="unifiedSort" type="checkbox" ${sort.view === "unified" ? "checked" : ""}/> 改用換算後總價一起排（預設依通貨分組）</label>
    <p class="hint">點欄位標題可改排序，再點一次改升冪／降冪。會記住這次選擇。</p>
  </section>`;
}

function renderListings(result, sort) {
  if (sort.view === "unified") {
    return `<section class="section"><h2>換算後總價</h2>${listingTable(result.listings || [], sort, true)}</section>`;
  }
  if (!result.groups || !result.groups.length) return "";
  return result.groups
    .map(
      (group) => `<section class="group" data-currency="${escapeHtml(group.currency)}">
        <h3>${escapeHtml(group.currencyName)}</h3>
        <p class="muted">最低 ${formatAmount(group.min)} · 中位 ${formatAmount(group.median)} · 賣家 ${group.count}</p>
        ${listingTable(group.listings || [], sort, false)}
      </section>`,
    )
    .join("");
}

function listingTable(listings, sort, showCurrency) {
  const arrow = (key) => (sort.key === key ? (sort.dir === "desc" ? " ↓" : " ↑") : "");
  const rows = listings
    .map((listing) => {
      const converted =
        listing.convertedAmount != null
          ? ` <span class="muted">≈ ${formatAmount(listing.convertedAmount)} ${escapeHtml(listing.convertedCurrencyName || "崇高石")}</span>`
          : "";
      return `<tr>
        <td>${formatAmount(listing.amount)} ${escapeHtml(listing.currencyName)}${converted}</td>
        <td>${escapeHtml(listing.itemName || "")}${listing.itemLevel ? ` · ${listing.itemLevel}` : ""}</td>
        <td>${escapeHtml(listing.account || "")}</td>
        <td>${escapeHtml(formatAge(listing.indexed))}</td>
      </tr>`;
    })
    .join("");
  return `<table>
    <thead><tr>
      <th class="sortable" data-sort="price">價格${arrow("price")}${sort.key === "value" ? "／換算" + arrow("value") : ""}</th>
      <th class="sortable" data-sort="itemLevel">物品等級${arrow("itemLevel")}</th>
      <th class="sortable" data-sort="seller">賣家${arrow("seller")}</th>
      <th class="sortable" data-sort="age">上架時間${arrow("age")}</th>
    </tr></thead>
    <tbody>${rows || `<tr><td colspan="4" class="muted">沒有可顯示的掛單</td></tr>`}</tbody>
  </table>`;
}

function bindFilterEvents() {
  const root = contentEl;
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

function bindSortEvents() {
  const unified = document.getElementById("unifiedSort");
  if (unified) {
    unified.addEventListener("change", () => {
      const next = {
        view: unified.checked ? "unified" : "grouped",
        key: unified.checked ? "value" : "price",
        dir: "asc",
      };
      applySort(next);
    });
  }
  contentEl.querySelectorAll("th.sortable").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.getAttribute("data-sort");
      const nextKey = currentSort.view === "unified" && key === "price" ? "value" : key;
      const dir = currentSort.key === nextKey && currentSort.dir === "asc" ? "desc" : "asc";
      applySort({ view: currentSort.view, key: nextKey, dir });
    });
  });
}

function onFilterChanged() {
  currentFilters = readFiltersFromDom();
  scheduleResearch();
}

function readFiltersFromDom() {
  const filters = clone(currentFilters);
  filters.status = valueOf("status") || filters.status;
  filters.indexed = valueOf("indexed") || "";
  filters.collapse = checked("collapse");
  filters.baseMode = valueOf("baseMode") || "base";
  filters.rarityEnabled = checked("rarityEnabled");
  filters.corrupted = valueOf("corrupted") || "any";
  filters.pseudoMode = checked("pseudoMode");
  for (const key of ["itemLevel", "quality", "runeSockets", "gemLevel", "gemQuality", "waystoneTier", "mapItemRarity", "mapPackSize", "mapMonsterRarity", "mapDropChance", "mapMagicMonsters"]) {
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

function ensureSearchStatus() {
  let status = document.getElementById("search-status");
  if (!status) {
    status = document.createElement("p");
    status.id = "search-status";
    status.className = "status-line muted";
    contentEl.prepend(status);
  }
  return status;
}

function scheduleResearch() {
  clearTimeout(searchTimer);
  ensureSearchStatus().textContent = "條件已改，稍候重查…";
  searchTimer = setTimeout(() => {
    const seq = ++searchSeq;
    window.poe2.research(currentFilters).then((result) => {
      if (seq !== searchSeq || !result) return;
      renderResult(result, false);
    }).catch((error) => {
      ensureSearchStatus().textContent = error && error.message ? error.message : "重查失敗";
    });
  }, 500);
}

async function applySort(next) {
  currentSort = next;
  const result = await window.poe2.setSort(next);
  if (result) renderResult(result, false);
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
