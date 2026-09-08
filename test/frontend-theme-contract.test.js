const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");
const vm = require("node:vm");

const dashboardDir = path.join(__dirname, "..", "frontend", "dashboard");

function readSource(...segments) {
  const filePath = path.join(dashboardDir, ...segments);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function createRoot() {
  const classes = new Set();
  return {
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) {
        return classes.has(name);
      },
    },
    dataset: {},
  };
}

function runThemeInit({ storedTheme, systemDark, storageThrows = false }) {
  const root = createRoot();
  const storage = {
    getItem() {
      if (storageThrows) throw new Error("storage unavailable");
      return storedTheme;
    },
  };
  const window = {
    localStorage: storage,
    matchMedia: () => ({ matches: systemDark }),
  };
  vm.runInNewContext(themeInit, {
    document: { documentElement: root },
    localStorage: storage,
    window,
  });
  return { root, window };
}

function installGlobals(window, document) {
  const names = ["window", "document"];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );

  for (const name of names) {
    const descriptor = previous.get(name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      writable: true,
      value: name === "window" ? window : document,
    });
  }

  return () => {
    for (const name of names) {
      const descriptor = previous.get(name);
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  };
}
function createBrowserEnv({ storedTheme = null, systemDark = false, storageThrows = false, mediaMode = "legacy" }) {
  const root = createRoot();
  const listeners = new Set();
  const mediaQuery = {
    matches: systemDark,
    addListener(listener) {
      listeners.add(listener);
    },
    removeListener(listener) {
      listeners.delete(listener);
    },
  };
  if (mediaMode === "modern") {
    mediaQuery.addEventListener = (_event, listener) => listeners.add(listener);
    mediaQuery.removeEventListener = (_event, listener) => listeners.delete(listener);
  }
  let storageUnavailable = storageThrows;
  const storage = {
    value: storedTheme,
    lastSetItemKey: null,
    lastSetItemValue: null,
    getItem() {
      if (storageUnavailable) throw new Error("storage unavailable");
      return this.value;
    },
    setItem(key, value) {
      if (storageUnavailable) throw new Error("storage unavailable");
      this.lastSetItemKey = key;
      this.lastSetItemValue = value;
      this.value = value;
    },
  };
  const window = {
    localStorage: storage,
    matchMedia: () => mediaQuery,
  };
  const restoreGlobals = installGlobals(window, { documentElement: root });
  return {
    root,
    storage,
    mediaQuery,
    restoreGlobals,
    listenerCount: () => listeners.size,
    setStorageUnavailable(value) {
      storageUnavailable = value;
    },
    setSystemDark(value) {
      mediaQuery.matches = value;
      for (const listener of listeners) listener({ matches: value });
    },
  };
}

async function loadThemeApi() {
  const source = readSource("src", "lib", "theme.js");
  const dataUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
  return import(dataUrl);
}

function createHookHarness(source, api) {
  const transformed = source
    .replace(/import \{[\s\S]*?\} from "\.\.\/lib\/theme";\r?\n\r?\n/, "")
    .replace("export default ", "");
  let state;
  let userRef;
  let renderCount = 0;
  let effectSetup;
  let cleanup;
  const sandbox = {
    THEME_STORAGE_KEY: api.THEME_STORAGE_KEY,
    applyTheme: api.setTheme,
    getTheme: api.getTheme,
    subscribeToSystemTheme: api.subscribeToSystemTheme,
    toggleStoredTheme: api.toggleTheme,
    window: global.window,
    useCallback: (callback) => callback,
    useRef: (initialValue) => {
      if (renderCount === 0) userRef = { current: initialValue };
      return userRef;
    },
    useEffect: (effect) => {
      if (renderCount === 0) {
        effectSetup = effect;
        cleanup = effect();
      }
    },
    useState: (initialValue) => {
      if (renderCount === 0) {
        state = typeof initialValue === "function" ? initialValue() : initialValue;
      }
      return [state, (nextValue) => {
        state = nextValue;
      }];
    },
  };
  vm.runInNewContext(`${transformed}\nthis.__useTheme = useTheme;`, sandbox);
  return {
    render() {
      const result = sandbox.__useTheme();
      renderCount += 1;
      return result;
    },
    strictEffectCycle() {
      if (cleanup) cleanup();
      cleanup = effectSetup();
    },
    cleanup() {
      if (cleanup) cleanup();
    },
  };
}

