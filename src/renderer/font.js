const FONT_PX = { small: 18, medium: 20, large: 22, xlarge: 26, huge: 30 };

window.applyUiSettings = function applyUiSettings(settings) {
  const size = FONT_PX[settings && settings.fontSize] ? settings.fontSize : "xlarge";
  document.documentElement.dataset.font = size;
  document.documentElement.style.setProperty("--font", `${FONT_PX[size]}px`);
};

window.stepFontSize = function stepFontSize(current, delta) {
  const order = ["small", "medium", "large", "xlarge", "huge"];
  const index = Math.max(0, order.indexOf(current || "xlarge"));
  const next = Math.min(order.length - 1, Math.max(0, index + Math.sign(delta)));
  return order[next];
};
