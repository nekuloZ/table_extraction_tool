const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

test('shared manual form preserves decimal typing and submits numeric values', { timeout: 60000 }, async () => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', { paths: [frontend] }));
  const bundle = await esbuild.build({
    stdin: { resolveDir: frontend, loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {ManualCalculationFlow} from './src/sheets/ManualCalculationFlow';
      const fields = [
        {key:'liveRevenue',label:'成交金额',kind:'currency',acceptsInput:true},
        {key:'qianchuanSpend',label:'千川消耗',kind:'currency',acceptsInput:true},
      ];
      createRoot(document.getElementById('root')).render(
        <ManualCalculationFlow initiallyOpen fields={fields}
          initialFieldKeys={fields.map(field => field.key)}
          onSubmit={payload => {window.submitted = payload;}} />
      );
    ` },
    alias: { '@': path.join(frontend, 'src') }, bundle: true, write: false,
    format: 'iife', jsx: 'automatic', outfile: 'manual-calculation.js',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const executablePath = process.env.PROFILE_TEST_BROWSER ||
    ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(fs.existsSync);
  assert.ok(executablePath, 'A browser is required');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setViewport({ width, height: 900 });
      await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>');
      for (const file of fs.readdirSync(path.join(frontend, 'dist/assets')).filter(name => name.endsWith('.css'))) {
        await page.addStyleTag({ content: fs.readFileSync(path.join(frontend, 'dist/assets', file), 'utf8') });
      }
      await page.addScriptTag({ content: bundle.outputFiles.find(file => file.path.endsWith('.js')).text });
      const revenue = '[aria-label="修正 成交金额"]';
      const spend = '[aria-label="修正 千川消耗"]';
      await page.waitForSelector(revenue);
      await page.type(revenue, '12.');
      assert.equal(await page.$eval(revenue, input => input.value), '12.');
      await page.type(revenue, '5');
      await page.type(spend, '.');
      await page.type('textarea', '按后台数据修正');
      assert.equal(await page.$eval(spend, input => input.value), '.');
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')]
        .find(button => button.textContent.includes('保存并采用修正')).disabled), true);
      await page.focus(spend);
      await page.keyboard.press('Backspace');
      await page.type(spend, '0.05');
      assert.equal(await page.$eval(spend, input => input.value), '0.05');
      await page.evaluate(() => [...document.querySelectorAll('button')]
        .find(button => button.textContent.includes('保存并采用修正')).click());
      await page.waitForFunction(() => window.submitted !== undefined);
      assert.deepEqual(await page.evaluate(() => window.submitted), {
        basePatch: { liveRevenue: 12.5, qianchuanSpend: 0.05 },
        reason: '按后台数据修正',
      });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
