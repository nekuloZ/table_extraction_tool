const VIEWPORT_FIT_DESKTOP_MIN_WIDTH = 1024;
const DEFAULT_MIN_HEIGHT = 320;
const DEFAULT_BOTTOM_INSET = 16;

function finiteInteger(value, fallback, minimum) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < minimum) return fallback;
  return Math.round(numeric);
}

export function normalizeViewportFit(viewportFit) {
  if (viewportFit !== true && (!viewportFit || typeof viewportFit !== "object")) {
    return null;
  }
  return {
    minHeight: finiteInteger(viewportFit?.minHeight, DEFAULT_MIN_HEIGHT, 1),
    bottomInset: finiteInteger(viewportFit?.bottomInset, DEFAULT_BOTTOM_INSET, 0),
  };
}

export function calculateViewportFitMaxHeight({
  viewportFit,
  viewportWidth,
  viewportHeight,
  scrollAreaTop,
}) {
  if (!viewportFit) return null;
  if (!Number.isFinite(viewportWidth) || viewportWidth < VIEWPORT_FIT_DESKTOP_MIN_WIDTH) {
    return null;
  }
  if (!Number.isFinite(viewportHeight) || !Number.isFinite(scrollAreaTop)) {
    return null;
  }
  const availableHeight = Math.floor(viewportHeight - scrollAreaTop - viewportFit.bottomInset);
  return availableHeight >= viewportFit.minHeight ? availableHeight : null;
}