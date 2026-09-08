// Read-only UI gate against the local demo server; no production data or writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const puppeteer = require("puppeteer-core");
const base = process.env.FILTER_PREVIEW_URL || "http://127.0.0.1:5195";
assert.equal(new URL(base).hostname, "127.0.0.1", "local preview only");
const output = path.resolve(__dirname, "../output/comparison-filters-" + Date.now());
fs.mkdirSync(output, { recursive: true });

async function run() {
  const executablePath = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(fs.existsSync);
  const browser = await puppeteer.launch({ executablePath, headless: true });
  const checks = [], errors = [];
  try {
    for (const module of ["live-comparison", "streamer-comparison"]) {
      for (const theme of ["light", "dark"]) {
        for (const width of [1440, 768, 390, 320]) {
          const page = await browser.newPage();
          page.on("pageerror", error => errors.push(error.message));
          await page.setViewport({ width, height: 1000 });
          await page.evaluateOnNewDocument(value => localStorage.setItem("live-workbench.theme", value), theme);
          const route = module === "live-comparison" ? "?productId=901" : "?productId=901&mode=inter&streamerIds=1,2";
          await page.goto(base + "/#/" + module + route, { waitUntil: "networkidle2" });
          await page.waitForSelector(".comparison-filter-panel");
          const panel = await page.$(".comparison-filter-panel");
          const geometry = await page.evaluate(() => {
            const panel = document.querySelector(".comparison-filter-panel");
            const fields = panel.querySelector(".comparison-filter-field").getBoundingClientRect();
            const dates = panel.querySelector(".comparison-filter-dates").getBoundingClientRect();
            const controls = [...panel.querySelectorAll("button,select")].map(el => {
              const b = el.getBoundingClientRect();
              return { text: el.textContent.trim().slice(0, 16), top: b.top, left: b.left, right: b.right, height: b.height };
            });
            return { fieldsBottom: fields.bottom, datesTop: dates.top, controls, labels: [...panel.querySelectorAll(".comparison-filter-field > .comparison-filter-label")].map(el => el.textContent), scrollWidth: document.documentElement.scrollWidth, width: innerWidth };
          });
          if (width >= 1280) {
            const tops = geometry.controls.map(control => control.top);
            assert.ok(Math.max(...tops) - Math.min(...tops) < 2, "all desktop filter controls share one row");
          } else {
            assert.ok(geometry.datesTop >= geometry.fieldsBottom, "wrap only on narrow viewports");
          }
          assert.deepEqual(geometry.labels, module === "live-comparison" ? ["数据来源", "经营品"] : ["数据来源", "经营品", "比较方式"]);
          for (const control of geometry.controls) {
            assert.ok(control.left >= 0 && control.right <= width + 1, JSON.stringify(control));
            assert.ok(control.height >= 44, JSON.stringify(control));
          }
          assert.ok(geometry.scrollWidth <= width + 1, "no document overflow");
          if (module === "streamer-comparison") assert.equal(await page.$("#streamer-comparison-account"), null);
          const id = `${module}-${theme}-${width}`;
          await panel.screenshot({ path: path.join(output, id + ".png") });
          await page.screenshot({ path: path.join(output, id + "-page.png") });
          await page.evaluate(() => [...document.querySelectorAll(".date-range-options button")].find(el => el.textContent.trim() === "自定义").click());
          await page.waitForSelector(".date-range-popover");
          const popover = await page.$eval(".date-range-popover", el => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, scrollWidth: el.scrollWidth, width: el.clientWidth }; });
          assert.ok(popover.left >= 0 && popover.right <= width + 1, "date popup inside viewport: " + JSON.stringify(popover));
          assert.ok(popover.scrollWidth <= popover.width + 1, "date popup content fits");
          await page.screenshot({ path: path.join(output, id + "-date.png") });
          await page.evaluate(() => {
            const inputs = document.querySelectorAll('.date-range-popover input[type="date"]');
            ["2026-09-01", "2026-09-07"].forEach((value, i) => {
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(inputs[i], value);
              inputs[i].dispatchEvent(new Event("input", { bubbles: true }));
            });
          });
          const previousUrl = page.url();
          await page.evaluate(() => [...document.querySelectorAll(".date-range-popover button")].find(el => el.textContent.trim() === "应用范围").click());
          await page.waitForFunction(() => !document.querySelector(".date-range-popover"));
          await page.waitForFunction(() => document.querySelector(".date-range-summary").textContent.includes("2026/09/01"));
          if (module === "live-comparison") {
            assert.ok(page.url().includes("startDate=2026-09-01"));
          } else {
            assert.equal(page.url(), previousUrl, "streamer range stays draft until applied");
            assert.ok(await page.$(".comparison-filter-pending"));
          }
          let morePopover = null;
          if (module === "live-comparison") {
            await page.evaluate(() => [...document.querySelectorAll(".date-range-options button")].find(el => el.textContent.trim() === "更多").click());
            await page.waitForSelector(".date-range-more-navigation");
            await page.evaluate(() => [...document.querySelectorAll(".date-range-more-navigation button")].find(el => el.textContent.trim() === "自然日").click());
            morePopover = await page.$eval(".date-range-popover", el => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, scrollWidth: el.scrollWidth, width: el.clientWidth }; });
            assert.ok(morePopover.left >= 0 && morePopover.right <= width + 1, "more popup inside viewport");
            assert.ok(morePopover.scrollWidth <= morePopover.width + 1, "more popup content fits");
            await page.screenshot({ path: path.join(output, id + "-more.png") });
          }
          checks.push({ id, geometry, popover, morePopover });
          await page.close();
        }
      }
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, "result.json"), JSON.stringify({ status: "passed", checks, errors }, null, 2));
    console.log(JSON.stringify({ status: "passed", cases: checks.length, output }));
  } catch (error) {
    fs.writeFileSync(path.join(output, "result.json"), JSON.stringify({ status: "failed", checks, errors, failure: error.stack }, null, 2));
    throw error;
  } finally { await browser.close(); }
}
run().catch(error => { console.error(output, error); process.exitCode = 1; });
