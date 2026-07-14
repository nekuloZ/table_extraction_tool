export const SIDEBAR_STORAGE_KEY = "live-workbench.sidebar-collapsed";
export const MOBILE_BREAKPOINT = 768;
export const DESKTOP_BREAKPOINT = 1024;

export function getViewport(width) {
  if (width < MOBILE_BREAKPOINT) return "mobile";
  if (width < DESKTOP_BREAKPOINT) return "tablet";
  return "desktop";
}

export function readSidebarCollapsed(storage) {
  try {
    return storage?.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function getInitialSidebarCollapsed({ width, storage }) {
  const viewport = getViewport(width);
  if (viewport === "tablet") return true;
  if (viewport === "desktop") return readSidebarCollapsed(storage);
  return false;
}

export function saveSidebarCollapsed(storage, collapsed) {
  try {
    storage?.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
  } catch {
    // The sidebar remains usable when storage is unavailable.
  }
}

export function getSidebarStorage(windowObject) {
  try {
    return windowObject?.localStorage || null;
  } catch {
    return null;
  }
}

export function createDrawerInteractionController({
  window,
  document,
  drawer,
  onClose,
  returnFocus,
}) {
  let cleanup = null;
  let active = false;

  function cleanupController() {
    cleanup?.();
    cleanup = null;
    active = false;
  }

  function setup() {
    if (cleanup) return cleanupController;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer?.querySelector("a[href], button:not([disabled])")?.focus();
    active = true;

    const getFocusableElements = () =>
      Array.from(
        drawer?.querySelectorAll(
          "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"
        ) || []
      );

    const closeOnce = (shouldReturnFocus) => {
      if (!active) return;
      active = false;
      cleanupController();
      onClose();
      if (shouldReturnFocus) returnFocus();
    };

    const handleKeyDown = (event) => {
      if (!active) return;

      if (event.key === "Escape") {
        closeOnce(true);
        return;
      }

      if (event.key !== "Tab") return;
      const focusableElements = getFocusableElements();
      if (focusableElements.length === 0) return;

      const currentIndex = focusableElements.indexOf(document.activeElement);
      const shouldWrap = event.shiftKey
        ? currentIndex <= 0
        : currentIndex === focusableElements.length - 1 || currentIndex < 0;

      if (shouldWrap) {
        event.preventDefault();
        focusableElements[
          event.shiftKey ? focusableElements.length - 1 : 0
        ].focus();
      }
    };

    const handleResize = () => {
      if (window.innerWidth >= MOBILE_BREAKPOINT) closeOnce(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    cleanup = () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
      document.body.style.overflow = previousOverflow;
    };

    return cleanupController;
  }

  return { setup, cleanup: cleanupController };
}

export function focusMainAfterNavigation({ window, document }) {
  const schedule =
    typeof window?.requestAnimationFrame === "function"
      ? window.requestAnimationFrame.bind(window)
      : (callback) => window.setTimeout(callback, 0);

  schedule(() => document.getElementById("main-content")?.focus());
}

export function shouldHandleNavigationClick(event) {
  return !!event &&
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey;
}