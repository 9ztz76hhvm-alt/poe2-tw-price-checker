const metaEl = document.getElementById("meta");
const noteEl = document.getElementById("note");
const bodyEl = document.querySelector("#rates tbody");
const refreshBtn = document.getElementById("refresh");

function formatAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function render(panel) {
  if (!panel) {
    metaEl.textContent = "尚未讀取台服通貨比值。";
    bodyEl.innerHTML = "";
    return;
  }
  const when = panel.fetchedAt ? new Date(panel.fetchedAt).toLocaleString("zh-TW") : "";
  metaEl.textContent = `${panel.league || ""} · 讀取時間 ${when}`;
  noteEl.textContent = panel.sourceNote || "";
  bodyEl.innerHTML = (panel.rates || [])
    .map((rate) => {
      const exalted = rate.missing ? "暫無掛單" : formatAmount(rate.exaltedPerUnit);
      return `<tr><td>${escapeHtml(rate.name)}</td><td>${exalted}</td><td>${formatAmount(rate.divinePerUnit)}</td><td>${formatAmount(rate.chaosPerUnit)}</td></tr>`;
    })
    .join("");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function load(force) {
  metaEl.textContent = force ? "正在重新讀取台服通貨交易所…" : "正在讀取台服通貨比值…";
  try {
    const panel = await window.poe2.getCurrencyPanel(Boolean(force));
    render(panel);
  } catch (error) {
    metaEl.textContent = error && error.message ? error.message : "讀取失敗";
  }
}

window.poe2.getUiSettings().then((settings) => window.applyUiSettings(settings));
window.poe2.onUiSettings((settings) => window.applyUiSettings(settings));
refreshBtn.addEventListener("click", () => load(true));
window.poe2.onCurrencyPanel((panel) => render(panel));
load(false);
