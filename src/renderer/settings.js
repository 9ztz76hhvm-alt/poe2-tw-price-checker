const fields = {
  league: document.getElementById("league"),
  hotkey: document.getElementById("hotkey"),
  tradeHotkey: document.getElementById("tradeHotkey"),
  fontSize: document.getElementById("fontSize"),
  priceView: document.getElementById("priceView"),
  mascotSkin: document.getElementById("mascotSkin"),
  mascotAutoHideSec: document.getElementById("mascotAutoHideSec"),
  mascotSize: document.getElementById("mascotSize"),
  mascotPosition: document.getElementById("mascotPosition"),
  status: document.getElementById("status"),
  includeRareStats: document.getElementById("includeRareStats"),
  statTolerance: document.getElementById("statTolerance"),
  junkChaosThreshold: document.getElementById("junkChaosThreshold"),
  requireGameFocus: document.getElementById("requireGameFocus"),
  poesessid: document.getElementById("poesessid"),
};
const statusText = document.getElementById("statusText");

let current = null;

window.poe2.getSettingsState().then((state) => {
  current = state.settings;
  window.applyUiSettings(current);
  fillLeagues(state.leagues || [], current.league);
  fields.hotkey.value = prettyHotkey(current.hotkey);
  fields.hotkey.dataset.accelerator = current.hotkey;
  fields.tradeHotkey.value = prettyHotkey(current.tradeHotkey || "CommandOrControl+Shift+D");
  fields.tradeHotkey.dataset.accelerator = current.tradeHotkey || "CommandOrControl+Shift+D";
  fields.fontSize.value = current.fontSize || "xlarge";
  fields.priceView.value = current.priceView || "mascot";
  fields.mascotSkin.value = current.mascotSkin || "girl";
  fields.mascotAutoHideSec.value = current.mascotAutoHideSec ?? 12;
  fields.mascotSize.value = current.mascotSize || "medium";
  fields.mascotPosition.value = current.mascotPosition || "bottom-right";
  fields.status.value = current.status;
  fields.includeRareStats.checked = current.includeRareStats;
  fields.statTolerance.value = current.statTolerance;
  fields.junkChaosThreshold.value = current.junkChaosThreshold ?? 1;
  fields.requireGameFocus.checked = current.requireGameFocus;
  fields.poesessid.value = current.poesessid || "";
  const elevated = state.elevated === true ? "是" : state.elevated === false ? "否" : "未知";
  statusText.textContent = `版本 ${state.version || ""} · 系統管理員：${elevated}${state.hotkeyError ? ` · ${state.hotkeyError}` : ""}`;
});

window.poe2.onUiSettings((settings) => {
  window.applyUiSettings(settings);
  if (settings && settings.fontSize) fields.fontSize.value = settings.fontSize;
});
fields.fontSize.addEventListener("change", () => window.applyUiSettings({ fontSize: fields.fontSize.value }));

function bindHotkeyField(field) {
  field.addEventListener("keydown", (event) => {
    event.preventDefault();
    const accelerator = eventToAccelerator(event);
    if (!accelerator) return;
    field.dataset.accelerator = accelerator;
    field.value = prettyHotkey(accelerator);
    if (sameHotkey(fields.hotkey.dataset.accelerator, fields.tradeHotkey.dataset.accelerator)) {
      statusText.textContent = "查價熱鍵與開啟交易站熱鍵不能相同。";
    }
  });
}
bindHotkeyField(fields.hotkey);
bindHotkeyField(fields.tradeHotkey);

