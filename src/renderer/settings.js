const fields = {
  league: document.getElementById("league"),
  hotkey: document.getElementById("hotkey"),
  status: document.getElementById("status"),
  includeRareStats: document.getElementById("includeRareStats"),
  statTolerance: document.getElementById("statTolerance"),
  requireGameFocus: document.getElementById("requireGameFocus"),
  poesessid: document.getElementById("poesessid"),
};
const statusText = document.getElementById("statusText");

let current = null;

window.poe2.getSettingsState().then((state) => {
  current = state.settings;
  fillLeagues(state.leagues || [], current.league);
  fields.hotkey.value = prettyHotkey(current.hotkey);
  fields.hotkey.dataset.accelerator = current.hotkey;
  fields.status.value = current.status;
  fields.includeRareStats.checked = current.includeRareStats;
  fields.statTolerance.value = current.statTolerance;
  fields.requireGameFocus.checked = current.requireGameFocus;
  fields.poesessid.value = current.poesessid || "";
  statusText.textContent = `版本 ${state.version || ""}`;
});

fields.hotkey.addEventListener("keydown", (event) => {
  event.preventDefault();
  const accelerator = eventToAccelerator(event);
  if (!accelerator) return;
  fields.hotkey.dataset.accelerator = accelerator;
  fields.hotkey.value = prettyHotkey(accelerator);
});

document.getElementById("save").addEventListener("click", async () => {
  const next = {
    ...current,
    league: fields.league.value,
    hotkey: fields.hotkey.dataset.accelerator || current.hotkey,
    status: fields.status.value,
    includeRareStats: fields.includeRareStats.checked,
    statTolerance: Number(fields.statTolerance.value),
    requireGameFocus: fields.requireGameFocus.checked,
    poesessid: fields.poesessid.value.trim(),
  };
  const saved = await window.poe2.saveSettings(next);
  current = saved.settings;
  statusText.textContent = "設定已儲存。";
});

document.getElementById("refresh").addEventListener("click", async () => {
  statusText.textContent = "正在重新載入台服交易資料…";
  const result = await window.poe2.refreshData();
  fillLeagues(result.leagues || [], fields.league.value);
  statusText.textContent = "交易資料已更新。";
});

document.getElementById("checkPaste").addEventListener("click", async () => {
  const text = document.getElementById("paste").value;
  statusText.textContent = "正在查價…";
  await window.poe2.checkText(text);
  statusText.textContent = "已送出查價，結果會顯示在游標附近的浮窗。";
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

function prettyHotkey(accelerator) {
  return String(accelerator || "")
    .replace("CommandOrControl", "Ctrl")
    .replaceAll("+", " + ");
}
