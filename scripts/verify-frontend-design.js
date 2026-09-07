const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const puppeteer = require("puppeteer-core");

const ROOT = path.join(__dirname, "..");
const DASHBOARD_DIR = path.join(ROOT, "frontend", "dashboard");
const VITE_CLI = path.join(DASHBOARD_DIR, "node_modules", "vite", "bin", "vite.js");
const OUTPUT_ROOT = path.join(ROOT, "output", "frontend-design");
const THEME_STORAGE_KEY = "live-workbench.theme";

const THEMES = ["light", "dark"];
const VIEWPORTS = {
  desktop: { width: 1440, height: 1000 },
  mobile: { width: 390, height: 844 },
};
const ZOOMS = [1, 2];
const STATE_MODES = [
  "loading",
  "system-empty",
  "filter-empty",
  "first-error",
  "stale-refresh-error",
  "partial",
];

const MODULE_CASES = [
  { id: "schedule", route: "/schedule", target: "schedule" },
  { id: "streamers", route: "/streamers", target: "streamers" },
  { id: "live-data", route: "/live-data", target: "live-data" },
  {
    id: "qianchuan-data",
    route: "/qianchuan-data",
    target: "qianchuan-data",
  },
  {
    id: "qianchuan-materials",
    route: "/qianchuan-materials",
    target: "qianchuan-materials",
  },
  {
    id: "live-comparison",
    route: "/live-comparison",
    target: "comparison",
  },
  {
    id: "streamer-comparison",
    route: "/streamer-comparison?roomId=3&mode=inter&streamerIds=1%2C2&focusStreamerId=1",
    target: "streamer-comparison",
  },
  {
    id: "streamer-comparison-self",
    route: "/streamer-comparison?roomId=3&mode=self&streamerIds=1&focusStreamerId=1",
    target: "streamer-comparison",
  },
  { id: "competitors", route: "/competitors", target: "competitors" },
  {
    id: "browser-sessions",
    route: "/browser-sessions",
    target: "browser-sessions",
  },
];

const DETAIL_CASES = [
  {
    id: "streamer-detail",
    route: "/streamers/1",
    target: "streamers",
  },
  {
    id: "material-live-room-detail",
    route:
      "/qianchuan-materials/live-room?assetKey=live_room-1&tabType=live_room&roomName=" +
      encodeURIComponent("吹风机直播间") +
      "&accountName=" +
      encodeURIComponent("大号"),
    target: "qianchuan-materials",
  },
  {
    id: "material-video-detail",
    route:
      "/qianchuan-materials/material?assetKey=video-2&tabType=video&roomName=" +
      encodeURIComponent("吹风机直播间") +
      "&accountName=" +
      encodeURIComponent("大号"),
    target: "qianchuan-materials",
  },
];

const CORRECTION_CASES = [
  MODULE_CASES.find((item) => item.id === "streamers"),
  MODULE_CASES.find((item) => item.id === "qianchuan-materials"),
  MODULE_CASES.find((item) => item.id === "live-comparison"),
  MODULE_CASES.find((item) => item.id === "streamer-comparison"),
  MODULE_CASES.find((item) => item.id === "competitors"),
  MODULE_CASES.find((item) => item.id === "browser-sessions"),
];

function caseId(parts) {
  return parts.filter(Boolean).join("--").replace(/[^a-z0-9-]+/gi, "-");
}

function visualCase(routeCase, options) {
  const zoomLabel = options.zoom === 2 ? "zoom-200" : "zoom-100";
  return {
    ...routeCase,
    ...options,
    id: caseId([
      routeCase.id,
      options.mode,
      options.theme,
      options.viewport,
      zoomLabel,
    ]),
  };
}

function buildSuccessCases() {
  return MODULE_CASES.flatMap((routeCase) =>
    THEMES.flatMap((theme) =>
      Object.keys(VIEWPORTS).flatMap((viewport) =>
        ZOOMS.map((zoom) =>
          visualCase(routeCase, {
            kind: "success-matrix",
            mode: "success",
            theme,
            viewport,
            zoom,
          })
        )
      )
    )
  );
}

function buildDetailCases() {
  return DETAIL_CASES.flatMap((routeCase) =>
    THEMES.flatMap((theme) =>
      Object.keys(VIEWPORTS).map((viewport) =>
        visualCase(routeCase, {
          kind: "detail-smoke",
          mode: "success",
          theme,
          viewport,
          zoom: 1,
        })
      )
    )
  );
}

function buildStateCases() {
  return CORRECTION_CASES.flatMap((routeCase, routeIndex) =>
    STATE_MODES.map((mode, modeIndex) =>
      visualCase(routeCase, {
        kind: "state-scenario",
        mode,
        theme: modeIndex % 2 === 0 ? "light" : "dark",
        viewport: routeIndex % 2 === 0 ? "desktop" : "mobile",
        zoom: 1,
      })
    )
  );
}

function buildComparisonChainsEmptyCases() {
  const comparisonCase = MODULE_CASES.find((item) => item.target === "comparison");
  return [
    visualCase(comparisonCase, {
      kind: "comparison-chains-empty",
      mode: "comparison-chains-empty",
      theme: "light",
      viewport: "desktop",
      zoom: 1,
    }),
  ];
}

function buildComparisonCustomPeriodCases() {
  const comparisonCase = MODULE_CASES.find((item) => item.target === "comparison");
  const customPeriodCase = {
    ...comparisonCase,
    id: "live-comparison-custom-period",
    route: "/live-comparison?roomId=1&dateRangeType=custom&startDate=2026-08-16&endDate=2026-08-22",
  };
  return THEMES.flatMap((theme) =>
    Object.keys(VIEWPORTS).map((viewport) =>
      visualCase(customPeriodCase, {
        kind: "comparison-custom-period",
        mode: "success",
        theme,
        viewport,
        zoom: 1,
      })
    )
  );
}

function buildStreamerAvailabilityCases() {
  const streamerCase = MODULE_CASES.find((item) => item.id === "streamer-comparison");
  return ["streamer-availability-race", "streamer-availability-error"].map((mode) =>
    visualCase(streamerCase, {
      kind: "streamer-availability",
      mode,
      theme: "light",
      viewport: "desktop",
      zoom: 1,
    })
  );
}

function buildStreamerCurrentOnlyCases() {
  const streamerCase = MODULE_CASES.find((item) => item.id === "streamer-comparison-self");
  return [visualCase(streamerCase, {
    kind: "streamer-current-only",
    mode: "streamer-current-only",
    theme: "light",
    viewport: "desktop",
    zoom: 1,
  })];
}

function buildSmokeCases() {
  const variants = [
    { theme: "light", viewport: "desktop" },
    { theme: "dark", viewport: "mobile" },
  ];
  return [
    ...[...MODULE_CASES, ...DETAIL_CASES].flatMap((routeCase) =>
    variants.map((variant) =>
      visualCase(routeCase, {
        kind: "daily-smoke",
        mode: "success",
        ...variant,
        zoom: 1,
      })
    )),
    ...buildComparisonChainsEmptyCases(),
    ...buildComparisonCustomPeriodCases().filter(
      (item) => item.theme === "light" && item.viewport === "desktop"
    ),
    ...buildStreamerAvailabilityCases(),
    ...buildStreamerCurrentOnlyCases(),
  ];
}

function parseMode(argv = process.argv.slice(2)) {
  if (argv.includes("--full")) return "full";
  if (argv.includes("--smoke")) return "smoke";
  return "smoke";
}

function buildCases(mode) {
  if (mode === "full") {
    return [
      ...buildSuccessCases(),
      ...buildDetailCases(),
      ...buildStateCases(),
      ...buildComparisonChainsEmptyCases(),
      ...buildComparisonCustomPeriodCases(),
      ...buildStreamerAvailabilityCases(),
      ...buildStreamerCurrentOnlyCases(),
    ];
  }
  return buildSmokeCases();
}

function applyCaseWindow(cases) {
  const offset = Number.parseInt(
    process.env.FRONTEND_DESIGN_CASE_OFFSET || "0",
    10
  );
  const limit = Number.parseInt(
    process.env.FRONTEND_DESIGN_CASE_LIMIT || "0",
    10
  );
  const safeOffset = Number.isFinite(offset) && offset > 0 ? offset : 0;

  if (!Number.isFinite(limit) || limit <= 0) {
    return cases.slice(safeOffset);
  }

  return cases.slice(safeOffset, safeOffset + limit);
}

function resolveAuditViewport(viewport, zoom = 1) {
  const scale = zoom === 2 ? 2 : 1;
  return {
    width: Math.max(320, Math.floor(viewport.width / scale)),
    height: Math.max(320, Math.floor(viewport.height / scale)),
    deviceScaleFactor: scale,
  };
}

function npmExecutable() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function childProcessOptions(options = {}) {
  return {
    cwd: options.cwd || ROOT,
    env: process.env,
    stdio: options.stdio || "inherit",
    shell: options.shell ?? process.platform === "win32",
    windowsHide: true,
  };
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, childProcessOptions(options));
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `${command} ${args.join(" ")} failed with ${
            signal ? `signal ${signal}` : `code ${code}`
          }`
        )
      );
    });
  });
}

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

function requestStatus(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode || 0);
    });
    request.setTimeout(2_000, () => request.destroy(new Error("timeout")));
    request.once("error", reject);
  });
}

async function waitForPreview(url, timeoutMs = 20_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      if ((await requestStatus(url)) === 200) return;
    } catch {
      // Preview startup is expected to refuse connections briefly.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview did not become ready within ${timeoutMs}ms`);
}

