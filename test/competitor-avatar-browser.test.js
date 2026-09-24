const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const puppeteer = require("puppeteer-core");

test("actual account cell recovers from expired avatar after save on desktop and mobile", async () => {
  const frontend = path.resolve(__dirname, "../frontend/dashboard");
  const esbuild = require(require.resolve("esbuild", { paths: [frontend] }));
  const bundle = await esbuild.build({
    stdin: { contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {buildCompetitorAnalysisColumns} from './src/competitors/analysis/competitorAnalysisTable.jsx';
      const root = createRoot(document.getElementById('root'));
      const column = buildCompetitorAnalysisColumns({classificationState:'ready', isEvidenceExpanded:()=>false})[0];
      window.renderAvatar = url => root.render(column.format(null, {key:'account1',displayName:'头像验收目标',profileAvatar:url,detailRows:[]}));
    `, resolveDir: frontend, loader: "jsx" },
    alias: { "@": path.join(frontend, "src") }, jsx: "automatic", bundle: true, write: false, format: "iife",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const executablePath = process.env.PROFILE_TEST_BROWSER || ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].find(fs.existsSync);
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--disable-background-networking", "--no-sandbox"] });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage();
      await page.setViewport({ width, height: 800 });
      await page.setRequestInterception(true);
      page.on("request", req => req.url().includes("?v=2")
        ? req.respond({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=", "base64") })
        : req.respond({ status: 403, contentType: "text/plain", body: "expired" }));
      await page.setContent('<base href="https://avatar-test.invalid/"><div id="root"></div>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.evaluate(() => window.renderAvatar("/expired.png"));
      await page.waitForFunction(() => document.querySelector("#root")?.textContent.includes("头像验收目标") && !document.querySelector("img"));
      await page.evaluate(() => window.renderAvatar("/api/competitors/collection/avatars/account1?v=2"));
      await page.waitForFunction(() => document.querySelector("img")?.naturalWidth > 0);
      assert.equal(await page.$eval("img", img => img.naturalWidth), 1);
      await page.close();
    }
  } finally { await browser.close(); }
});