const indexHtml = readSource("index.html");
const themeInit = readSource("public", "theme-init.js");
const theme = readSource("src", "lib", "theme.js");
const useTheme = readSource("src", "hooks", "useTheme.js");
const main = readSource("src", "main.jsx");
const styles = readSource("src", "styles.css");
const layout = readSource("src", "components", "Layout.jsx");
const sidebar = readSource("src", "components", "Sidebar.jsx");
const sidebarStateSource = readSource("src", "components", "sidebarState.js");
const dailyAttentionHook = readSource("src", "hooks", "useDailyDataAttention.js");
const tailwind = readSource("tailwind.config.js");
const accountSummary = readSource("src", "comparison", "components", "AccountSummary.jsx");
const comparisonWorkspace = readSource("src", "comparison", "components", "LiveComparisonWorkspace.jsx");
const comparisonMetricMatrix = readSource("src", "comparison", "components", "ChainMetricMatrix.jsx");

const lightTokens = {
  background: "251 250 246",
  "surface-soft": "242 240 234",
  surface: "255 254 250",
  "metric-surface": "244 242 237",
  ink: "22 21 17",
  "ink-soft": "79 75 67",
  muted: "128 121 110",
  border: "226 220 204",
  primary: "43 41 35",
  accent: "154 106 59",
  success: "63 113 86",
  warning: "161 119 37",
  danger: "159 76 67",
  info: "95 111 114",
};

const darkTokens = {
  background: "18 17 15",
  "surface-soft": "27 25 22",
  surface: "31 29 25",
  "metric-surface": "36 34 29",
  ink: "246 241 232",
  "ink-soft": "214 206 192",
  muted: "166 155 140",
  border: "57 52 43",
  primary: "246 241 232",
  accent: "199 154 104",
  success: "107 196 154",
  warning: "221 182 80",
  danger: "226 123 123",
  info: "123 183 199",
};

function assertTokenBlock(block, tokens, label) {
  for (const [name, value] of Object.entries(tokens)) {
    assert.ok(
      block.includes(`--ed-${name}: ${value};`),
      `${label} token --ed-${name} 必须精确为 ${value}`
    );
  }
}