async function startPreview(outDir) {
  const port = await getAvailablePort();
  const logs = [];
  const child = spawn(
    process.execPath,
    [
      VITE_CLI,
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
      "--outDir",
      outDir,
    ],
    childProcessOptions({
      cwd: DASHBOARD_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    })
  );
  child.stdout.on("data", (chunk) => logs.push(String(chunk)));
  child.stderr.on("data", (chunk) => logs.push(String(chunk)));

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForPreview(baseUrl);
    return { child, baseUrl, logs };
  } catch (error) {
    await stopPreview(child);
    error.message += `\n${logs.join("")}`;
    throw error;
  }
}

function waitForExit(child, timeoutMs) {
  if (!child || child.exitCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

function removeBundleDirectory(bundleDir) {
  const relative = path.relative(OUTPUT_ROOT, bundleDir);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to remove bundle outside output root: ${bundleDir}`);
  }
  fs.rmSync(bundleDir, { recursive: true, force: true });
}

async function stopPreview(child) {
  if (!child || child.exitCode !== null) return;

  child.kill("SIGTERM");
  if (await waitForExit(child, 2_000)) return;

  if (process.platform === "win32" && Number.isInteger(child.pid)) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    child.kill("SIGKILL");
  }
  await waitForExit(child, 2_000);
}

function browserCandidates() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    path.join(
      process.env.PROGRAMFILES || "C:\\Program Files",
      "Google",
      "Chrome",
      "Application",
      "chrome.exe"
    ),
    path.join(
      process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)",
      "Google",
      "Chrome",
      "Application",
      "chrome.exe"
    ),
    path.join(
      process.env.LOCALAPPDATA || "",
      "Google",
      "Chrome",
      "Application",
      "chrome.exe"
    ),
    path.join(
      process.env.PROGRAMFILES || "C:\\Program Files",
      "Microsoft",
      "Edge",
      "Application",
      "msedge.exe"
    ),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);

  if (process.platform === "win32") {
    const playwrightRoot = path.join(
      process.env.LOCALAPPDATA || "",
      "ms-playwright"
    );
    if (fs.existsSync(playwrightRoot)) {
      for (const directory of fs.readdirSync(playwrightRoot).sort().reverse()) {
        candidates.push(
          path.join(
            playwrightRoot,
            directory,
            "chrome-win64",
            "chrome.exe"
          ),
          path.join(
            playwrightRoot,
            directory,
            "chrome-headless-shell-win64",
            "chrome-headless-shell.exe"
          )
        );
      }
    }
  }
  return [...new Set(candidates)];
}

function findBrowserExecutable() {
  const executable = browserCandidates().find((candidate) =>
    fs.existsSync(candidate)
  );
  if (!executable) {
    throw new Error(
      "Chrome/Edge executable not found. Set CHROME_PATH before running the visual gate."
    );
  }
  return executable;
}

async function closeBrowser(browser) {
  if (!browser) return;
  try {
    await browser.close();
  } catch {
    // Cleanup must continue even if Chromium already exited.
  }
}

function safeTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function makeOutputDirectory(mode) {
  const directory = path.join(
    OUTPUT_ROOT,
    `${mode}-${safeTimestamp()}`
  );
  fs.mkdirSync(path.join(directory, "screens"), { recursive: true });
  return directory;
}

function buildCaseUrl(baseUrl, item) {
  const query = new URLSearchParams({
    demoTarget: item.target || "all",
    demoState: item.mode || "success",
  });
  if (item.mode === "loading") query.set("demoDelay", "5000");
  return `${baseUrl}/?${query.toString()}#${item.route}`;
}

function allowHttpFailure(url) {
  try {
    const pathname = new URL(url).pathname;
    return (
      pathname === "/api/events" ||
      /^\/api\/snapshots\/[^/]+\/image$/.test(pathname)
    );
  } catch {
    return false;
  }
}

async function waitForPageState(page, item) {
  await page.waitForSelector("main h1", { timeout: 15_000 });
  if (item.mode === "loading") {
    await new Promise((resolve) => setTimeout(resolve, 350));
    return;
  }
  const waitMs = item.id.startsWith("qianchuan-materials") ? 1_800 : 1_100;
  await new Promise((resolve) => setTimeout(resolve, waitMs));

  if (item.mode === "stale-refresh-error") {
    const clicked = await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find((node) =>
        node.textContent?.trim().startsWith("刷新")
      );
      if (!button || button.disabled) return false;
      button.click();
      return true;
    });
    if (!clicked) throw new Error("stale scenario could not find refresh button");
    await new Promise((resolve) => setTimeout(resolve, 1_200));
  }
}

async function collectPageAudit(page) {
  return page.evaluate(() => {
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const main = document.querySelector("main");
    const heading = main?.querySelector("h1");
    const headingRect = heading?.getBoundingClientRect();
    const surfaces = main
      ? [...main.querySelectorAll("*")]
          .filter(visible)
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const hasContent =
              Boolean(element.textContent?.trim()) ||
              element.matches(
                "img, canvas, svg, table, [role='region'], [aria-busy='true'], [role='progressbar'], .animate-pulse"
              );
            return (
              hasContent &&
              rect.width >= Math.min(240, window.innerWidth * 0.55) &&
              rect.height >= 48 &&
              rect.top >= (headingRect?.bottom || 0) - 2
            );
          })
          .sort(
            (left, right) =>
              left.getBoundingClientRect().top - right.getBoundingClientRect().top
          )
      : [];
    const firstSurfaceRect = surfaces[0]?.getBoundingClientRect();
    const bannedColors = new Set([
      "rgb(59, 130, 246)",
      "rgb(37, 99, 235)",
      "rgb(29, 78, 216)",
      "rgb(96, 165, 250)",
    ]);
    const interactive = [
      ...document.querySelectorAll(
        "button, a, input, select, textarea, [role='button'], [role='tab']"
      ),
    ].filter(visible);
    const blueLeaks = interactive.flatMap((element) => {
      const style = getComputedStyle(element);
      const colors = [
        style.color,
        style.backgroundColor,
        style.borderTopColor,
        style.outlineColor,
      ];
      if (!colors.some((color) => bannedColors.has(color))) return [];
      return [
        {
          tag: element.tagName.toLowerCase(),
          text: element.textContent?.trim().slice(0, 60) || "",
          colors,
        },
      ];
    });
    const clippedControls = [
      ...document.querySelectorAll("button, label, legend, h1, h2, h3"),
    ]
      .filter(visible)
      .filter((element) => {
        const style = getComputedStyle(element);
        if (["auto", "scroll", "hidden", "clip"].includes(style.overflowX)) {
          return false;
        }
        return element.scrollWidth > element.clientWidth + 2;
      })
      .slice(0, 10)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: element.textContent?.trim().slice(0, 80) || "",
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));

    return {
      title: document.title,
      heading: heading?.textContent?.trim() || "",
      headingY: Math.round(headingRect?.top ?? -1),
      firstSurfaceY: Math.round(firstSurfaceRect?.top ?? -1),
      theme: document.documentElement.dataset.theme || "",
      bodyScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      blueLeaks,
      clippedControls,
    };
  });
}

async function collectZoomAudit(page) {
  return page.evaluate(() => ({
    bodyScrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
}

function auditFailures(item, audit, zoomAudit, runtime) {
  const failures = [];
  if (!audit.heading) failures.push("missing page h1");
  if (audit.theme !== item.theme) {
    failures.push(`theme mismatch: expected ${item.theme}, received ${audit.theme}`);
  }
  if (audit.firstSurfaceY < 0) failures.push("missing primary surface");
  if (item.target !== "competitors" && item.zoom === 1 && audit.firstSurfaceY > 360) {
    failures.push(`primary surface starts at y=${audit.firstSurfaceY}px`);
  }
  if (
    item.zoom === 1 &&
    audit.bodyScrollWidth > audit.viewportWidth + 2
  ) {
    failures.push(
      `page overflow ${audit.bodyScrollWidth}px > ${audit.viewportWidth}px`
    );
  }
  if (
    item.zoom === 2 &&
    zoomAudit.bodyScrollWidth > zoomAudit.viewportWidth + 2
  ) {
    failures.push(
      `zoom overflow ${zoomAudit.bodyScrollWidth}px > ${zoomAudit.viewportWidth}px`
    );
  }
  if (audit.blueLeaks.length) {
    failures.push(`default blue leak on ${audit.blueLeaks.length} controls`);
  }
  if (audit.clippedControls.length) {
    failures.push(`clipped text on ${audit.clippedControls.length} controls`);
  }
  if (!runtime.keyboardFocus) failures.push("keyboard focus did not enter page");
  if (runtime.pageErrors.length) {
    failures.push(`page errors: ${runtime.pageErrors.join(" | ")}`);
  }
  if (runtime.consoleErrors.length) {
    failures.push(`console errors: ${runtime.consoleErrors.join(" | ")}`);
  }
  if (runtime.httpFailures.length) {
    failures.push(`HTTP failures: ${runtime.httpFailures.join(" | ")}`);
  }
  if (runtime.workbenchFailures.length) {
    failures.push(`data-sheet interaction: ${runtime.workbenchFailures.join(" | ")}`);
  }
  return failures;
}

async function exerciseDataSheetWorkbench(page, item) {
  if (
    item.mode !== "success" ||
    !["live-data", "qianchuan-data"].includes(item.target)
  ) {
    return null;
  }
  const switched = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (node) => node.textContent?.trim() === "周视图"
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!switched) throw new Error("could not switch data sheet to week view");
  await page.waitForSelector('section[aria-label*="周视图"]', { timeout: 8_000 });
  const weekAudit = await page.evaluate(() => ({
    bodyScrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    mobileDaySections: document.querySelectorAll('section[aria-label*="周视图"] .md\\:hidden > section').length,
  }));
  const returned = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (node) => node.textContent?.trim() === "日视图"
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!returned) throw new Error("could not return data sheet to day view");
  await page.waitForFunction(
    () => [...document.querySelectorAll("button")].some(
      (node) => node.textContent?.trim() === "周视图"
    ),
    { timeout: 8_000 }
  );
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  });
  return { weekAudit };
}

