const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const dir = path.join(__dirname, '../extensions/qianchuan-material-capture');
const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
const statuses = ['idle', 'waiting_end', 'scheduled', 'due_now', 'retrying', 'preparing_snapshot',
  'waiting_snapshot', 'submitting', 'pending', 'submitted', 'protected', 'recovered_manually',
  'attention', 'failed', 'unready', 'unbound', 'future_status'];
const expected = require('../extensions/qianchuan-material-capture/sheet-submission-presentation');

// Offline browser: only Chrome messaging/storage are fixture boundaries. Real model,
// DOM, CSS and renderers run unchanged; a test-only closure hook supplies display state.
test('real popup and drawer render shared states at wide/narrow widths; all injection lists reload', { timeout: 60000 }, async () => {
  const executablePath = process.env.PROFILE_TEST_BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(fs.existsSync);
  assert.ok(executablePath, 'Browser required for presentation acceptance');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  const errors = [];
  const output = path.join(__dirname, '../.runtime/sheet-status-browser');
  fs.mkdirSync(output, { recursive: true });
  try {
    async function pageAt(url) {
      const page = await browser.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.setRequestInterception(true);
      page.on('request', request => request.respond({ status: 200, contentType: 'text/html', body: '<html><body></body></html>' }));
      await page.goto(url);
      await page.evaluate(() => {
        const response = { ok: true, data: {}, captureProfiles: [], captureLabExecutors: [] };
        globalThis.chrome = {
          runtime: { id: 'fixture', getManifest: () => ({ version: 'test' }), getURL: () => 'data:text/css,',
            onMessage: { addListener() {}, removeListener() {} },
            sendMessage: (_message, callback) => { callback?.(response); return Promise.resolve(response); } },
          tabs: { query: async () => [{ id: 1, url: location.href }], sendMessage: async () => response },
          storage: { local: { get: async () => ({}), set: async () => ({}), remove: async () => ({}) }, sync: { get: async () => ({}) } },
        };
      });
      return page;
    }
    const popup = await pageAt('https://fixture.invalid/popup');
    const html = read('popup.html');
    await popup.setContent(html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ''));
    const popupFiles = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
    for (const file of popupFiles) await popup.addScriptTag({ content: read(file) });
    const manifestFiles = JSON.parse(read('manifest.json')).content_scripts.find(entry => entry.js.includes('content-script.js')).js;
    const dynamic = file => JSON.parse(read(file).match(/const CONTENT_SCRIPT_FILES = (\[[^\n]+\]);/)[1]);
    for (const [mode, files] of [['static', manifestFiles], ['background', dynamic('background.js')], ['popup', dynamic('popup.js')]]) {
      for (const source of ['compass', 'qianchuan']) {
        const page = await pageAt(`https://${source}.jinritemai.com/${source === 'compass' ? 'screen/live/shop' : 'uni-prom/detail'}?fixture=1`);
        for (let pass = 0; pass < 2; pass++) {
          for (const file of files) {
            let code = read(file);
            if (file === 'content-script.js') {
              const marker = 'initialization.status = "ready";';
              assert.equal(code.split(marker).length, 2);
              code = code.replace(marker, `globalThis.renderSheetStatusFixture = status => {
                const sourceType = liveDashboardPageSourceType();
                liveDashboardBindingState.sources = [{ id: "fixture", sourceType, accountId: 1, accountName: "验收账号", roomName: "验收直播间", bindingStatus: "bound", pageUrl: location.href }];
                liveDashboardBindingState.selectedSourceId = "fixture";
                liveDashboardBindingState.executors = [{ id: "fixture", accountId: 1, profileId: sourceType === "compass" ? "compass_live_dashboard" : "qianchuan_dashboard", pageUrl: location.href }];
                const drawer = ensureLiveDashboardDrawer();
                drawer.setView("data"); drawer.setOpen(true);
                liveDashboardBindingState.submission = { autoUpload: { current: { status } } };
                renderLiveDashboardBinding();
              }; ${marker}`);
            }
            await page.addScriptTag({ content: code });
          }
        }
        for (const width of [1280, 390]) {
          await page.setViewport({ width, height: 900 });
          await popup.setViewport({ width, height: 900 });
          for (const status of statuses) {
            await popup.evaluate(status => renderLiveDashboardAutoUploadSummary({ connected: true, autoUpload: { current: { sheetId: 1, status } } }), status);
            await page.evaluate(status => renderSheetStatusFixture(status), status);
            await page.waitForFunction(() => {
              const el = document.getElementById('jarvis-live-dashboard-drawer').shadowRoot.querySelector('.auto-upload-badge');
              const box = el.getBoundingClientRect();
              return box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1;
            }, { timeout: 3000 });
            const badge = await page.evaluate(() => {
              const el = document.getElementById('jarvis-live-dashboard-drawer').shadowRoot.querySelector('.auto-upload-badge');
              const box = el.getBoundingClientRect();
              return { label: el.textContent, tone: el.className.split(' ').slice(1).join(' '), left: box.left, right: box.right, width: innerWidth, visible: box.width > 0 && box.height > 0 };
            });
            const popupBadge = await popup.$eval('#liveDashboardAutoUploadBadge', el => ({ label: el.textContent, tone: el.className.split(' ').slice(1).join(' '), clipped: el.scrollWidth > el.clientWidth }));
            const [label, tone] = expected.present(status);
            assert.equal(badge.label, label, `${source}/${mode}/${status}`);
            assert.equal(badge.tone, tone);
            assert.equal(badge.visible, true, `${source}/${mode}/${status} must be visible`);
            assert.equal(popupBadge.label, label);
            assert.equal(popupBadge.tone, tone);
            assert.equal(popupBadge.clipped, false);
            assert.ok(badge.left >= 0 && badge.right <= badge.width + 1, `badge fits ${width}`);
          }
          if (mode === 'static' && source === 'compass') {
            await page.screenshot({ path: path.join(output, `drawer-${width}.png`) });
            await popup.screenshot({ path: path.join(output, `popup-${width}.png`) });
          }
        }
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
