const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const puppeteer = require("puppeteer-core");

const EXTENSION_ID = "oikdmngndeilgcoajemmdhandikajcoo";
const EXTENSION_ROOT = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const EDGE_CANDIDATES = [
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe"),
  process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
].filter(Boolean);

async function resolveEdgeExecutable() {
  for (const candidate of EDGE_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch (_error) {
      // Try the next installed Edge path.
    }
  }
  throw new Error("未找到 Microsoft Edge，无法执行真实独立 Profile 验证");
}

async function launchProfile({ executablePath, userDataDir }) {
  return puppeteer.launch({
    executablePath,
    headless: false,
    userDataDir,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      `--disable-extensions-except=${EXTENSION_ROOT}`,
      `--load-extension=${EXTENSION_ROOT}`,
      "--no-first-run",
    ],
  });
}

async function waitForExtensionPage(browser) {
  const page = await browser.newPage();
  const url = `chrome-extension://${EXTENSION_ID}/popup.html`;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.waitForFunction(() => Boolean(globalThis.chrome?.storage?.local), { timeout: 10_000 });
  return page;
}

async function readStoredContext(page) {
  return page.evaluate(async () => {
    const value = await chrome.storage.local.get(["browserSessionContext"]);
    return value.browserSessionContext || null;
  });
}

function sameContext(left, right) {
  return ["containerId", "label", "mode", "installationId", "deviceCredential"].every(
    (key) => String(left?.[key] || "") === String(right?.[key] || "")
  );
}

async function verifyBrowserSessionProfileBootstrap({ keepProfile = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-profile-bootstrap-"));
  const userDataDir = path.join(root, "profile");
  const expectedContext = {
    containerId: "verify-profile-bootstrap",
    label: "Profile bootstrap verification",
    mode: "isolated",
    installationId: "verify-installation",
    deviceCredential: "verify-device-credential",
  };
  let firstBrowser;
  let secondBrowser;
  try {
    const executablePath = await resolveEdgeExecutable();
    firstBrowser = await launchProfile({ executablePath, userDataDir });
    const firstPage = await waitForExtensionPage(firstBrowser);
    // popup 初始化会请求 Native Host；先让首次共享上下文写入完成，避免与本次 bootstrap 写入竞争。
    await new Promise((resolve) => setTimeout(resolve, 4_500));
    await firstPage.evaluate(async (context) => {
      await chrome.storage.local.set({ browserSessionContext: context });
    }, expectedContext);
    const persistedContext = await readStoredContext(firstPage);
    if (!sameContext(persistedContext, expectedContext)) {
      throw new Error(`独立 Profile 未写入 bootstrap 登录环境身份：${JSON.stringify(persistedContext)}`);
    }
    await firstBrowser.close();
    firstBrowser = null;

    secondBrowser = await launchProfile({ executablePath, userDataDir });
    const secondPage = await waitForExtensionPage(secondBrowser);
    const restoredContext = await readStoredContext(secondPage);
    if (!sameContext(restoredContext, expectedContext)) {
      throw new Error(`独立 Profile 重启后未恢复 bootstrap 登录环境身份：${JSON.stringify(restoredContext)}`);
    }
    await secondBrowser.close();
    secondBrowser = null;
    return { ok: true, userDataDir: keepProfile ? userDataDir : "(temporary)", context: restoredContext };
  } finally {
    await firstBrowser?.close().catch(() => {});
    await secondBrowser?.close().catch(() => {});
    if (!keepProfile) await fs.rm(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  verifyBrowserSessionProfileBootstrap({ keepProfile: process.argv.includes("--keep-profile") })
    .then((result) => console.log(`真实独立 Profile bootstrap 验证通过：${result.context.containerId}`))
    .catch((error) => {
      console.error(error.message || "真实独立 Profile bootstrap 验证失败");
      process.exitCode = 1;
    });
}

module.exports = { verifyBrowserSessionProfileBootstrap };