async function exerciseComparisonWorkspace(page, item) {
  if (
    item.target !== "comparison"
    || !["success", "comparison-chains-empty"].includes(item.mode)
  ) {
    return null;
  }

  await page.waitForSelector('tr[data-row-key]', { timeout: 8_000 });
  const initialAccount = await page.evaluate(() => ({
    periodVisible: Boolean(document.querySelector(".comparison-period-summary .comparison-summary-card")),
    fullMetricsVisible: Boolean(document.querySelector(".comparison-full-metrics")),
    defaultAccountName: document.querySelector(".comparison-period-summary .comparison-summary-card-head > :first-child")?.textContent?.trim() || "",
    announcement: document.querySelector(".comparison-account-selection-status")?.textContent?.trim() || "",
    matrixPrimaryCount: document.querySelectorAll(".comparison-period-summary .comparison-summary-primary-metric").length,
    legacyPrimaryCount: document.querySelectorAll(".comparison-period-summary .comparison-summary-primary").length,
    matrixMetricCount: document.querySelectorAll(".comparison-period-summary .comparison-summary-metric-tile").length,
  }));
  if (!initialAccount.periodVisible || !initialAccount.fullMetricsVisible || !initialAccount.defaultAccountName || initialAccount.announcement
    || initialAccount.matrixPrimaryCount !== 1 || initialAccount.legacyPrimaryCount !== 0 || initialAccount.matrixMetricCount < 7) {
    throw new Error("comparison did not show the default account period before row activation");
  }
  const beforeAccountActivation = await page.evaluate(() => {
    const panel = document.querySelector(".comparison-panel");
    panel?.scrollIntoView({ block: "start", behavior: "instant" });
    return document.querySelector(".comparison-period-summary")?.getBoundingClientRect().top ?? null;
  });
  const activatedAccount = await page.evaluate(() => {
    const row = document.querySelector('tr[data-row-key]');
    if (!row) return false;
    row.click();
    return true;
  });
  if (!activatedAccount) throw new Error("could not activate comparison account row");
  await page.waitForFunction(
    () => document.body.textContent?.includes("完整指标")
      && document.querySelector(".comparison-account-selection-status")?.textContent?.includes("周期表现已更新"),
    { timeout: 8_000 }
  );
  const afterAccountActivation = await page.evaluate(() => ({
    periodTop: document.querySelector(".comparison-period-summary")?.getBoundingClientRect().top ?? null,
    announcement: document.querySelector(".comparison-account-selection-status")?.textContent?.trim() || "",
  }));
  if (beforeAccountActivation === null || afterAccountActivation.periodTop === null
    || Math.abs(afterAccountActivation.periodTop - beforeAccountActivation) > 2) {
    throw new Error("comparison account activation changed page scroll before explicit period action");
  }
  const viewedPeriod = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (node) => node.textContent?.trim() === "查看周期表现"
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!viewedPeriod) throw new Error("could not activate comparison period action");
  await page.waitForFunction(
    () => document.activeElement?.id === "comparison-period-summary",
    { timeout: 8_000 }
  );
  await page.waitForFunction(
    () => {
      const target = document.querySelector("#comparison-period-summary");
      const top = target?.getBoundingClientRect().top;
      return document.activeElement === target && Number.isFinite(top) && top >= 0 && top <= 96;
    },
    { timeout: 8_000 }
  );
  const periodAction = await page.evaluate(() => ({
    periodTop: document.querySelector("#comparison-period-summary")?.getBoundingClientRect().top ?? null,
    focusedPeriod: document.activeElement?.id === "comparison-period-summary",
  }));
  if (!periodAction.focusedPeriod || periodAction.periodTop === null || periodAction.periodTop > 96) {
    throw new Error("comparison period action did not scroll and focus the period summary");
  }

  if (item.kind === "comparison-custom-period") {
    const params = new URL(item.route, "http://demo.local").searchParams;
    const startDate = params.get("startDate");
    const endDate = params.get("endDate");
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    const days = Math.floor((end - start) / 86_400_000) + 1;
    const baselineStart = new Date(start);
    const baselineEnd = new Date(end);
    baselineStart.setUTCDate(baselineStart.getUTCDate() - days);
    baselineEnd.setUTCDate(baselineEnd.getUTCDate() - days);
    const format = (date) => date.toISOString().slice(0, 10).replace(/-/g, "/");
    const expectedCurrent = `${format(start)} — ${format(end)}`;
    const expectedBaseline = `${format(baselineStart)} — ${format(baselineEnd)}`;
    const scopeText = await page.$eval(
      ".comparison-period-summary .comparison-summary-scope",
      (scope) => scope.textContent?.replace(/\s+/g, " ").trim() || ""
    );
    if (!scopeText.includes(expectedCurrent) || !scopeText.includes(expectedBaseline)) {
      throw new Error("comparison custom period did not render the requested and equal-length baseline ranges");
    }
  }

  if (item.mode === "comparison-chains-empty") {
    await page.waitForSelector(".comparison-account-empty", { timeout: 8_000 });
    return page.evaluate(() => {
      document.querySelector(".comparison-page")?.scrollIntoView({ block: "start", behavior: "instant" });
      return {
      kind: "chains-empty",
      defaultAccountVisible: true,
      accountSummaryVisible: document.body.textContent?.includes("完整指标") || false,
      accountActivationPreservedScroll: true,
      periodActionFocused: true,
      chainEmptyVisible: Boolean(document.querySelector(".comparison-account-empty")),
      chainListboxCount: document.querySelectorAll('[role="listbox"]').length,
      chainDetailsVisible: document.body.textContent?.includes("单场数据")
        || document.body.textContent?.includes("链内主播时段对比"),
      };
    });
  }

  if (item.mode !== "success") return null;

  const selectedAccountMetricTab = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll(".comparison-account-metric-tabs button")];
    const next = buttons.find((button) => !button.classList.contains("is-active"));
    if (!next) return "";
    next.click();
    return next.textContent?.trim() || "";
  });
  if (!selectedAccountMetricTab) throw new Error("could not switch account metric tab");
  await page.waitForFunction(
    (label) => [...document.querySelectorAll(".comparison-account-metric-tabs button")].some(
      (button) => button.classList.contains("is-active") && button.textContent?.trim() === label
    ),
    { timeout: 8_000 },
    selectedAccountMetricTab
  );
  await page.waitForSelector('[role="listbox"] [role="option"]', { timeout: 8_000 });
  const activatedChain = await page.evaluate(() => {
    const option = document.querySelector('[role="listbox"] [role="option"]');
    if (!option) return false;
    option.click();
    return true;
  });
  if (!activatedChain) throw new Error("could not activate comparison chain");
  await page.waitForFunction(
    () => document.body.textContent?.includes("单场数据 ·"),
    { timeout: 8_000 }
  );
  const selectedChainCount = await page.$$eval(
    '[role="listbox"] [role="option"][aria-selected="true"]',
    (options) => options.length
  );
  const metricTabsRemainIsolated = await page.evaluate((accountLabel) => {
    const chainButtons = [...document.querySelectorAll(".comparison-field-tabs button")];
    const nextChainButton = chainButtons.find((button) => !button.classList.contains("is-active"));
    if (!nextChainButton) return false;
    nextChainButton.click();
    const activeAccount = [...document.querySelectorAll(".comparison-account-metric-tabs button")].find(
      (button) => button.classList.contains("is-active")
    );
    return activeAccount?.textContent?.trim() === accountLabel;
  }, selectedAccountMetricTab);
  if (!metricTabsRemainIsolated) throw new Error("account and chain metric tabs are not isolated");

  const switchedToMatrix = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find(
      (node) => node.textContent?.trim() === "矩阵"
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!switchedToMatrix) throw new Error("could not switch comparison chain view to matrix");
  await page.waitForSelector('[aria-label="按日期和账号排列的连续直播链矩阵"]', { timeout: 8_000 });

  const audit = await page.evaluate(() => ({
    defaultAccountVisible: Boolean(document.querySelector(".comparison-period-summary .comparison-summary-card")),
    accountSummaryVisible: document.body.textContent?.includes("完整指标") || false,
    matrixVisible: Boolean(document.querySelector('[aria-label="按日期和账号排列的连续直播链矩阵"]')),
    metricTabsRemainIsolated: [...document.querySelectorAll(".comparison-account-metric-tabs button")].some(
      (button) => button.classList.contains("is-active") && button.textContent?.trim()
    ),
  }));
  await page.evaluate(() => document.querySelector(".comparison-page")?.scrollIntoView({ block: "start", behavior: "instant" }));
  return {
    ...audit,
    selectedChainCount,
    accountActivationPreservedScroll: true,
    periodActionFocused: true,
  };
}

async function demoStreamerRequests(page) {
  return page.evaluate(() => window.__LIVE_WORKBENCH_DEMO__?.getRequests?.() || []);
}