document.getElementById("save").addEventListener("click", async () => {
  if (sameHotkey(fields.hotkey.dataset.accelerator, fields.tradeHotkey.dataset.accelerator)) {
    statusText.textContent = "查價熱鍵與開啟交易站熱鍵不能相同。請改其中一個再儲存。";
    return;
  }
  const next = {
    ...current,
    league: fields.league.value,
    hotkey: fields.hotkey.dataset.accelerator || current.hotkey,
    tradeHotkey: fields.tradeHotkey.dataset.accelerator || current.tradeHotkey,
    fontSize: fields.fontSize.value,
    priceView: fields.priceView.value,
    mascotSkin: fields.mascotSkin.value,
    mascotAutoHideSec: Number(fields.mascotAutoHideSec.value),
    mascotSize: fields.mascotSize.value,
    mascotPosition: fields.mascotPosition.value,
    status: fields.status.value,
    sortView: current.sortView,
    sortKey: current.sortKey,
    sortDir: current.sortDir,
    includeRareStats: fields.includeRareStats.checked,
    statTolerance: Number(fields.statTolerance.value),
    junkChaosThreshold: Number(fields.junkChaosThreshold.value),
    requireGameFocus: fields.requireGameFocus.checked,
    poesessid: fields.poesessid.value.trim(),
    showListingDetails: current.showListingDetails,
    fontSizeMigrated: true,
  };
  const saved = await window.poe2.saveSettings(next);
  current = saved.settings;
  window.applyUiSettings(current);
  fields.hotkey.value = prettyHotkey(current.hotkey);
  fields.hotkey.dataset.accelerator = current.hotkey;
  fields.tradeHotkey.value = prettyHotkey(current.tradeHotkey);
  fields.tradeHotkey.dataset.accelerator = current.tradeHotkey;
  statusText.textContent = saved.rejected
    ? saved.hotkeyError || "熱鍵衝突，設定沒有儲存。"
    : saved.hotkeyOk === false
      ? `設定已儲存，但熱鍵註冊失敗：${saved.hotkeyError || "請改用其他組合鍵"}`
      : saved.hotkeyWarning
        ? `設定已儲存。${saved.hotkeyWarning}`
        : "設定已儲存。";
});

document.getElementById("refresh").addEventListener("click", async () => {
  statusText.textContent = "正在重新載入台服交易資料…";
  const result = await window.poe2.refreshData();
  fillLeagues(result.leagues || [], fields.league.value);
  statusText.textContent = "交易資料已更新。";
});

document.getElementById("checkClipboard").addEventListener("click", async () => {
  statusText.textContent = "正在用剪貼簿文字查價…";
  await window.poe2.checkClipboard();
  statusText.textContent = "已送出查價。預設會由右下角的小價告訴你結果。";
});

document.getElementById("openLog").addEventListener("click", async () => {
  const path = await window.poe2.openLog();
  statusText.textContent = path ? `已開啟記錄檔：${path}` : "無法開啟記錄檔。";
});

document.getElementById("checkPaste").addEventListener("click", async () => {
  const text = document.getElementById("paste").value;
  statusText.textContent = "正在查價…";
  await window.poe2.checkText(text);
  statusText.textContent = "已送出查價。預設會由右下角的小價告訴你結果。";
});

function fillLeagues(leagues, selected) {
  fields.league.innerHTML = "";
  for (const league of leagues) {
    const option = document.createElement("option");
    option.value = league.id;
    option.textContent = league.text || league.id;
    fields.league.appendChild(option);
  }
  if (selected) fields.league.value = selected;
}

function eventToAccelerator(event) {
  const key = normalizeKey(event);
  if (!key) return "";
  const parts = [];
  if (event.ctrlKey || event.metaKey) parts.push("CommandOrControl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(key);
  if (parts.length < 2) return "";
  return parts.join("+");
}

function normalizeKey(event) {
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return "";
  if (event.key === " ") return "Space";
  if (event.key.length === 1) return event.key.toUpperCase();
  return event.key;
}

function sameHotkey(left, right) {
  return String(left || "").replace(/\s+/g, "").toLowerCase() === String(right || "").replace(/\s+/g, "").toLowerCase();
}

function prettyHotkey(accelerator) {
  return String(accelerator || "")
    .replace("CommandOrControl", "Ctrl")
    .replaceAll("+", " + ");
}
