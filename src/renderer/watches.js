const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const intervalEl = document.getElementById("interval");

function render(state) {
  const file = state || { intervalMin: 5, pausedReason: "", watches: [] };
  intervalEl.value = String(file.intervalMin || 5);
  statusEl.textContent = file.pausedReason
    ? file.pausedReason
    : `目前 ${file.watches.length} 筆提醒，每 ${file.intervalMin || 5} 分鐘檢查一次。`;
  if (!file.watches.length) {
    listEl.innerHTML = `<p class="hint">還沒有提醒。複製建議價後可開被削價提醒，或在上面加買入目標。</p>`;
    return;
  }
  listEl.innerHTML = file.watches.map((watch) => `
    <article class="watch" data-id="${escapeHtml(watch.id)}">
      <h2>${escapeHtml(watch.itemName)}</h2>
      <p class="meta">台服 · ${escapeHtml(watch.league)} · ${watch.kind === "sell" ? "被削價" : "買入"} · ${watch.paused ? "已暫停" : "檢查中"} · 24 小時內有效</p>
      <div class="row">
        <label>${watch.kind === "sell" ? "我掛的價" : "目標價"} <input data-amount type="number" min="0.01" step="0.01" value="${watch.targetAmount}" /></label>
        <label>通貨
          <select data-currency>
            ${currencyOptions(watch.targetCurrency)}
          </select>
        </label>
      </div>
      <p class="meta">${watch.lastCheckedAt ? `上次檢查 ${new Date(watch.lastCheckedAt).toLocaleString("zh-TW")}` : "還沒檢查"}</p>
      ${watch.lastHitText ? `<p>${escapeHtml(watch.lastHitText)}</p>` : ""}
      ${watch.lastError ? `<p class="hint">${escapeHtml(watch.lastError)}</p>` : ""}
      <div class="row">
        <button type="button" data-save>儲存</button>
        <button type="button" data-pause>${watch.paused ? "繼續" : "暫停"}</button>
        <button type="button" data-delete>刪除</button>
      </div>
    </article>
  `).join("");
  listEl.querySelectorAll(".watch").forEach((card) => {
    const id = card.getAttribute("data-id");
    card.querySelector("[data-save]").addEventListener("click", async () => {
      const amount = Number(card.querySelector("[data-amount]").value);
      const currency = card.querySelector("[data-currency]").value;
      const currencyName = card.querySelector("[data-currency]").selectedOptions[0].textContent;
      render(await window.poe2.updateWatch(id, { targetAmount: amount, targetCurrency: currency, targetCurrencyName: currencyName }));
    });
    card.querySelector("[data-pause]").addEventListener("click", async () => {
      const watch = file.watches.find((row) => row.id === id);
      render(await window.poe2.updateWatch(id, { paused: !watch.paused }));
    });
    card.querySelector("[data-delete]").addEventListener("click", async () => {
      render(await window.poe2.deleteWatch(id));
    });
  });
}

function currencyOptions(selected) {
  return [
    ["exalted", "崇高石"],
    ["chaos", "混沌石"],
    ["divine", "神聖石"],
  ].map(([id, name]) => `<option value="${id}" ${selected === id ? "selected" : ""}>${name}</option>`).join("");
}

document.getElementById("buy-save").addEventListener("click", async () => {
  const amount = Number(document.getElementById("buy-amount").value);
  const currency = document.getElementById("buy-currency").value;
  const currencyName = document.getElementById("buy-currency").selectedOptions[0].textContent;
  try {
    await window.poe2.addWatch({ kind: "buy", amount, currency, currencyName });
    render(await window.poe2.getWatches());
  } catch (error) {
    statusEl.textContent = error && error.message ? error.message : String(error);
  }
});
document.getElementById("save-interval").addEventListener("click", async () => {
  render(await window.poe2.setWatchInterval(Number(intervalEl.value)));
});
document.getElementById("resume").addEventListener("click", async () => {
  render(await window.poe2.resumeWatches());
});

window.poe2.getWatches().then(render);
window.poe2.onWatches(render);
window.poe2.getUiSettings().then((settings) => window.applyUiSettings(settings));
window.poe2.onUiSettings((settings) => window.applyUiSettings(settings));

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