async function exerciseStreamerAvailability(page, item) {
  const sourceSelector = '[role="radiogroup"][aria-label="数据来源"] [role="radio"]';
  if (item.mode === "streamer-availability-race") {
    await new Promise((resolve) => setTimeout(resolve, 420));
    await page.evaluate((selector) => {
      [...document.querySelectorAll(selector)].find((node) => node.textContent?.trim() === "千川数据")?.click();
    }, sourceSelector);
    await page.waitForFunction((selector) => [...document.querySelectorAll(selector)].some(
      (node) => node.textContent?.trim() === "千川数据" && node.getAttribute("aria-checked") === "true"
    ), { timeout: 8_000 }, sourceSelector);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const audit = await page.evaluate(() => ({
      qianchuanActive: [...document.querySelectorAll('[role="radiogroup"][aria-label="数据来源"] [role="radio"]')]
        .some((node) => node.textContent?.trim() === "千川数据" && node.getAttribute("aria-checked") === "true"),
      unavailableVisible: document.body.textContent?.includes("证据待补录：missing_source") || false,
    }));
    const requests = await demoStreamerRequests(page);
    const availabilityRequests = requests.filter((request) => request.path.includes("/api/streamer-comparison/availability"));
    if (!audit.qianchuanActive || !audit.unavailableVisible || availabilityRequests.length < 2) {
      throw new Error("streamer availability race did not retain the newest scope");
    }
    return { kind: "availability-race", availabilityRequestCount: availabilityRequests.length, ...audit };
  }

  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(
    (node) => node.textContent?.trim() === "重试可用性"
  ), { timeout: 8_000 });
  await page.evaluate(() => [...document.querySelectorAll("button")].find(
    (node) => node.textContent?.trim() === "重试可用性"
  )?.click());
  await page.waitForFunction(() => document.body.textContent?.includes("已确认 2 场"), { timeout: 8_000 });
  const requests = await demoStreamerRequests(page);
  return {
    kind: "availability-retry",
    availabilityRequestCount: requests.filter((request) => request.path.includes("/api/streamer-comparison/availability")).length,
  };
}

async function exerciseStreamerComparison(page, item, outputDir, overviewRequests) {
  if (item.target !== "streamer-comparison") return null;
  if (item.mode === "streamer-availability-race" || item.mode === "streamer-availability-error") {
    return exerciseStreamerAvailability(page, item);
  }
  const currentOnly = item.mode === "streamer-current-only";
  if (item.mode !== "success" && !currentOnly) return null;
  await page.waitForSelector('section[aria-label="分析维度"]', { timeout: 8_000 });
  const availabilitySuccessText = currentOnly
    ? "上期暂无已确认场次（可查看当前）"
    : item.id.includes("self") ? "当前 2 场 · 上期 2 场" : "已确认 2 场";
  await page.waitForFunction((expected) => document.body.textContent?.includes(expected), { timeout: 8_000 }, availabilitySuccessText);
  if (currentOnly) {
    await page.waitForFunction(() => document.body.textContent?.includes("以下仅展示当前范围数据。"), { timeout: 8_000 });
  }
  const initialRequests = await demoStreamerRequests(page);
  const initialRequestCount = initialRequests.filter((request) => request.path.includes("/api/streamer-comparison/overview")).length;
  const initialAvailabilityRequestCount = initialRequests.filter((request) => request.path.includes("/api/streamer-comparison/availability")).length;
  const radioCount = await page.$$eval('[role="radiogroup"] [role="radio"]', (radios) => radios.length);
  if (radioCount < 4) throw new Error("streamer comparison mode and source must expose radio semantics");
  const overviewLabel = await page.evaluate(() =>
    ["主播总览", "个人总览"].find((label) =>
      [...document.querySelectorAll('[role="tab"]')].some(
        (node) => node.textContent?.trim() === label
      )
    )
  );
  if (!overviewLabel) throw new Error("streamer comparison overview tab is missing");
  const dimensions = [overviewLabel, "按账号", "按场次", "按时段"];
  const screenshots = [];
  const tableAudits = [];
  for (const label of dimensions) {
    const clicked = await page.evaluate((expected) => {
      const button = [...document.querySelectorAll('[role="tab"]')].find(
        (node) => node.textContent?.trim() === expected
      );
      if (!button || button.getAttribute("aria-selected") === "true") return Boolean(button);
      button.click();
      return true;
    }, label);
    if (!clicked) throw new Error(`could not switch streamer comparison dimension: ${label}`);
    await page.waitForFunction(
      (expected) => [...document.querySelectorAll('[role="tab"]')].some(
        (node) => node.textContent?.trim() === expected && node.getAttribute("aria-selected") === "true"
      ),
      { timeout: 8_000 },
      label
    );
    await new Promise((resolve) => setTimeout(resolve, 180));
    const tableAudit = await page.evaluate(async (currentOnly) => {
      const scroller = document.querySelector('[data-table-scroll-area="root"]');
      if (!scroller) return { present: false };
      const table = scroller.querySelector("table");
      const headerCells = table ? [...table.querySelectorAll("thead tr:last-child th")] : [];
      const firstDataCells = table?.tBodies?.[0]?.rows?.[0]
        ? [...table.tBodies[0].rows[0].cells]
        : [];
      const columnGeometryAligned = headerCells.length > 0
        && headerCells.length === firstDataCells.length
        && headerCells.every((header, index) => {
          const bodyCell = firstDataCells[index];
          const headerRect = header.getBoundingClientRect();
          const bodyRect = bodyCell.getBoundingClientRect();
          return Math.abs(headerRect.left - bodyRect.left) <= 1
            && Math.abs(headerRect.width - bodyRect.width) <= 1;
        });
      const comparisonSubheadersAligned = headerCells.every((header, index) => {
        const layout = header.dataset.comparisonLayout;
        if (!layout) return true;
        const expectedCount = layout === "comparison" ? 4 : 2;
        return header.querySelectorAll("[data-comparison-subheader]").length === expectedCount
          && firstDataCells[index]?.dataset.comparisonLayout === layout;
      });
      const currentOnlyLayout = !currentOnly || !table.querySelector("[data-comparison-layout]");
      scroller.scrollIntoView({ block: "center" });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const fixedHeader = [...scroller.querySelectorAll("thead tr:last-child th")]
        .find((node) => getComputedStyle(node).position === "sticky");
      const scrollable = scroller.scrollWidth > scroller.clientWidth;
      const previousScrollLeft = scroller.scrollLeft;
      if (scrollable) scroller.scrollLeft = Math.min(180, scroller.scrollWidth - scroller.clientWidth);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const containerRect = scroller.getBoundingClientRect();
      const fixedRect = fixedHeader?.getBoundingClientRect();
      const fixedLeftRetained = Boolean(fixedRect)
        && Math.abs(fixedRect.left - containerRect.left) <= 2;
      scroller.scrollLeft = previousScrollLeft;
      return {
        present: true,
        scrollable,
        fixedHeaderPresent: Boolean(fixedHeader),
        fixedLeftRetained,
        columnGeometryAligned,
        comparisonSubheadersAligned,
        currentOnlyLayout,
      };
    }, currentOnly);
    if (!tableAudit.present || !tableAudit.scrollable || !tableAudit.fixedHeaderPresent || !tableAudit.fixedLeftRetained || !tableAudit.columnGeometryAligned || !tableAudit.comparisonSubheadersAligned || !tableAudit.currentOnlyLayout) {
      throw new Error(`streamer comparison table lost horizontal or fixed-column behavior: ${JSON.stringify(tableAudit)}`);
    }
    tableAudits.push(tableAudit);
    const screenshot = path.join("screens", `${item.id}--streamer-${dimensions.indexOf(label) + 1}.png`);
    await page.screenshot({
      path: path.join(outputDir, screenshot),
      type: "png",
      fullPage: true,
    });
    screenshots.push(screenshot.replace(/\\/g, "/"));
  }
  const afterDimensions = await demoStreamerRequests(page);
  const finalRequestCount = afterDimensions.filter((request) => request.path.includes("/api/streamer-comparison/overview")).length;
  const finalAvailabilityRequestCount = afterDimensions.filter((request) => request.path.includes("/api/streamer-comparison/availability")).length;
  if (finalRequestCount !== initialRequestCount || finalAvailabilityRequestCount !== initialAvailabilityRequestCount) {
    throw new Error(
      "streamer comparison dimension switch issued an extra overview or availability request"
    );
  }
  let chooserAudit = null;
  let focusReturned = null;
  if (!item.id.includes("self") && !currentOnly) {
    const historyAudit = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('section[aria-label="分析维度"] [role="tab"]')];
      tabs.find((node) => node.textContent?.trim() === "按场次")?.click();
      return true;
    });
    if (!historyAudit) throw new Error("could not switch to streamer session history");
    const sessionSection = 'section[aria-labelledby*=".session."]';
    await page.waitForSelector(`${sessionSection} tr[data-row-key]`, { timeout: 8_000 });
    const evidenceCounts = await page.$eval(sessionSection, (section) => {
      const headers = [...section.querySelectorAll("thead tr:last-child th")];
      const countColumn = headers.findIndex((node) => node.textContent.trim() === "数据单");
      if (countColumn < 0) throw new Error("streamer history data sheet count column is missing");
      return [...section.querySelectorAll("tr[data-row-key]")].map(
        (row) => Number.parseInt(row.cells[countColumn]?.textContent, 10)
      );
    });
    const mixedIndex = evidenceCounts.findIndex((count) => count > 1);
    if (!evidenceCounts.includes(1) || mixedIndex < 0) {
      throw new Error("streamer history demo is missing direct and mixed evidence rows");
    }
    // Select by evidence count, not row order: a single-sheet row navigates directly.
    const rows = await page.$$(`${sessionSection} tr[data-row-key]`);
    await rows[mixedIndex].click();
    await page.waitForSelector('[role="dialog"]', { timeout: 8_000 });
    chooserAudit = await page.evaluate(() => ({
      disabledCount: document.querySelectorAll('[role="dialog"] button:disabled').length,
      enabledCount: [...document.querySelectorAll('[role="dialog"] button')].filter((button) => !button.disabled).length,
    }));
    if (chooserAudit.disabledCount < 1 || chooserAudit.enabledCount < 2) {
      throw new Error("mixed history evidence chooser did not preserve complete and incomplete segments");
    }
    await page.evaluate(() => document.querySelector('[aria-label="关闭数据单选择"]')?.click());
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8_000 });
    focusReturned = await page.evaluate(() => document.activeElement?.matches('tr[data-row-key]') || false);
    if (!focusReturned) throw new Error("history evidence chooser did not restore row focus");
  }
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector("h1")?.scrollIntoView({ block: "start" });
  });
  return {
    dimensions,
    initialRequestCount,
    finalRequestCount,
    initialAvailabilityRequestCount,
    finalAvailabilityRequestCount,
    radioCount,
    chooserAudit,
    focusReturned,
    screenshots,
    tableAudits: dimensions.map((label, index) => ({ label, ...tableAudits[index] })),
  };
}

