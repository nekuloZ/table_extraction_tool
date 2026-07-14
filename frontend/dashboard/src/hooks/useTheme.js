import { useCallback, useEffect, useRef, useState } from "react";
import {
  THEME_STORAGE_KEY,
  getTheme,
  setTheme as applyTheme,
  subscribeToSystemTheme,
} from "../lib/theme";

function hasStoredTheme() {
  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    return storedTheme === "light" || storedTheme === "dark";
  } catch {
    return false;
  }
}

export default function useTheme() {
  const [theme, setThemeState] = useState(() => getTheme());
  const userThemeRef = useRef(null);

  useEffect(() => {
    const initialTheme = getTheme();
    if (userThemeRef.current === null) {
      userThemeRef.current = hasStoredTheme() ? initialTheme : null;
    }
    const appliedTheme = userThemeRef.current || initialTheme;
    setThemeState(applyTheme(appliedTheme, { persist: false }));

    return subscribeToSystemTheme((systemTheme) => {
      if (userThemeRef.current || hasStoredTheme()) return;
      setThemeState(applyTheme(systemTheme, { persist: false }));
    });
  }, []);

  const setTheme = useCallback((nextTheme) => {
    const appliedTheme = applyTheme(nextTheme);
    userThemeRef.current = appliedTheme;
    setThemeState(appliedTheme);
    return appliedTheme;
  }, []);

  const toggleTheme = useCallback(() => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    return setTheme(nextTheme);
  }, [setTheme, theme]);

  return { theme, setTheme, toggleTheme };
}