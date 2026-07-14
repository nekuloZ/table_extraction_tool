export const STREAMER_VIEW_STORAGE_KEYS = Object.freeze({
  desktop: "live-workbench.streamers-view.desktop",
  mobile: "live-workbench.streamers-view.mobile",
});

const VALID_VIEW_MODES = new Set(["gallery", "table"]);

export function getStreamerViewport(width) {
  return Number(width) < 768 ? "mobile" : "desktop";
}

export function getBrowserStorage(windowObject = globalThis.window) {
  try {
    return windowObject?.localStorage || null;
  } catch {
    return null;
  }
}

export function readStreamerViewPreference(storage, viewport) {
  const fallback = viewport === "mobile" ? "gallery" : "table";
  const key = STREAMER_VIEW_STORAGE_KEYS[viewport];
  if (!key || !storage) return fallback;
  try {
    const stored = storage.getItem(key);
    return VALID_VIEW_MODES.has(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function saveStreamerViewPreference(storage, viewport, viewMode) {
  const key = STREAMER_VIEW_STORAGE_KEYS[viewport];
  if (!key || !storage || !VALID_VIEW_MODES.has(viewMode)) return;
  try {
    storage.setItem(key, viewMode);
  } catch {
    // The current choice remains active in memory when storage is unavailable.
  }
}
