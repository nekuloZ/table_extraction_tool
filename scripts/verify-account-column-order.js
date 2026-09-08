const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const puppeteer = require("puppeteer-core");
const output = path.resolve(__dirname, "../output/account-column-order-" + Date.now());
fs.mkdirSync(output, { recursive: true });
async function run() {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const results = [], errors = [];
  try {
    for (const source of ["live", "qianchuan"]) for (const width of [1440, 390]) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.message));
      await page.setViewport({ width, height: 1000 });
      const key = `live-comparison.table.product-accounts-${source}-901`;
      const expected = source === "live" ? ["accountName", "trafficVolume", "traffic", "business", "orders", "quality", "delivery", "roi"] : ["accountName", "trafficVolume", "traffic", "orders", "quality", "delivery", "cost"];
      await page.evaluateOnNewDocument((key, order) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ order: ["accountName", ...order.slice(1).reverse().filter(k => k !== "trafficVolume")], hidden: ["quality"], fixed: ["accountName"] }));
      }, key, expected);
      await page.goto(`http://127.0.0.1:5195/#/live-comparison?productId=901&source=${source}`, { waitUntil: "networkidle2" });
      const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
      const ready = () => page.waitForSelector(".product-account-section tbody tr");
      const open = async () => {
        await ready();
        await page.evaluate(() => {
          const section = document.querySelector(".product-account-section");
          section.scrollIntoView({ block: "start" });
          [...section.querySelectorAll("button")].find(el => el.textContent.trim() === "列设置").click();
        });
        await page.waitForSelector('.product-account-section [role="dialog"]');
      };
      const audit = () => page.evaluate(() => {
        const section = document.querySelector(".product-account-section");
        return {
          headers: [...section.querySelectorAll("thead th")].map(el => el.textContent.trim()),
          settings: [...section.querySelectorAll('[role="dialog"] [draggable="true"]')].map(el => ({ label: el.querySelector(":scope > span").textContent.trim(), visible: el.querySelector("input").checked })),
        };
      });
      await open();
      const migrated = await state();
      assert.deepEqual(migrated.order, expected);
      assert.deepEqual(migrated.hidden, ["quality"]);
      assert.deepEqual(migrated.fixed, ["accountName"]);
      assert.equal(migrated.orderVersion, "account-traffic-first-v1");
      let view = await audit();
      assert.deepEqual(view.headers, view.settings.filter(s => s.visible).map(s => s.label));
      assert.ok(view.settings.some(s => s.label.startsWith("曝光次数 /")));
      await page.screenshot({ path: path.join(output, `${source}-${width}-settings.png`) });
      for (const visible of [false, true]) {
        await page.evaluate(() => [...document.querySelectorAll('.product-account-section [role="dialog"] [draggable="true"]')].find(el => el.textContent.includes("曝光次数 /")).querySelector("input").click());
        await page.waitForFunction(value => [...document.querySelectorAll(".product-account-section thead th")].some(el => el.textContent.includes("曝光次数 /")) === value, {}, visible);
      }
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.product-account-section [role="dialog"] [draggable="true"]')];
        const from = rows.find(el => el.textContent.startsWith("消耗 /"));
        const to = rows.find(el => el.textContent.includes("曝光次数 /"));
        const dataTransfer = new DataTransfer();
        from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
        to.dispatchEvent(new DragEvent("dragover", { bubbles: true, dataTransfer }));
        to.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
        from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
      });
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).order[1] === "delivery", {}, key);
      await page.reload({ waitUntil: "networkidle2" });
      await open();
      assert.equal((await state()).order[1], "delivery");
      view = await audit();
      assert.deepEqual(view.headers, view.settings.filter(s => s.visible).map(s => s.label));
      await page.evaluate(() => [...document.querySelectorAll('.product-account-section [role="dialog"] button')].find(el => el.textContent.trim() === "默认").click());
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).order[1] === "trafficVolume", {}, key);
      assert.deepEqual((await state()).order, expected);
      results.push({ source, width, migrated, settingsAndHeadersMatch: true, toggleAndDragAndReload: true });
      await context.close();
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, "result.json"), JSON.stringify({ status: "passed", results, errors }, null, 2));
    console.log(JSON.stringify({ status: "passed", cases: results.length, output }));
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