test("主题静态合同包含初始化、本地字体回退、RGB token 与 Tailwind 映射", () => {
  assert.match(indexHtml, /theme-init\.js/);
  assert.ok(
    indexHtml.indexOf("theme-init.js") < indexHtml.indexOf("<body>"),
    "theme-init.js 必须在 body 绘制前执行"
  );
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(styles, /"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif/);
  assert.match(styles, /"JetBrains Mono", "SF Mono", Consolas, monospace/);
  assert.match(styles, /Georgia, "Times New Roman", "Noto Serif SC", serif/);
  assert.match(themeInit, /prefers-color-scheme/);
  assert.match(themeInit, /localStorage/);
  assert.match(themeInit, /live-workbench\.theme/);
  assert.match(themeInit, /__LIVE_WORKBENCH_THEME__/);
  assert.match(themeInit, /classList/);
  assert.match(themeInit, /dataset\.theme/);

  for (const exportName of ["getTheme", "setTheme", "toggleTheme", "subscribeToSystemTheme"]) {
    assert.match(theme, new RegExp(`export function ${exportName}`));
  }
  assert.match(useTheme, /subscribeToSystemTheme/);
  assert.match(useTheme, /localStorage/);
  assert.match(main, /getTheme/);
  assert.ok(main.indexOf("setTheme(getTheme()") < main.indexOf("createRoot("));
  assert.match(main, /setTheme\(getTheme\(\), \{ persist: false \}\)/);
  assert.match(theme, /export const THEME_STORAGE_KEY = "live-workbench\.theme";/);
  assert.match(theme, /const DARK_THEME_QUERY = "\(prefers-color-scheme: dark\)";/);
  assert.match(themeInit, /matchMedia\("\(prefers-color-scheme: dark\)"\)/);
  assert.match(themeInit, /const storageKey = "live-workbench\.theme";/);

  const lightBlock = styles.match(/:root\s*\{([\s\S]*?)\}/)?.[1] || "";
  const darkBlock = styles.match(/\.dark\s*\{([\s\S]*?)\}/)?.[1] || "";
  assertTokenBlock(lightBlock, lightTokens, "Light");
  assertTokenBlock(darkBlock, darkTokens, "Dark");
  assert.match(styles, /--ed-success-soft/);
  assert.match(styles, /--ed-warning-soft/);
  assert.match(styles, /--ed-danger-soft/);
  assert.match(styles, /--ed-info-soft/);
  assert.match(styles, /--ed-focus/);
  assert.match(styles, /\.font-display/);
  const serifBlock = styles.match(/\.font-serif\s*\{([\s\S]*?)\}/)?.[1] || "";
  assert.match(serifBlock, /Noto Sans SC/);
  assert.doesNotMatch(serifBlock, /Georgia|Times New Roman|Noto Serif SC/);
  assert.match(accountSummary, /font-display/);
  assert.doesNotMatch(accountSummary, /font-serif/);
  assert.doesNotMatch(accountSummary, /metric\.tone === "danger"\s*\?\s*"text-red-700"/);
  assert.doesNotMatch(comparisonWorkspace, /bg-red-50|text-red-700|isAnomaly/);
  assert.match(comparisonWorkspace, /comparison-workspace/);
  assert.match(comparisonMetricMatrix, /comparison-matrix/);

  for (const token of ["background", "danger"]) {
    assert.match(tailwind, new RegExp(`var\\(--ed-${token}\\)`));
  }
  for (const name of ["metric-surface", "success-soft", "warning-soft", "danger-soft", "info-soft", "focus"]) {
    assert.match(tailwind, new RegExp(name));
  }
  assert.match(tailwind, /rgb\(var\(--ed-background\) \/ <alpha-value>\)/);
});

test("theme-init 按合法存储值优先，否则使用系统主题", () => {
  for (const scenario of [
    { storedTheme: "dark", systemDark: false, expected: "dark" },
    { storedTheme: "light", systemDark: true, expected: "light" },
    { storedTheme: "sepia", systemDark: true, expected: "dark" },
    { storedTheme: "sepia", systemDark: false, expected: "light" },
    { storedTheme: null, systemDark: true, storageThrows: true, expected: "dark" },
  ]) {
    const { root, window } = runThemeInit(scenario);
    assert.equal(root.dataset.theme, scenario.expected);
    assert.equal(root.classList.contains("dark"), scenario.expected === "dark");
    assert.equal(window.__LIVE_WORKBENCH_THEME__, scenario.expected);
  }
});

test("theme API 校验输入、容忍 storage 失败并兼容旧 MediaQueryList", async () => {
  const api = await loadThemeApi();
  const env = createBrowserEnv({ storedTheme: "dark", systemDark: false });
  try {
    assert.equal(api.getTheme(), "dark");
    env.storage.value = "sepia";
    assert.equal(api.getTheme(), "light");
    assert.throws(() => api.setTheme("system"), TypeError);
    assert.throws(() => api.setTheme("sepia"), TypeError);

    env.storage.value = null;
    const persistedTheme = api.setTheme("light");
    assert.equal(persistedTheme, "light");
    assert.equal(env.storage.lastSetItemKey, api.THEME_STORAGE_KEY);
    assert.equal(env.storage.lastSetItemValue, "light");
    env.storage.value = null;
    env.setStorageUnavailable(true);
    assert.doesNotThrow(() => api.setTheme("dark"));
    assert.equal(env.root.dataset.theme, "dark");

    let observed;
    const unsubscribe = api.subscribeToSystemTheme((nextTheme) => {
      observed = nextTheme;
    });
    assert.equal(env.listenerCount(), 1);
    env.setSystemDark(true);
    assert.equal(observed, "dark");
    unsubscribe();
    assert.equal(env.listenerCount(), 0);
  } finally {
    env.restoreGlobals();
  }
});

test("theme API 使用现代 MediaQueryList 并在 cleanup 后移除 listener", async () => {
  const api = await loadThemeApi();
  const env = createBrowserEnv({ mediaMode: "modern" });
  try {
    let observed;
    const unsubscribe = api.subscribeToSystemTheme((nextTheme) => {
      observed = nextTheme;
    });
    assert.equal(env.listenerCount(), 1);
    env.setSystemDark(true);
    assert.equal(observed, "dark");
    unsubscribe();
    assert.equal(env.listenerCount(), 0);
  } finally {
    env.restoreGlobals();
  }
});
test("用户选择在 storage 不可用时仍阻止系统主题覆盖", async () => {
  const api = await loadThemeApi();
  const env = createBrowserEnv({ systemDark: true });
  env.setStorageUnavailable(true);
  let harness;
  try {
    harness = createHookHarness(useTheme, api);
    const first = harness.render();
    first.setTheme("light");
    assert.equal(harness.render().theme, "light");
    assert.equal(env.listenerCount(), 1);
    harness.strictEffectCycle();
    assert.equal(env.listenerCount(), 1);
    assert.equal(harness.render().theme, "light");
    env.setSystemDark(true);
    assert.equal(harness.render().theme, "light");

    const afterToggle = harness.render();
    afterToggle.toggleTheme();
    assert.equal(harness.render().theme, "dark");
    env.setSystemDark(false);
    assert.equal(harness.render().theme, "dark");
  } finally {
    if (harness) harness.cleanup();
    env.restoreGlobals();
  }
});

test("统一工作台外壳接入主题开关并提供稳定的 skip link 主内容入口", () => {
  assert.match(layout, /import useTheme from ["']\.\.\/hooks\/useTheme["']/);
  assert.match(layout, /const \{ theme, toggleTheme \} = useTheme\(\)/);
  assert.match(layout, /<Sidebar[\s\S]*theme=\{theme\}[\s\S]*toggleTheme=\{toggleTheme\}/);
  assert.match(layout, /href="#main-content"/);
  assert.match(layout, /className=["'][^"']*skip-link/);
  assert.match(layout, /<main[^>]+id="main-content"/);
});

test("侧栏主题按钮使用 lucide 图标并满足 44px 触控与 tooltip 合同", () => {
  assert.match(sidebar, /\bSun\b/);
  assert.match(sidebar, /\bMoon\b/);
  assert.match(sidebar, /h-11 w-11/);
  assert.match(sidebar, /aria-label=\{[^}]*theme[^}]*\}/i);
  assert.match(sidebar, /title=\{[^}]*theme[^}]*\}/i);
  assert.match(sidebar, /theme,[\s\S]*toggleTheme,[\s\S]*menuButtonRef/);
  assert.match(sidebar, /onClick=\{toggleTheme\}/);
});

test("移动导航抽屉由共享 controller 管理焦点、Escape、scroll lock 和 cleanup", () => {
  assert.match(sidebar, /createDrawerInteractionController/);
  assert.match(sidebar, /controller\.setup\(\)/);
  assert.match(sidebar, /return controller\.cleanup/);
  assert.match(sidebar, /menuButtonRef/);
  assert.match(layout, /menuButtonRef/);
});

test("侧栏按视口断点选择初始状态并保存桌面 collapse 选择", () => {
  assert.match(sidebar, /from ["']\.\/sidebarState["']/);
  assert.match(sidebarStateSource, /live-workbench\.sidebar-collapsed/);
  assert.match(sidebarStateSource, /768/);
  assert.match(sidebarStateSource, /1024/);
  assert.match(sidebarStateSource, /getViewport/);
  assert.match(sidebarStateSource, /localStorage|storage/);
  assert.match(sidebarStateSource, /addEventListener\(["']resize["']/);
  assert.match(sidebarStateSource, /removeEventListener\(["']resize["']/);
  assert.match(sidebar, /md:w-16/);
  assert.match(sidebar, /w-60/);
  assert.match(sidebar, /md:hidden/);
});

test("导航 active 状态同时使用边框、背景和文字，并为 hover 提供 focus-visible 等价", () => {
  assert.match(sidebar, /isActive[\s\S]*border[^\n]*bg-[^\s]+[^\n]*text-/);
  assert.match(sidebar, /hover:bg-ed-surface-soft/);
  assert.match(sidebar, /focus-visible:/);
});

test("侧栏按运营、数据中心、分析和系统分组保留直接入口，千川数据从数据单内切换", () => {
  const sectionLabels = ["运营", "数据中心", "分析", "系统"];
  let previousSectionIndex = -1;
  for (const label of sectionLabels) {
    const index = sidebar.indexOf(`label: "${label}"`);
    assert.ok(index > previousSectionIndex, `侧栏分组顺序错误: ${label}`);
    previousSectionIndex = index;
  }

  for (const route of [
    "/schedule",
    "/streamers",
    "/live-data",
    "/qianchuan-plans",
    "/live-comparison",
    "/competitors",
    "/browser-sessions",
  ]) {
    assert.equal(
      sidebar.split(`to: "${route}"`).length - 1,
      1,
      `侧栏入口应且仅应出现一次: ${route}`
    );
  }
  assert.doesNotMatch(sidebar, /to: "\/qianchuan-data", label: "千川数据"/);
});

test("侧栏折叠状态保留可访问名称、形状选中标记和低高度滚动", () => {
  assert.match(sidebar, /aria-label=\{collapsed \? item\.label : undefined\}/);
  assert.match(sidebar, /title=\{collapsed \? item\.label : undefined\}/);
  assert.match(sidebar, /before:w-0\.5/);
  assert.match(sidebar, /overflow-y-auto/);
});

test("数据单提醒读取两个接口，侧栏只在直播数据入口显示直接提醒", () => {
  assert.match(layout, /useDailyDataAttention/);
  assert.match(layout, /dailyDataAttention=\{dailyDataAttention\}/);
  assert.match(dailyAttentionHook, /\/api\/live-data-sheets\?date=/);
  assert.match(dailyAttentionHook, /\/api\/qianchuan-data-sheets\?date=/);
  assert.match(dailyAttentionHook, /topics: DAILY_DATA_ATTENTION_TOPICS/);
  assert.match(sidebar, /attentionKey: "live"/);
  assert.doesNotMatch(sidebar, /attentionKey: "qianchuan"/);
  assert.match(sidebar, /dailyDataAttention\?\.\[item\.attentionKey\]/);
  assert.match(sidebar, /aria-label=\{itemAttention\.label\}/);
  assert.match(sidebar, /title=\{itemAttention\.label\}/);
  assert.match(sidebar, /bg-ed-danger/);
  assert.doesNotMatch(sidebar, /dailyDataAttention\?\.needsAttention/);
  assert.doesNotMatch(layout, /dailyDataAttention\.needsAttention/);
});


function createFakeEventTarget() {
  const listeners = new Map();

  return {
    addEventListener(type, listener) {
      const bucket = listeners.get(type) || new Set();
      bucket.add(listener);
      listeners.set(type, bucket);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) || []) listener(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

function createFakeStorage({ throws = false, initialValue = null } = {}) {
  let value = initialValue;
  return {
    getItem() {
      if (throws) throw new Error("storage unavailable");
      return value;
    },
    setItem(_key, nextValue) {
      if (throws) throw new Error("storage unavailable");
      value = nextValue;
    },
    get value() {
      return value;
    },
  };
}

function createFakeDrawerBrowser({ width = 375, overflow = "auto" } = {}) {
  const windowTarget = createFakeEventTarget();
  const documentTarget = createFakeEventTarget();
  const firstFocusable = {
    focusCount: 0,
    focus() {
      this.focusCount += 1;
    },
  };

  return {
    window: Object.assign(windowTarget, {
      innerWidth: width,
      localStorage: createFakeStorage(),
    }),
    document: Object.assign(documentTarget, {
      body: { style: { overflow } },
    }),
    drawer: {
      querySelector() {
        return firstFocusable;
      },
    },
    firstFocusable,
  };
}

test("sidebarState provides executable viewport/storage behavior", async () => {
  const sidebarState = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );

  assert.equal(sidebarState.getViewport(767), "mobile");
  assert.equal(sidebarState.getViewport(768), "tablet");
  assert.equal(sidebarState.getViewport(1023), "tablet");
  assert.equal(sidebarState.getViewport(1024), "desktop");

  const storedCollapsed = createFakeStorage({ initialValue: "true" });
  assert.equal(
    sidebarState.getInitialSidebarCollapsed({
      width: 767,
      storage: storedCollapsed,
    }),
    false
  );
  assert.equal(
    sidebarState.getInitialSidebarCollapsed({
      width: 768,
      storage: storedCollapsed,
    }),
    true
  );
  assert.equal(
    sidebarState.getInitialSidebarCollapsed({
      width: 1023,
      storage: storedCollapsed,
    }),
    true
  );
  assert.equal(
    sidebarState.getInitialSidebarCollapsed({
      width: 1024,
      storage: storedCollapsed,
    }),
    true
  );

  sidebarState.saveSidebarCollapsed(storedCollapsed, false);
  assert.equal(storedCollapsed.value, "false");
  assert.doesNotThrow(() =>
    sidebarState.saveSidebarCollapsed(createFakeStorage({ throws: true }), true)
  );
  assert.equal(
    sidebarState.getInitialSidebarCollapsed({
      width: 1024,
      storage: createFakeStorage({ throws: true }),
    }),
    false
  );
});

test("drawer controller focuses mobile content, closes on Escape, and cleans up", async () => {
  const { createDrawerInteractionController } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const browser = createFakeDrawerBrowser();
  let closeCount = 0;
  let returnFocusCount = 0;
  const controller = createDrawerInteractionController({
    window: browser.window,
    document: browser.document,
    drawer: browser.drawer,
    onClose: () => {
      closeCount += 1;
    },
    returnFocus: () => {
      returnFocusCount += 1;
    },
  });

  controller.setup();
  assert.equal(browser.firstFocusable.focusCount, 1);
  assert.equal(browser.document.body.style.overflow, "hidden");
  assert.equal(browser.window.listenerCount("resize"), 1);
  assert.equal(browser.document.listenerCount("keydown"), 1);

  browser.document.dispatch("keydown", { key: "Escape" });
  assert.equal(closeCount, 1);
  assert.equal(returnFocusCount, 1);

  controller.cleanup();
  assert.equal(browser.document.body.style.overflow, "auto");
  assert.equal(browser.window.listenerCount("resize"), 0);
  assert.equal(browser.document.listenerCount("keydown"), 0);
});

test("drawer controller closes on desktop resize without focusing hidden mobile menu", async () => {
  const { createDrawerInteractionController } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const browser = createFakeDrawerBrowser();
  let closeCount = 0;
  let returnFocusCount = 0;
  const controller = createDrawerInteractionController({
    window: browser.window,
    document: browser.document,
    drawer: browser.drawer,
    onClose: () => {
      closeCount += 1;
    },
    returnFocus: () => {
      returnFocusCount += 1;
    },
  });

  controller.setup();
  browser.window.innerWidth = 768;
  browser.window.dispatch("resize");

  assert.equal(closeCount, 1);
  assert.equal(returnFocusCount, 0);
  assert.equal(browser.document.body.style.overflow, "auto");
  assert.equal(browser.window.listenerCount("resize"), 0);
  assert.equal(browser.document.listenerCount("keydown"), 0);
  controller.cleanup();
});

test("drawer controller tolerates StrictMode setup/cleanup cycles", async () => {
  const { createDrawerInteractionController } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const browser = createFakeDrawerBrowser({ overflow: "scroll" });
  const controller = createDrawerInteractionController({
    window: browser.window,
    document: browser.document,
    drawer: browser.drawer,
    onClose() {},
    returnFocus() {},
  });

  controller.setup();
  controller.cleanup();
  controller.setup();
  assert.equal(browser.window.listenerCount("resize"), 1);
  assert.equal(browser.document.listenerCount("keydown"), 1);
  assert.equal(browser.document.body.style.overflow, "hidden");

  controller.cleanup();
  controller.cleanup();
  assert.equal(browser.window.listenerCount("resize"), 0);
  assert.equal(browser.document.listenerCount("keydown"), 0);
  assert.equal(browser.document.body.style.overflow, "scroll");
});

test("Task 2 hardening keeps flex layout and semantic dark-safe tokens", () => {
  assert.match(
    sidebar,
    /"md:visible md:pointer-events-auto md:translate-x-0 md:flex"/
  );
  assert.doesNotMatch(
    sidebar,
    /"md:sticky[^"]*md:translate-x-0 md:block"/
  );
  assert.match(layout, /bg-ed-primary text-ed-background/);
  assert.match(sidebar, /bg-ed-primary text-ed-background/);
  assert.doesNotMatch(layout, /bg-ed-primary text-white/);
  assert.doesNotMatch(sidebar, /bg-ed-primary text-white/);
  assert.doesNotMatch(layout, /amber-/);
  assert.match(layout, /border-ed-warning/);
  assert.match(layout, /bg-ed-warning-soft/);
  assert.match(layout, /text-ed-warning/);
  assert.match(sidebar, /from ["']\.\/sidebarState["']/);
});


function createFocusableDrawerBrowser() {
  const browser = createFakeDrawerBrowser();
  browser.document.activeElement = null;
  const focusables = Array.from({ length: 3 }, (_, index) => ({
    focusCount: 0,
    index,
    focus() {
      this.focusCount += 1;
      browser.document.activeElement = this;
    },
  }));
  browser.drawer.querySelector = () => focusables[0];
  browser.drawer.querySelectorAll = () => focusables;
  return { ...browser, focusables };
}

test("drawer controller traps Tab and Shift+Tab within actual focusable elements", async () => {
  const { createDrawerInteractionController } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const browser = createFocusableDrawerBrowser();
  const controller = createDrawerInteractionController({
    window: browser.window,
    document: browser.document,
    drawer: browser.drawer,
    onClose() {},
    returnFocus() {},
  });

  controller.setup();
  assert.equal(browser.document.activeElement, browser.focusables[0]);

  browser.document.activeElement = browser.focusables[2];
  const forwardEvent = {
    key: "Tab",
    shiftKey: false,
    preventDefaultCount: 0,
    preventDefault() {
      this.preventDefaultCount += 1;
    },
  };
  browser.document.dispatch("keydown", forwardEvent);
  assert.equal(browser.document.activeElement, browser.focusables[0]);
  assert.equal(forwardEvent.preventDefaultCount, 1);

  browser.document.activeElement = browser.focusables[0];
  const backwardEvent = {
    key: "Tab",
    shiftKey: true,
    preventDefaultCount: 0,
    preventDefault() {
      this.preventDefaultCount += 1;
    },
  };
  browser.document.dispatch("keydown", backwardEvent);
  assert.equal(browser.document.activeElement, browser.focusables[2]);
  assert.equal(backwardEvent.preventDefaultCount, 1);
  controller.cleanup();
});

test("drawer controller guarded close handles rapid Escape and resize only once", async () => {
  const { createDrawerInteractionController } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const browser = createFakeDrawerBrowser();
  let closeCount = 0;
  let returnFocusCount = 0;
  const controller = createDrawerInteractionController({
    window: browser.window,
    document: browser.document,
    drawer: browser.drawer,
    onClose: () => {
      closeCount += 1;
    },
    returnFocus: () => {
      returnFocusCount += 1;
    },
  });

  controller.setup();
  browser.document.dispatch("keydown", { key: "Escape" });
  browser.document.dispatch("keydown", { key: "Escape" });
  browser.window.innerWidth = 768;
  browser.window.dispatch("resize");

  assert.equal(closeCount, 1);
  assert.equal(returnFocusCount, 1);
  assert.equal(browser.window.listenerCount("resize"), 0);
  assert.equal(browser.document.listenerCount("keydown"), 0);
  assert.equal(browser.document.body.style.overflow, "auto");
  controller.cleanup();
});

test("focusMainAfterNavigation schedules focus on the current main element", async () => {
  const { focusMainAfterNavigation } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const callbacks = [];
  const main = {
    focusCount: 0,
    focus() {
      this.focusCount += 1;
    },
  };
  const browserWindow = {
    requestAnimationFrame(callback) {
      callbacks.push(callback);
    },
  };
  const browserDocument = {
    getElementById(id) {
      assert.equal(id, "main-content");
      return main;
    },
  };

  focusMainAfterNavigation({
    window: browserWindow,
    document: browserDocument,
  });
  assert.equal(main.focusCount, 0);
  assert.equal(callbacks.length, 1);
  callbacks[0]();
  assert.equal(main.focusCount, 1);
});

test("drawer closed state and navigation semantics expose stable accessibility contracts", () => {
  assert.match(
    sidebar,
    /open \? "visible pointer-events-auto translate-x-0" : "invisible pointer-events-none -translate-x-full"/
  );
  assert.match(sidebar, /md:visible md:pointer-events-auto md:translate-x-0 md:flex/);
  assert.match(sidebar, /id="workbench-sidebar"/);
  assert.match(sidebar, /role=\{open \? ["']dialog["'] : undefined\}/);
  assert.match(sidebar, /aria-modal=\{open \? ["']true["'] : undefined\}/);
  assert.match(sidebar, /const handleNavigate/);
  assert.match(sidebar, /onClick=\{handleNavigate\}/);
  assert.doesNotMatch(sidebar, /<NavLink[^>]*onClick=\{handleClose\}/);
  assert.match(sidebar, /h-\[100dvh\]/);
  assert.match(layout, /aria-expanded=\{sidebarOpen\}/);
  assert.match(layout, /aria-controls="workbench-sidebar"/);
  assert.match(sidebar, /aria-label="直播工作台"/);
});




test("navigation click helper rejects modified and non-primary clicks", async () => {
  const { shouldHandleNavigationClick } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );

  assert.equal(shouldHandleNavigationClick({ button: 0 }), true);
  for (const event of [
    { defaultPrevented: true },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    assert.equal(shouldHandleNavigationClick(event), false);
  }
});

test("navigation focus schedules only for an ordinary primary click", async () => {
  const { focusMainAfterNavigation, shouldHandleNavigationClick } = await import(
    pathToFileURL(
      path.join(dashboardDir, "src", "components", "sidebarState.js")
    ).href
  );
  const callbacks = [];
  const browserWindow = {
    requestAnimationFrame(callback) {
      callbacks.push(callback);
    },
  };
  const browserDocument = {
    getElementById() {
      return { focus() {} };
    },
  };

  for (const event of [
    { metaKey: true },
    { ctrlKey: true },
    { button: 1 },
  ]) {
    if (shouldHandleNavigationClick(event)) {
      focusMainAfterNavigation({ window: browserWindow, document: browserDocument });
    }
  }
  assert.equal(callbacks.length, 0);

  const ordinaryClick = { button: 0 };
  assert.equal(shouldHandleNavigationClick(ordinaryClick), true);
  focusMainAfterNavigation({ window: browserWindow, document: browserDocument });
  assert.equal(callbacks.length, 1);
});

test("open drawer exposes an accessible dialog name", () => {
  assert.match(sidebar, /role=\{open \? ["']dialog["'] : undefined\}/);
  assert.match(sidebar, /aria-modal=\{open \? ["']true["'] : undefined\}/);
  assert.ok(sidebar.includes("aria-label=\"\u5bfc\u822a\u83dc\u5355\""));
  assert.match(sidebar, /const handleNavigate = useCallback\(\(event\) =>/);
  assert.match(sidebar, /shouldHandleNavigationClick\(event\)/);
});
test("九个核心工作面共享语义主题且保留汇总与宽表职责", () => {
  const routeSources = [
    ["src", "views", "ScheduleView.jsx"],
    ["src", "views", "StreamersView.jsx"],
    ["src", "views", "LiveDataView.jsx"],
    ["src", "views", "QianchuanDataView.jsx"],
    ["src", "views", "QianchuanMaterialsView.jsx"],
    ["src", "comparison", "App.jsx"],
    ["src", "views", "StreamerDetailView.jsx"],
    ["src", "streamer-comparison", "StreamerComparisonPage.jsx"],
    ["src", "views", "CompetitorsView.jsx"],
    ["src", "views", "BrowserSessionsView.jsx"],
  ].map((segments) => readSource(...segments));
  const forbidden = /soft0|tracking-|rounded-xl|bg-white|text-white|(?:bg|text|border)-(?:red|emerald|green|yellow|amber|orange|blue|gray|slate)-\d+|#[0-9a-f]{3,8}/i;

  for (const source of routeSources) {
    assert.match(source, /(?:bg|text|border)-ed-/);
    assert.doesNotMatch(source, forbidden);
  }

  const summaryViews = [routeSources[9]];
  for (const source of summaryViews) {
    assert.match(source, /SummaryBoard/);
    assert.match(source, /AccountSummary/);
    assert.doesNotMatch(source, /KpiCards/);
  }

  const comparisonSurface = readSource(
    "src",
    "comparison",
    "components",
    "ComparisonAnalysisSurface.jsx"
  );
  assert.match(routeSources[5], /ProductComparisonSurface/);
  const productSurface = readSource("src", "comparison", "components", "ProductComparisonSurface.jsx");
  assert.match(productSurface, /ComparisonAnalysisSurface/);
  assert.match(productSurface, /AccountComparisonTable/);
  assert.match(productSurface, /rows.map\(accountSection\)/);
  assert.match(readSource("src", "comparison", "components", "AccountComparisonTable.jsx"), /DataTable/);
  assert.doesNotMatch(routeSources[5], /DataTable|SummaryBoard|AccountSummary/);
  assert.match(comparisonSurface, /LiveComparisonWorkspace/);
  assert.match(comparisonSurface, /SummaryBoard/);
  assert.match(comparisonSurface, /AccountSummary/);
  assert.doesNotMatch(comparisonSurface, /DataTable/);
  assert.doesNotMatch(routeSources[6], /ComparisonApp/);
  assert.match(routeSources[7], /DataTable/);

  const competitorAnalysisWorkspace = readSource(
    "src",
    "competitors",
    "analysis",
    "CompetitorAnalysisWorkspace.jsx"
  );
  const competitorAnalysisTable = readSource(
    "src",
    "competitors",
    "analysis",
    "competitorAnalysisTable.jsx"
  );
  const materialTables = readSource(
    "src",
    "qianchuan-data",
    "components",
    "QianchuanMaterialsTables.jsx"
  );
  assert.match(competitorAnalysisWorkspace, /DataTable/);
  assert.match(competitorAnalysisWorkspace, /getSubRows/);
  for (const source of [competitorAnalysisTable, materialTables]) {
    assert.match(source, /fixed: true/);
    assert.match(source, /hideable: false/);
  }
});
