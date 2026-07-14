export const THEME_STORAGE_KEY = "live-workbench.theme";

const DARK_THEME_QUERY = "(prefers-color-scheme: dark)";

function isTheme(value) {
  return value === "light" || value === "dark";
}

function readStoredTheme() {
  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(storedTheme) ? storedTheme : null;
  } catch {
    return null;
  }
}

function getSystemTheme() {
  return window.matchMedia(DARK_THEME_QUERY).matches ? "dark" : "light";
}

function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
  window.__LIVE_WORKBENCH_THEME__ = theme;
  return theme;
}

export function getTheme() {
  const storedTheme = readStoredTheme();
  if (storedTheme) return storedTheme;

  return getSystemTheme();
}

export function setTheme(theme, { persist = true } = {}) {
  if (!isTheme(theme)) {
    throw new TypeError('Theme must be either "light" or "dark".');
  }

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // The applied theme still works when storage is unavailable.
    }
  }

  return applyTheme(theme);
}

export function toggleTheme() {
  return setTheme(getTheme() === "dark" ? "light" : "dark");
}

export function subscribeToSystemTheme(listener) {
  const mediaQuery = window.matchMedia(DARK_THEME_QUERY);
  const handleChange = (event) => listener(event.matches ? "dark" : "light");

  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }

  mediaQuery.addListener(handleChange);
  return () => mediaQuery.removeListener(handleChange);
}