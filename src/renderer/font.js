const FONT_PX = { small: 16, medium: 18, large: 20, xlarge: 24 };

window.applyUiSettings = function applyUiSettings(settings) {
  const size = FONT_PX[settings && settings.fontSize] ? settings.fontSize : "large";
  document.documentElement.dataset.font = size;
  document.documentElement.style.setProperty("--font", `${FONT_PX[size]}px`);
};

window.stepFontSize = function stepFontSize(current, delta) {
  const order = ["small", "medium", "large", "xlarge"];
  const index = Math.max(0, order.indexOf(current || "large"));
  const next = Math.min(order.length - 1, Math.max(0, index + Math.sign(delta)));
  return order[next];
};
