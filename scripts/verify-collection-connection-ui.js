// 只用本地静态构建和受控 API fixture；不连接生产或第三方采集页面。
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const puppeteer = require("puppeteer-core");

async function main() {
  const root = path.resolve(__dirname, "..", "frontend/dashboard/dist");
  const output = path.resolve(__dirname, "..", "output/collection-connection-ui");
  await fs.mkdir(output, { recursive: true });
  let online = false;
  let reads = 0;
  let manualCount = 0;
  let readFails = false;
  const target = { id: 1, douyinAccountId: "fixture-creator", targetKind: "creator", collectionSessionId: 11, platformCategoryPath: { leafId: "pump", nodes: [{ id: "pump", name: "泵" }] } };
  const historical = { id: 21, watchTargetId: 1, collectionSessionId: 11, status: "login_required", finishedAt: "2026-09-07T06:00:00Z" };
  const queued = { id: 22, watchTargetId: 1, collectionSessionId: 11, status: "queued", triggerType: "manual", createdAt: "2026-09-07T06:10:00Z" };
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      let data = [];
      if (pathname.endsWith("/collection/dashboard")) {
        reads += 1;
        if (readFails) { res.statusCode = 503; res.end(JSON.stringify({ error: "状态刷新失败（测试）" })); return; }
        data = { businessDate: "2026-09-07", targets: [target], latestRuns: [manualCount ? queued : historical], today: { counts: {}, targets: [] }, sessions: [{ id: 11, label: "测试抖店", containerId: "fixture-container", status: "needs_login", canRequestCollection: true, readiness: { isReady: false, code: "login_required" }, connection: { online, lastReceivedAt: online ? "2026-09-07T06:10:00Z" : "2026-09-06T06:00:00Z" } }] };
      } else if (pathname.endsWith("/manual-runs") && req.method === "POST") {
        manualCount += 1;
        data = queued;
      } else if (req.method !== "GET") {
        res.statusCode = 405;
      }
      res.end(JSON.stringify({ data }));
      return;
    }
    const file = path.resolve(root, "." + decodeURIComponent(path.extname(pathname) ? pathname : "/index.html"));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const body = await fs.readFile(file);
      const type = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[path.extname(file)] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": type }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    assert.ok(process.env.CHROME_PATH, "CHROME_PATH must name an installed test browser");
    browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(`http://127.0.0.1:${server.address().port}/competitors`);
    await page.waitForSelector("#competitor-collection-tab");
    await page.click("#competitor-collection-tab");
    const contains = (value) => page.waitForFunction((text) => document.querySelector("#competitor-collection-panel")?.textContent.includes(text), { timeout: 16000 }, value);
    await contains("终端离线");
    await page.click('button[aria-label="立即采集 同行 fixture-creator"]');
    await contains("已创建手动补抓任务");
    assert.equal(manualCount, 1, "旧登录失败和离线不挡补抓");
    const input = '#competitor-collection-panel input';
    await page.type(input, "keep-my-draft");
    online = true;
    await contains("终端在线");
    assert.equal(await page.$eval('#competitor-collection-panel', (node) => node.textContent.includes('终端在线 / 已登记的独立会话')), true);
    assert.equal(await page.$eval(input, (node) => node.value), "keep-my-draft");
    assert.equal(historical.status, "login_required");
    assert.ok(reads >= 2);
    await page.screenshot({ path: path.join(output, "desktop-connected.png"), fullPage: true });
    readFails = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await contains("状态刷新失败（测试）");
    await contains("fixture-creator");
    readFails = false;
    online = false;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await contains("终端离线");
    await page.waitForFunction(() => !document.querySelector("#competitor-collection-panel")?.textContent.includes("状态刷新失败（测试）"));
    await page.setViewport({ width: 390, height: 844 });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(await page.$eval('#collection-targets aside', (node) => node.getBoundingClientRect().right <= innerWidth), true, "移动端检查器及其按钮不能被裁掉");
    await page.screenshot({ path: path.join(output, "mobile-offline.png"), fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "移动端不得整页横向溢出");
    assert.deepEqual(errors, []);
    process.stdout.write(`collection connection UI passed: offline manual, automatic recovery, focus refresh, stale error, draft retention, desktop/mobile\n${output}\n`);
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => { process.stderr.write(error.stack + "\n"); process.exitCode = 1; });