async function pause(milliseconds) {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function readCompetitorAccountNote(page) {
  return page.$eval('button[aria-label^="编辑 "]', (button) => {
    const row = button.closest("tr");
    const table = row?.closest("table");
    const headers = [...(table?.querySelectorAll("thead th") || [])];
    const noteColumnIndex = headers.findIndex((header) => header.textContent?.trim() === "备注");
    return noteColumnIndex >= 0 ? row?.children[noteColumnIndex]?.textContent?.trim() || "" : "";
  });
}

async function loadCompetitorScenario(page, baseUrl, mode) {
  await page.goto(`${baseUrl}/?demoTarget=competitors&demoState=${mode}#/competitors`, {
    waitUntil: "domcontentloaded",
    timeout: 20_000,
  });
  await page.waitForSelector('main h1', { timeout: 15_000 });
  await pause(750);
}

function reportCompetitorLedgerPresentationFailures(audit, failures, { requireEvidence = false, requireMobileScroll = false } = {}) {
  if (!audit.rootPresent || audit.presentation !== "operating-ledger") {
    failures.push("competitor ledger did not opt into the operating-ledger presentation");
  }
  if (!audit.headerHeightsAligned) {
    failures.push("competitor ledger header cells are not equal height");
  }
  if (!audit.sortIconsSingle || !audit.sortIconsInline || !audit.sortPseudoContentClear) {
    failures.push("competitor ledger sort headers did not render one inline SVG icon without legacy pseudo arrows");
  }
  if (!audit.parentBordersComplete) {
    failures.push("competitor ledger parent table lost its outer frame or inner grid borders");
  }
  if (audit.pageHorizontalOverflow) {
    failures.push("competitor ledger introduced page-level horizontal overflow");
  }
  if (requireEvidence) {
    if (!audit.evidencePresent || !audit.evidenceBordersComplete || !audit.evidenceHeaderHeightsAligned) {
      failures.push("competitor evidence table did not inherit the operating-ledger visual contract");
    }
    if (requireMobileScroll && (!audit.parentScrollable || !audit.evidenceScrollable)) {
      failures.push("competitor mobile parent or evidence table lost horizontal scrolling");
    }
    if (requireMobileScroll && (audit.parentHasVerticalScroll || audit.evidenceHasVerticalScroll)) {
      failures.push("competitor mobile ledger introduced a nested vertical scroll area");
    }
  }
}

async function auditCompetitorLedgerPresentation(page, { expandEvidence = false } = {}) {
  const evidenceButton = 'button[aria-controls^="competitor-evidence-"]';
  if (expandEvidence) {
    await page.waitForSelector(evidenceButton, { timeout: 5_000 });
    const expanded = await page.$eval(evidenceButton, (button) => button.getAttribute("aria-expanded") === "true");
    if (!expanded) await page.click(evidenceButton);
    await page.waitForFunction(() => document.querySelector('[data-table-scope="child-evidence"]'));
  }

  return page.evaluate(() => {
    const ledger = document.querySelector("[data-competitor-ledger]");
    const root = ledger?.querySelector('[data-table-scope="root"]');
    const rootScrollArea = root?.querySelector('[data-table-scroll-area="root"]');
    const ownTableNodes = (table, selector) => [...(table?.querySelectorAll(selector) || [])]
      .filter((node) => node.closest("table") === table);
    const rootTable = rootScrollArea?.querySelector(":scope > table");
    const rootHeaders = ownTableNodes(rootTable, "thead th[data-table-header-cell]");
    const tableBodyRows = (table) => [...(table?.tBodies || [])]
      .flatMap((body) => [...body.rows]);
    const rootRows = tableBodyRows(rootTable)
      .filter((node) => node.getAttribute("data-row-target") === "parent");
    const rootCells = [...(rootRows[0]?.querySelectorAll("td") || [])];
    const evidence = ledger?.querySelector('[data-table-scope="child-evidence"]');
    const evidenceScrollArea = evidence?.querySelector('[data-table-scroll-area="child-evidence"]');
    const evidenceTable = evidenceScrollArea?.querySelector(":scope > table");
    const evidenceHeaders = ownTableNodes(evidenceTable, "thead th[data-table-header-cell]");
    const evidenceRows = tableBodyRows(evidenceTable);
    const evidenceCells = [...(evidenceRows[0]?.querySelectorAll("td") || [])];
    const borderVisible = (node, side) => {
      if (!node) return false;
      const style = getComputedStyle(node);
      const width = Number.parseFloat(style[`border${side}Width`]);
      const color = style[`border${side}Color`];
      const borderStyle = style[`border${side}Style`];
      return width >= 1 && borderStyle !== "none" && color !== "transparent" && color !== "rgba(0, 0, 0, 0)";
    };
    const equalHeaderHeights = (headers) => {
      const heights = headers.map((node) => node.getBoundingClientRect().height);
      return heights.length > 0 && heights.every((height) => Math.abs(height - heights[0]) <= 1);
    };
    const gridComplete = (frame, headers, rows, cells) => Boolean(frame)
      && ["Top", "Right", "Bottom", "Left"].every((side) => borderVisible(frame, side))
      && headers.every((node, index) => borderVisible(node, "Bottom") && (index === headers.length - 1 || borderVisible(node, "Right")))
      && rows.every((node, index) => index === rows.length - 1 || borderVisible(node, "Bottom"))
      && cells.every((node, index) => index === cells.length - 1 || borderVisible(node, "Right"));
    const sortableHeaders = rootHeaders.filter((node) => node.classList.contains("sortable"));
    const sortIcons = sortableHeaders.map((header) => header.querySelectorAll("[data-sort-state]"));
    const pseudoContentEmpty = (header, pseudo) => {
      const content = getComputedStyle(header, pseudo).content;
      return !content || content === "none" || content === "normal";
    };
    const sortIconsInline = sortableHeaders.every((header) => {
      const icon = header.querySelector("[data-sort-state]");
      const label = icon?.parentElement;
      if (!icon || !label) return false;
      const iconRect = icon.getBoundingClientRect();
      const labelRect = label.getBoundingClientRect();
      return iconRect.top >= labelRect.top - 1 && iconRect.bottom <= labelRect.bottom + 1;
    });

    return {
      rootPresent: Boolean(root),
      presentation: root?.getAttribute("data-table-presentation") || "",
      headerHeightsAligned: equalHeaderHeights(rootHeaders),
      sortIconsSingle: sortableHeaders.length > 0 && sortIcons.every((icons) => icons.length === 1),
      sortIconsInline,
      sortPseudoContentClear: sortableHeaders.every((header) => pseudoContentEmpty(header, "::before") && pseudoContentEmpty(header, "::after")),
      parentBordersComplete: gridComplete(root, rootHeaders, rootRows, rootCells),
      evidencePresent: Boolean(evidence),
      evidenceHeaderHeightsAligned: equalHeaderHeights(evidenceHeaders),
      evidenceBordersComplete: gridComplete(evidenceScrollArea, evidenceHeaders, evidenceRows, evidenceCells),
      parentScrollable: Boolean(rootScrollArea && rootScrollArea.scrollWidth > rootScrollArea.clientWidth),
      evidenceScrollable: Boolean(evidenceScrollArea && evidenceScrollArea.scrollWidth > evidenceScrollArea.clientWidth),
      parentHasVerticalScroll: Boolean(rootScrollArea && rootScrollArea.scrollHeight > rootScrollArea.clientHeight + 1),
      evidenceHasVerticalScroll: Boolean(evidenceScrollArea && evidenceScrollArea.scrollHeight > evidenceScrollArea.clientHeight + 1),
      pageHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    };
  });
}

async function exerciseCompetitorAnalysis(page, item, baseUrl, outputDir) {
  if (item.target !== "competitors" || item.mode !== "success") return null;
  const failures = [];
  const ledgerScreenshots = [];
  const touch = await page.evaluate(() => {
    const selectors = [
      '#competitor-analysis-tab',
      'section[aria-label="同行分析筛选"] label',
      'button[aria-controls^="competitor-evidence-"]',
    ];
    return selectors.map((selector) => {
      const node = document.querySelector(selector);
      if (!node) return { selector, found: false };
      const rect = node.getBoundingClientRect();
      return { selector, found: true, width: rect.width, height: rect.height };
    });
  });
  if (item.viewport === "mobile") {
    touch.filter((item) => !item.found || item.width < 44 || item.height < 44)
      .forEach((item) => failures.push(`competitor mobile control is below 44px: ${item.selector}`));
  }

  let ledgerAudit = await auditCompetitorLedgerPresentation(page, {
    expandEvidence: item.viewport === "mobile",
  });
  reportCompetitorLedgerPresentationFailures(ledgerAudit, failures, {
    requireEvidence: item.viewport === "mobile",
    requireMobileScroll: item.viewport === "mobile",
  });

  if (item.viewport === "mobile") {
    const screenshot = path.join("screens", `${item.id}--ledger-expanded.png`);
    await captureCompetitorLedgerScreenshot(page, outputDir, screenshot);
    ledgerScreenshots.push(screenshot.replace(/\\/g, "/"));
  }

  const fullInteractionGate = (item.kind === "success-matrix" || item.kind === "daily-smoke")
    && item.theme === "light"
    && item.viewport === "desktop"
    && item.zoom === 1;
  if (!fullInteractionGate) return { touch, ledgerAudit, ledgerScreenshots, failures };

  await page.focus('#competitor-analysis-tab');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#competitor-collection-tab')?.getAttribute('aria-selected') === 'true');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => document.querySelector('#competitor-analysis-tab')?.getAttribute('aria-selected') === 'true');
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.querySelector('#competitor-collection-tab')?.getAttribute('aria-selected') === 'true');
  const collectionInput = '#competitor-collection-panel input[placeholder^="达人号可先填"]';
  await page.waitForSelector(collectionInput, { timeout: 5_000 });
  await page.focus(collectionInput);
  await page.keyboard.type('wave4-tab-state');
  await page.focus('#competitor-collection-tab');
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('#competitor-analysis-tab')?.getAttribute('aria-selected') === 'true');
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.querySelector('#competitor-collection-tab')?.getAttribute('aria-selected') === 'true');
  const preservedCollectionDraft = await page.$eval(collectionInput, (input) => input.value);
  if (preservedCollectionDraft !== 'wave4-tab-state') {
    failures.push('competitor collection state was reset after an analysis tab round trip');
  }
  await page.focus('#competitor-collection-tab');
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('#competitor-analysis-tab')?.getAttribute('aria-selected') === 'true');

  const category = await page.$eval('select[aria-label="按实际品类筛选"]', (select) =>
    [...select.options].map((option) => option.value).find(Boolean) || ''
  );
  if (!category) {
    failures.push('competitor demo did not provide an actual-category option');
  } else {
    const overviewSelector = 'section[aria-label$="真实样本摘要"]';
    await page.select('select[aria-label="按实际品类筛选"]', category);
    await page.waitForFunction((value) => document.querySelector('select[aria-label="按实际品类筛选"]')?.value === value, {}, category);
    const categorySummary = await page.$eval(overviewSelector, (overview) => ({
      profileCount: Number(overview.querySelector('strong')?.textContent?.replace(/[^0-9]/g, '') || 0),
      periodLabel: overview.getAttribute('aria-label') || '',
    }));
    const categoryRowCount = await page.$$eval('button[aria-controls^="competitor-evidence-"]', (buttons) => buttons.length);
    if (categorySummary.profileCount !== categoryRowCount || !categorySummary.periodLabel.includes('近7天')) {
      failures.push(`competitor actual-category filter did not sync the overview: ${JSON.stringify({ categorySummary, categoryRowCount })}`);
    }
    const queryInput = 'input[aria-label="搜索达人名称或抖音号"]';
    const firstVisibleName = await page.$eval('button[aria-controls^="competitor-evidence-"]', (button) => {
      const match = String(button.getAttribute('aria-label') || '').match(/(?:展开|收起) (.+) 的/);
      return match?.[1] || '';
    });
    if (!firstVisibleName) {
      failures.push('competitor category filter did not expose a searchable profile name');
    } else {
      await page.focus(queryInput);
      await page.keyboard.type(firstVisibleName);
      await page.waitForFunction((value) => document.body.textContent.includes(value), {}, firstVisibleName);
      const filteredCount = await page.$$eval('button[aria-controls^="competitor-evidence-"]', (buttons) => buttons.length);
      if (filteredCount !== 1) failures.push('competitor name search did not intersect with actual category');
      await page.focus(queryInput);
      await page.keyboard.down('Control');
      await page.keyboard.press('A');
      await page.keyboard.up('Control');
      await page.keyboard.press('Backspace');
    }
    await page.select('select[aria-label="按实际品类筛选"]', '');
    await page.focus(queryInput);
    await page.keyboard.type('beauty_live_a');
    await page.waitForFunction(() => document.querySelectorAll('button[aria-controls^="competitor-evidence-"]').length === 1);
    await page.focus(queryInput);
    await page.keyboard.down('Control');
    await page.keyboard.press('A');
    await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
  }

  const periodControl = 'div[role="group"][aria-label="分析时间范围"]';
  const selectedPeriod = await page.$eval(periodControl, (control) =>
    [...control.querySelectorAll("button")].find((button) => button.getAttribute("aria-pressed") === "true")?.textContent?.trim()
  );
  if (selectedPeriod !== "近7天") {
    failures.push("competitor analysis did not default to 近7天: " + (selectedPeriod || "none"));
  }
  await page.evaluate(() => [...document.querySelectorAll('div[role="group"][aria-label="分析时间范围"] button')]
    .find((button) => button.textContent?.trim() === "近30天")?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('div[role="group"][aria-label="分析时间范围"] button')]
    .some((button) => button.textContent?.trim() === "近30天" && button.getAttribute("aria-pressed") === "true"));
  const selectedThirtyDayPeriod = await page.$eval(periodControl, (control) =>
    [...control.querySelectorAll("button")].find((button) => button.getAttribute("aria-pressed") === "true")?.textContent?.trim()
  );
  if (selectedThirtyDayPeriod !== "近30天" || !await page.evaluate(() => document.body.textContent.includes("近30天"))) {
    failures.push("competitor analysis did not switch the ledger to 近30天");
  }
  if (!await page.$('section[aria-label="近30天真实样本摘要"]')) {
    failures.push("competitor analysis did not sync the overview to 近30天");
  }
  await page.evaluate(() => [...document.querySelectorAll('div[role="group"][aria-label="分析时间范围"] button')]
    .find((button) => button.textContent?.trim() === "近7天")?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('div[role="group"][aria-label="分析时间范围"] button')]
    .some((button) => button.textContent?.trim() === "近7天" && button.getAttribute("aria-pressed") === "true"));

  const competitorSortState = () => page.evaluate(() => {
    const header = [...(document.querySelector('[data-competitor-ledger] [data-table-scope="root"]')?.querySelectorAll('table thead th') || [])]
      .find((node) => node.textContent?.trim() === '曝光');
    return header?.getAttribute('aria-sort') || 'missing';
  });
  const clickCompetitorExposureHeader = () => page.evaluate(() => {
    [...(document.querySelector('[data-competitor-ledger] [data-table-scope="root"]')?.querySelectorAll('table thead th') || [])]
      .find((node) => node.textContent?.trim() === '曝光')?.click();
  });
  await clickCompetitorExposureHeader();
  await page.waitForFunction(() => [...(document.querySelector('[data-competitor-ledger]')?.querySelectorAll('table thead th') || [])]
    .find((node) => node.textContent?.trim() === '曝光')?.getAttribute('aria-sort') === 'descending');
  const descendingSortAudit = await page.evaluate(() => [...document.querySelectorAll('[data-competitor-ledger] [data-table-scope="root"] thead th.sortable')]
    .filter((node) => ["ascending", "descending"].includes(node.getAttribute("aria-sort"))).length);
  if (descendingSortAudit !== 1) failures.push("competitor descending sort did not expose exactly one active aria-sort column");
  await clickCompetitorExposureHeader();
  await page.waitForFunction(() => [...(document.querySelector('[data-competitor-ledger]')?.querySelectorAll('table thead th') || [])]
    .find((node) => node.textContent?.trim() === '曝光')?.getAttribute('aria-sort') === 'ascending');
  await clickCompetitorExposureHeader();
  if (await competitorSortState() !== 'none') {
    failures.push(`competitor exposure sorting did not return to the unsorted state: ${await competitorSortState()}`);
  }
  const noSortAudit = await page.evaluate(() => [...document.querySelectorAll('[data-competitor-ledger] [data-table-scope="root"] thead th.sortable')]
    .every((node) => node.getAttribute("aria-sort") === "none"));
  if (!noSortAudit) failures.push("competitor unsorted state did not reset all sortable aria-sort values to none");

  const attentionButton = 'section[aria-label="运营关注"] button';
  const attentionVisible = await page.$(attentionButton);
  if (attentionVisible) {
    const rowsBeforeAttentionFilter = await page.$$eval('button[aria-controls^="competitor-evidence-"]', (buttons) => buttons.length);
    await page.click(attentionButton);
    await page.waitForFunction(() => document.querySelector('section[aria-label="运营关注"] button')?.getAttribute("aria-pressed") === "true");
    const rowsAfterAttentionFilter = await page.$$eval('button[aria-controls^="competitor-evidence-"]', (buttons) => buttons.length);
    if (!rowsAfterAttentionFilter || rowsAfterAttentionFilter > rowsBeforeAttentionFilter) {
      failures.push("competitor operational attention filter did not narrow the ledger rows");
    }
    await page.click('section[aria-label="运营关注"] button[aria-pressed="true"]');
    await page.waitForFunction(() => !document.querySelector('section[aria-label="运营关注"] button[aria-pressed="true"]'));
  }

  const evidence = await page.$eval('button[aria-controls^="competitor-evidence-"]', (button) => ({
    id: button.getAttribute('aria-controls'),
    expanded: button.getAttribute('aria-expanded'),
  }));
  if (!evidence.id) {
    failures.push('competitor evidence action has no aria-controls target');
  } else {
    await page.click(`button[aria-controls="${evidence.id}"]`);
    await page.waitForSelector(`#${evidence.id}`, { timeout: 5_000 });
    const evidenceAudit = await page.$eval(`#${evidence.id}`, (section) => ({
      headers: section.querySelectorAll('thead th').length,
      expanded: document.querySelector(`button[aria-controls="${section.id}"]`)?.getAttribute('aria-expanded'),
    }));
    if (evidenceAudit.headers !== 11 || evidenceAudit.expanded !== 'true') {
      failures.push('competitor evidence table did not expose all eleven metric columns');
    }
    ledgerAudit = await auditCompetitorLedgerPresentation(page);
    reportCompetitorLedgerPresentationFailures(ledgerAudit, failures, { requireEvidence: true });
    const screenshot = path.join("screens", `${item.id}--ledger-expanded.png`);
    await captureCompetitorLedgerScreenshot(page, outputDir, screenshot);
    ledgerScreenshots.push(screenshot.replace(/\\/g, "/"));
  }

  const noteButton = 'button[aria-label^="编辑 "]';
  await page.waitForSelector(noteButton, { timeout: 5_000 });
  await page.click(noteButton);
  await page.waitForSelector('#competitor-account-note', { timeout: 5_000 });
  await page.evaluate(() => {
    const dialog = document.querySelector('#competitor-account-note')?.closest('[role="dialog"]');
    [...(dialog?.querySelectorAll('button') || [])].find((button) => button.textContent?.trim() === '取消')?.click();
  });
  await page.waitForFunction(() => !document.querySelector('#competitor-account-note'));

  await page.click(noteButton);
  await page.waitForSelector('#competitor-account-note');
  await page.focus('#competitor-account-note');
  await page.keyboard.type('Wave 4 浏览器备注');
  await page.evaluate(() => {
    const dialog = document.querySelector('#competitor-account-note')?.closest('[role="dialog"]');
    [...(dialog?.querySelectorAll('button') || [])].find((button) => button.textContent?.trim() === '保存备注')?.click();
  });
  await page.waitForFunction(() => !document.querySelector('#competitor-account-note'));
  if (await readCompetitorAccountNote(page) !== 'Wave 4 浏览器备注') {
    failures.push('competitor note save did not update the active row note column');
  }

  await page.evaluate(() => window.__LIVE_WORKBENCH_DEMO__?.setScenario({ target: 'competitors', mode: 'competitor-note-error' }));
  await page.click(noteButton);
  await page.waitForSelector('#competitor-account-note');
  await page.focus('#competitor-account-note');
  await page.keyboard.down('Control');
  await page.keyboard.press('A');
  await page.keyboard.up('Control');
  await page.keyboard.type('失败后应保留');
  await page.evaluate(() => {
    const dialog = document.querySelector('#competitor-account-note')?.closest('[role="dialog"]');
    [...(dialog?.querySelectorAll('button') || [])].find((button) => button.textContent?.trim() === '保存备注')?.click();
  });
  await page.waitForSelector('[role="alert"]', { timeout: 5_000 });
  const failedNoteRetained = await page.$eval('#competitor-account-note', (input) => input.value === '失败后应保留');
  if (!failedNoteRetained) failures.push('competitor note input was not preserved after a failed save');
  await page.evaluate(() => window.__LIVE_WORKBENCH_DEMO__?.setScenario({ target: 'competitors', mode: 'success' }));
  await page.evaluate(() => {
    const dialog = document.querySelector('#competitor-account-note')?.closest('[role="dialog"]');
    [...(dialog?.querySelectorAll('button') || [])].find((button) => button.textContent?.trim() === '保存备注')?.click();
  });
  await page.waitForFunction(() => !document.querySelector('#competitor-account-note'));

  await loadCompetitorScenario(page, baseUrl, 'competitor-classification-initial-error');
  const initialClassification = await page.evaluate(() => ({
    state: document.querySelector('[data-classification-state]')?.getAttribute('data-classification-state'),
    selectDisabled: document.querySelector('select[aria-label="按实际品类筛选"]')?.disabled,
    unclassifiedVisible: [...document.querySelectorAll('button')].some((button) => button.textContent?.includes('只看待分类')),
  }));
  if (initialClassification.state !== 'initial_unavailable' || !initialClassification.selectDisabled || initialClassification.unclassifiedVisible) {
    failures.push('initial classification failure was not isolated from real unclassified rows');
  }

  await loadCompetitorScenario(page, baseUrl, 'competitor-classification-stale');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim().startsWith('刷新快照'))?.click());
  await page.waitForFunction(() => document.querySelector('[data-classification-state="stale"]'));
  const staleClassification = await page.evaluate(() => ({
    selectDisabled: document.querySelector('select[aria-label="按实际品类筛选"]')?.disabled,
    text: document.body.textContent,
  }));
  if (staleClassification.selectDisabled || !staleClassification.text.includes('分类为最近快照')) {
    failures.push('stale classification snapshot was not labelled or filterable');
  }

  await page.goto(`${baseUrl}/?demoTarget=competitors&demoState=competitor-race#/competitors`, {
    waitUntil: 'domcontentloaded',
    timeout: 20_000,
  });
  await page.waitForSelector('main h1', { timeout: 15_000 });
  await page.waitForSelector('button');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim().startsWith('刷新快照'))?.click());
  await pause(500);
  const latestWon = await page.evaluate(() => document.body.textContent.includes('最新读取'));
  await pause(1_000);
  const staleIgnored = await page.evaluate(() => document.body.textContent.includes('最新读取') && !document.body.textContent.includes('过期读取'));
  if (!latestWon || !staleIgnored) {
    const raceRequests = await page.evaluate(() => window.__LIVE_WORKBENCH_DEMO__?.getRequests?.() || []);
    failures.push("competitor latest refresh did not win the delayed response race: " + JSON.stringify(raceRequests));
  }
  await page.evaluate(() => window.__LIVE_WORKBENCH_DEMO__?.setScenario({ target: 'competitors', mode: 'competitor-race' }));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim().startsWith('刷新快照'))?.click());
  await pause(40);
  await page.click(noteButton);
  await page.waitForSelector('#competitor-account-note');
  await page.focus('#competitor-account-note');
  await page.keyboard.down('Control');
  await page.keyboard.press('A');
  await page.keyboard.up('Control');
  await page.keyboard.type('竞态后备注');
  await page.evaluate(() => {
    const dialog = document.querySelector('#competitor-account-note')?.closest('[role="dialog"]');
    [...(dialog?.querySelectorAll('button') || [])].find((button) => button.textContent?.trim() === '保存备注')?.click();
  });
  await page.waitForFunction(() => !document.querySelector('#competitor-account-note'));
  await pause(1_300);
  if (await readCompetitorAccountNote(page) !== '竞态后备注') {
    failures.push('competitor note was overwritten by an older refresh response');
  }

  await page.goto(buildCaseUrl(baseUrl, item), { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 20_000 });
  await waitForPageState(page, item);
  return { touch, ledgerAudit, ledgerScreenshots, failures };
}

