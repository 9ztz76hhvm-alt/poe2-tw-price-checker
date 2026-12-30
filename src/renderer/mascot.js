const stage = document.getElementById("stage");
const bubble = document.getElementById("bubble");
const speechEl = document.getElementById("speech");
const actionsEl = document.getElementById("actions");
const pet = document.getElementById("pet");

let settings = { fontSize: "xlarge", mascotSkin: "girl", mascotAutoHideSec: 12 };
let hideTimer = 0;
let hovering = false;
let current = { mood: "idle" };

function applySettings(next) {
  settings = { ...settings, ...(next || {}) };
  window.applyUiSettings(settings);
  stage.dataset.skin = settings.mascotSkin === "robot" ? "robot" : "girl";
}

function setMood(mood) {
  stage.classList.remove("idle", "thinking", "happy", "sorry");
  stage.classList.add(mood || "idle");
}

function render(payload) {
  current = payload || { mood: "idle" };
  applySettings(payload.settings || settings);
  setMood(current.mood || "idle");
  const showBubble = current.mood && current.mood !== "idle";
  bubble.hidden = !showBubble && !current.updateMessage;
  if (current.updateMessage && (!current.mood || current.mood === "idle")) {
    bubble.hidden = false;
    speechEl.innerHTML = escapeHtml(current.updateMessage);
    actionsEl.innerHTML = updateActions(current);
    bindActions();
    scheduleHide();
    return;
  }
  if (!showBubble) {
    speechEl.innerHTML = "";
    actionsEl.innerHTML = "";
    scheduleHide();
    return;
  }
  speechEl.innerHTML = current.html || escapeHtml(current.text || "");
  actionsEl.innerHTML = actionButtons(current);
  bindActions();
  if (current.mood !== "thinking") scheduleHide();
  else clearTimeout(hideTimer);
}

function actionButtons(payload) {
  const parts = [];
  if (payload.searchMode) {
    parts.push(`<button type="button" data-mode="normal" class="${payload.searchMode === "normal" ? "active" : ""}">一般</button>`);
    parts.push(`<button type="button" data-mode="base" class="${payload.searchMode === "base" ? "active" : ""}">底材</button>`);
  }
  if (payload.offerRelax) parts.push(`<button type="button" data-relax="1">放寬條件</button>`);
  if (payload.updateReady) parts.push(`<button type="button" data-install="1">重新啟動並更新</button>`);
  if (payload.updateDownload) parts.push(`<button type="button" data-download="1">打開下載頁</button>`);
  if (payload.tradeUrl) parts.push(`<button type="button" data-trade="${escapeHtml(payload.tradeUrl)}">在交易站開啟</button>`);
  return parts.join("");
}

function updateActions(payload) {
  const parts = [];
  if (payload.updateReady) parts.push(`<button type="button" data-install="1">重新啟動並更新</button>`);
  if (payload.updateDownload) parts.push(`<button type="button" data-download="1">打開下載頁</button>`);
  return parts.join("");
}

function bindActions() {
  bubble.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (button.dataset.copy) {
        await window.poe2.copyText(button.dataset.copy);
        button.textContent = "已複製";
        if (!actionsEl.querySelector("[data-undercut]")) {
          actionsEl.insertAdjacentHTML("beforeend", `<button type="button" data-undercut="1">被削價提醒我</button>`);
          bindActions();
        }
      } else if (button.dataset.undercut) {
        button.disabled = true;
        try {
          await window.poe2.addSellWatch();
          button.textContent = "已提醒";
        } catch (error) {
          button.disabled = false;
          button.textContent = "被削價提醒我";
        }
      } else if (button.dataset.mode) {
        window.poe2.setSearchMode(button.dataset.mode);
      } else if (button.dataset.relax) {
        window.poe2.relaxSearch();
      } else if (button.dataset.install) {
        window.poe2.installUpdate();
      } else if (button.dataset.download) {
        window.poe2.openUpdateDownload();
      } else if (button.dataset.open) {
        window.poe2.openFullOverlay();
      } else if (button.dataset.trade) {
        window.poe2.openTrade(button.dataset.trade);
      }
    });
  });
}

function scheduleHide() {
  clearTimeout(hideTimer);
  const seconds = Number(settings.mascotAutoHideSec);
  if (!seconds || hovering) return;
  hideTimer = setTimeout(() => {
    if (!hovering) window.poe2.hideMascot();
  }, seconds * 1000);
}

function reportHit(event) {
  const el = document.elementFromPoint(event.clientX, event.clientY);
  const interactive = Boolean(el && el.closest("[data-hit]"));
  window.poe2.setMascotInteractive(interactive);
}

document.addEventListener("mousemove", reportHit);
document.addEventListener("mouseleave", () => window.poe2.setMascotInteractive(false));
stage.addEventListener("mouseenter", () => {
  hovering = true;
  window.poe2.mascotHover(true);
  clearTimeout(hideTimer);
});
stage.addEventListener("mouseleave", () => {
  hovering = false;
  window.poe2.mascotHover(false);
  scheduleHide();
});
bubble.addEventListener("click", () => window.poe2.openFullOverlay());
pet.addEventListener("click", () => {
  if (bubble.hidden) {
    bubble.hidden = false;
    speechEl.textContent = "把滑鼠移到物品上，按 Ctrl+D，我幫你看值多少～";
    actionsEl.innerHTML = "";
  } else {
    window.poe2.openFullOverlay();
  }
});

window.poe2.getUiSettings().then(applySettings);
window.poe2.onUiSettings(applySettings);
window.poe2.onMascotState(render);
render({ mood: "idle", text: "" });

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