async function captureCompetitorLedgerScreenshot(page, outputDir, screenshot) {
  // The link is intentionally keyboard-only in the product. Chromium's full-page
  // capture can retain its transient focus layer after scripted clicks, so suppress
  // that non-content overlay only while producing the visual-review artifact.
  await page.evaluate(() => {
    document.activeElement?.blur();
    const skipLink = document.querySelector(".skip-link");
    if (!skipLink) return;
    skipLink.dataset.visualAuditVisibility = skipLink.style.visibility;
    skipLink.style.visibility = "hidden";
  });
  await page.screenshot({ path: path.join(outputDir, screenshot), type: "png", fullPage: true });
  await page.evaluate(() => {
    const skipLink = document.querySelector(".skip-link");
    if (!skipLink) return;
    skipLink.style.visibility = skipLink.dataset.visualAuditVisibility || "";
    delete skipLink.dataset.visualAuditVisibility;
  });
}
async function runVisualCase(browser, baseUrl, outputDir, item) {
  const page = await browser.newPage();
  const viewport = resolveAuditViewport(VIEWPORTS[item.viewport], item.zoom);
  const runtime = {
    consoleErrors: [],
    pageErrors: [],
    httpFailures: [],
    streamerOverviewRequests: [],
    keyboardFocus: false,
    workbenchFailures: [],
  };
  page.setDefaultTimeout(15_000);
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument((themeKey, theme) => {
    try {
      localStorage.clear();
      localStorage.setItem(themeKey, theme);
    } catch {
      // The app has its own storage fallback; the audit checks applied theme.
    }
  }, THEME_STORAGE_KEY, item.theme);

  page.on("pageerror", (error) => runtime.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("Failed to load resource")) return;
    runtime.consoleErrors.push(text);
  });
  page.on("response", (response) => {
    if (response.status() < 400 || allowHttpFailure(response.url())) return;
    runtime.httpFailures.push(`${response.status()} ${response.url()}`);
  });
  page.on("request", (request) => {
    if (request.url().includes("/api/streamer-comparison/overview")) {
      runtime.streamerOverviewRequests.push(request.url());
    }
  });

  const startedAt = Date.now();
  let audit;
  let zoomAudit;
  let screenshot = "";
  try {
    await page.goto(buildCaseUrl(baseUrl, item), {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    await waitForPageState(page, item);
    try {
      runtime.workbench = await exerciseDataSheetWorkbench(page, item);
      runtime.comparison = await exerciseComparisonWorkspace(page, item);
      runtime.streamerComparison = await exerciseStreamerComparison(
        page,
        item,
        outputDir,
        runtime.streamerOverviewRequests
      );
      runtime.competitors = await exerciseCompetitorAnalysis(page, item, baseUrl, outputDir);
      runtime.workbenchFailures.push(...(runtime.competitors?.failures || []));
      if (
        runtime.workbench?.weekAudit?.bodyScrollWidth >
        runtime.workbench?.weekAudit?.viewportWidth + 2
      ) {
        runtime.workbenchFailures.push("week view has page-level horizontal overflow");
      }
      if (
        runtime.workbench &&
        item.viewport === "mobile" &&
        runtime.workbench?.weekAudit?.mobileDaySections !== 7
      ) {
        runtime.workbenchFailures.push("mobile week view did not render seven vertical day sections");
      }
      if (runtime.comparison && !runtime.comparison.accountSummaryVisible) {
        runtime.workbenchFailures.push("comparison account summary did not appear after row activation");
      }
      if (runtime.comparison && !runtime.comparison.accountActivationPreservedScroll) {
        runtime.workbenchFailures.push("comparison account activation changed page scroll before explicit period action");
      }
      if (runtime.comparison && !runtime.comparison.periodActionFocused) {
        runtime.workbenchFailures.push("comparison period action did not focus the period summary");
      }
      if (runtime.comparison && !runtime.comparison.defaultAccountVisible) {
        runtime.workbenchFailures.push("comparison default account period did not appear before row activation");
      }
      if (
        runtime.streamerComparison
        && runtime.streamerComparison.finalRequestCount !== runtime.streamerComparison.initialRequestCount
      ) {
        runtime.workbenchFailures.push("streamer comparison dimensions requested overview again");
      }
      if (runtime.comparison?.kind === "chains-empty") {
        if (!runtime.comparison.chainEmptyVisible) {
          runtime.workbenchFailures.push("comparison empty-chain scenario did not show the chain empty state");
        }
        if (runtime.comparison.chainListboxCount !== 0) {
          runtime.workbenchFailures.push("comparison empty-chain scenario still rendered a chain listbox");
        }
        if (runtime.comparison.chainDetailsVisible) {
          runtime.workbenchFailures.push("comparison empty-chain scenario retained stale chain details");
        }
      } else if (runtime.comparison) {
        if (runtime.comparison.selectedChainCount !== 1) {
          runtime.workbenchFailures.push("comparison chain selection did not produce exactly one selected chain");
        }
        if (!runtime.comparison.matrixVisible) {
          runtime.workbenchFailures.push("comparison chain matrix did not appear after view switch");
        }
        if (!runtime.comparison.metricTabsRemainIsolated) {
          runtime.workbenchFailures.push("comparison account and chain metric tabs are not isolated");
        }
      }
    } catch (error) {
      runtime.workbenchFailures.push(error.message);
    }
    // Interaction checks may intentionally scroll into a detail surface. The
    // visual audit and its screenshot always evaluate the route's entry state.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0, { timeout: 2_000 });
    audit = await collectPageAudit(page);

    zoomAudit = await collectZoomAudit(page);

    screenshot = path.join("screens", `${item.id}.png`);
    await page.screenshot({
      path: path.join(outputDir, screenshot),
      type: "png",
      fullPage: false,
    });

    await page.keyboard.press("Tab");
    runtime.keyboardFocus = await page.evaluate(
      () => document.activeElement && document.activeElement !== document.body
    );
  } finally {
    await page.close();
  }

  const failures = auditFailures(item, audit, zoomAudit, runtime);
  return {
    ...item,
    status: failures.length ? "failed" : "passed",
    failures,
    audit,
    zoomAudit,
    runtime,
    screenshot: screenshot.replace(/\\/g, "/"),
    durationMs: Date.now() - startedAt,
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function writeContactSheet(outputDir, report) {
  const figures = report.results
    .map(
      (result) => `
        <figure class="${result.status}">
          <a href="${escapeHtml(result.screenshot)}"><img loading="lazy" src="${escapeHtml(
            result.screenshot
          )}" alt="${escapeHtml(result.id)}"></a>
          <figcaption>
            <strong>${escapeHtml(result.id)}</strong>
            <span>${escapeHtml(result.kind)} · ${escapeHtml(result.status)}</span>
            ${result.failures.length ? `<ul>${result.failures
              .map((failure) => `<li>${escapeHtml(failure)}</li>`)
              .join("")}</ul>` : ""}
          </figcaption>
        </figure>`
    )
    .join("");
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Frontend Design ${escapeHtml(report.mode)} Contact Sheet</title>
  <style>
    body{margin:0;background:#f6f4ef;color:#1f1e1b;font:14px/1.5 system-ui,sans-serif}
    header{position:sticky;top:0;z-index:2;padding:16px 20px;border-bottom:1px solid #d8d2c6;background:#fffdf9}
    h1{margin:0;font-size:20px}p{margin:4px 0 0;color:#6b675f}
    main{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;padding:16px}
    figure{margin:0;border:1px solid #d8d2c6;background:#fffdf9}figure.failed{border-color:#b64b45}
    img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;border-bottom:1px solid #d8d2c6}
    figcaption{display:grid;gap:2px;padding:10px}figcaption span{color:#6b675f;font-size:12px}
    ul{margin:6px 0 0;padding-left:18px;color:#9e3832}
  </style>
</head>
<body>
  <header><h1>Frontend Design ${escapeHtml(report.mode)} Contact Sheet</h1><p>${report.passed}/${report.total} passed · ${escapeHtml(report.startedAt)}</p></header>
  <main>${figures}</main>
</body>
</html>`;
  fs.writeFileSync(path.join(outputDir, "contact-sheet.html"), html, "utf8");
}

function writeReport(outputDir, report) {
  fs.writeFileSync(
    path.join(outputDir, "report.json"),
    `${JSON.stringify(report, null, 2)}${os.EOL}`,
    "utf8"
  );
  const failed = report.results.filter((result) => result.status === "failed");
  const summary = [
    `# Frontend Design ${report.mode} Report`,
    "",
    `- Started: ${report.startedAt}`,
    `- Duration: ${report.durationMs}ms`,
    `- Passed: ${report.passed}/${report.total}`,
    `- Browser: ${report.browserExecutable}`,
    "",
    failed.length ? "## Failures" : "All visual cases passed.",
    "",
    ...failed.flatMap((result) => [
      `### ${result.id}`,
      ...result.failures.map((failure) => `- ${failure}`),
      "",
    ]),
  ].join(os.EOL);
  fs.writeFileSync(path.join(outputDir, "summary.md"), summary, "utf8");
  writeContactSheet(outputDir, report);
}

async function runVerification(mode = parseMode()) {
  const cases = applyCaseWindow(buildCases(mode));
  const outputDir = makeOutputDirectory(mode);
  const bundleDir = path.join(outputDir, "_bundle");
  const startedAt = new Date();
  const results = [];
  let preview;
  let browser;
  let browserExecutable = "";

  try {
    console.log(`[frontend-design] Building demo bundle for ${mode} gate...`);
    await runCommand(
      npmExecutable(),
      [
        "--prefix",
        DASHBOARD_DIR,
        "run",
        "demo:build",
        "--",
        "--outDir",
        bundleDir,
        "--emptyOutDir",
      ],
      { cwd: ROOT }
    );
    preview = await startPreview(bundleDir);
    browserExecutable = findBrowserExecutable();
    browser = await puppeteer.launch({
      executablePath: browserExecutable,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });

    for (let index = 0; index < cases.length; index += 1) {
      const item = cases[index];
      try {
        const result = await runVisualCase(
          browser,
          preview.baseUrl,
          outputDir,
          item
        );
        results.push(result);
        console.log(
          `[frontend-design] ${index + 1}/${cases.length} ${
            result.status === "passed" ? "PASS" : "FAIL"
          } ${item.id} (${result.durationMs}ms)`
        );
      } catch (error) {
        results.push({
          ...item,
          status: "failed",
          failures: [error.stack || error.message],
          screenshot: "",
          durationMs: 0,
        });
        console.error(
          `[frontend-design] ${index + 1}/${cases.length} ERROR ${item.id}: ${error.message}`
        );
      }
    }
  } finally {
    await closeBrowser(browser);
    await stopPreview(preview?.child);
    removeBundleDirectory(bundleDir);
  }

  const passed = results.filter((result) => result.status === "passed").length;
  const report = {
    mode,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    total: results.length,
    passed,
    failed: results.length - passed,
    browserExecutable,
    results,
  };
  writeReport(outputDir, report);
  console.log(`[frontend-design] Report: ${path.join(outputDir, "summary.md")}`);
  if (report.failed) {
    throw new Error(`${report.failed}/${report.total} visual cases failed`);
  }
  return { outputDir, report };
}

module.exports = {
  MODULE_CASES,
  DETAIL_CASES,
  CORRECTION_CASES,
  STATE_MODES,
  buildSuccessCases,
  buildDetailCases,
  buildStateCases,
  buildComparisonChainsEmptyCases,
  buildComparisonCustomPeriodCases,
  buildSmokeCases,
  buildCases,
  parseMode,
  resolveAuditViewport,
  allowHttpFailure,
  runVerification,
};

if (require.main === module) {
  runVerification().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}
