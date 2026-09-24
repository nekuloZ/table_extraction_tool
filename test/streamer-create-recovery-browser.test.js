const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const puppeteer = require('puppeteer-core');

test('T4b2b actual management page restores original form across navigation, reload and employee changes', { timeout: 120000 }, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', { paths: [frontend] }));
  const bundle = await esbuild.build({ stdin: { resolveDir: frontend, loader: 'jsx', contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BrowserRouter,Routes,Route,Link} from 'react-router-dom';
    import {StreamersView} from './src/views/StreamersView';
    function App(){return <BrowserRouter><Link data-test-leave to='/away'>离开模块</Link>
      <Routes><Route path='/streamers' element={<StreamersView/>}/>
        <Route path='*' element={<Link data-test-return to='/streamers'>返回管理页</Link>}/></Routes></BrowserRouter>}
    createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
  ` }, bundle: true, write: false, outfile:'create-recovery-test.js', format: 'iife', jsx: 'automatic', alias: { '@': path.join(frontend, 'src') },
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env.VITE_API_BASE': '""', 'import.meta.env.VITE_DEMO_MODE': 'false' } });
  const css = fs.readdirSync(path.join(frontend, 'dist/assets')).filter(f => f.endsWith('.css'))
    .map(f => fs.readFileSync(path.join(frontend, 'dist/assets', f), 'utf8')).join('\n');
  const csrf = 'c'.repeat(43);
  let owner = '8', posts = [], row = null, receipts = new Map(), loseFirst = true, readFailure = 0, expireAfterRead = false;
  let products = [], commitFirst = true;
  const app = express(); app.use(express.json());
  app.get('/test.js', (req, res) => res.type('js').send(bundle.outputFiles[0].text));
  app.get('/test.css', (req, res) => res.type('css').send(css));
  app.get(['/streamers', '/away', '/login'], (req, res) => res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="workbench-employee-auth" content="enabled"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  app.get('/api/auth/me', (req, res) => owner ? res.json({ data: { user: { id: owner, name: '员工' }, expiresAt: Date.now() + 600000, csrfToken: csrf } }) : res.status(401).json({ error: 'expired' }));
  app.get('/api/schedules/operating-products', (req, res) => res.json({ data: products }));
  app.get('/api/schedules/streamers', (req, res) => {
    if (readFailure) { readFailure--; return res.status(503).json({ error: '当前档案读回失败' }); }
    if (expireAfterRead) { owner = null; expireAfterRead = false; }
    res.json({ data: row ? [row] : [] });
  });
  app.post('/api/schedules/streamers', (req, res) => {
    if (!owner || req.get('X-CSRF-Token') !== csrf) return res.status(403).json({ error: 'forbidden' });
    posts.push({ body: req.body, owner });
    const replayed = receipts.has(req.body.requestId);
    if (loseFirst && !commitFirst) { loseFirst = false; return res.status(503).json({ error: '提交后响应丢失' }); }
    // Mirrors the server boundary: replay first; only a new write validates current products.
    if (!replayed && req.body.productIds.some(id => !products.some(product => product.id === id)))
      return res.status(409).json({ code: 'SCHEDULE_PRODUCT_CONFLICT', error: '品不存在，请刷新后重新选择' });
    if (!replayed) {
      receipts.set(req.body.requestId, { id: 7, revision: 1 });
      row = { id: 7, name: '服务端当前姓名', revision: 3, notes: '服务端当前备注', productIds: [1], isActive: true, cooperationStatus: 'trialing' };
    }
    if (loseFirst) { loseFirst = false; return res.status(503).json({ error: '提交后响应丢失' }); }
    readFailure = 1;
    res.json({ data: { operation: { operationId: req.body.requestId, resultRevision: 1, replayed }, streamer: receipts.get(req.body.requestId) } });
  });
  app.get('/api/events', (req, res) => { res.set('Content-Type', 'text/event-stream'); res.write(': ready\n\n'); req.on('close', () => res.end()); });
  app.get('/api/{*path}', (req, res) => res.json({ data: [] }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ executablePath: process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    for (const [width, committed] of [[1440, true], [390, true], [1440, false], [390, false]]) await t.test('viewport ' + width + ' committed=' + committed, async () => {
      owner = '8'; posts = []; row = null; receipts = new Map(); loseFirst = true; readFailure = 0; expireAfterRead = false;
      products = [{ id: 1, name: '水泵' }, { id: 2, name: '吹风机' }]; commitFirst = committed;
      const page = await browser.newPage(); page.setDefaultTimeout(8000); await page.setViewport({ width, height: 1000 });
      page.on('dialog', dialog => dialog.accept()); const errors = []; page.on('pageerror', error => errors.push(error.message));
      try {
      await page.goto(base + '/streamers');
      // Without intervening input, initial focus and cancel return still work.
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(el => el.textContent.trim() === '新建主播'));
      await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === '新建主播').focus());
      await holdAnimationFrames(page);
      await clickText(page, '新建主播');
      await page.waitForFunction(() => window.testHeldFrames.size > 0);
      await page.evaluate(() => window.testFlushFrames());
      assert.equal(await page.evaluate(() => document.activeElement?.maxLength), 40, 'idle open focuses name');
      await clickText(page, '取消');
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === '新建主播');
      // Hold initial focus until the user is already typing, rather than relying on machine timing.
      await holdAnimationFrames(page);
      await clickText(page, '新建主播');
      await typeVisible(page, 'input[maxlength="40"]', '恢复测试主播');
      await clickText(page, '水泵', 'form button');
      await setVisibleValue(page, 'form select', 'trialing');
      await setVisibleValue(page, 'input[type=date]', '2026-09-23');
      await typeVisible(page, 'input[maxlength="200"]', '仅原员工的请求备');
      assert.ok(await page.evaluate(() => window.testHeldFrames.size > 0), 'initial focus frame is pending');
      await page.evaluate(() => window.testFlushFrames());
      assert.equal(await page.evaluate(() => document.activeElement?.maxLength), 200,
        'delayed initial focus must not steal focus from notes');
      await page.keyboard.type('注');
      const expected = { name: '恢复测试主播', notes: '仅原员工的请求备注', stage: 'trialing', startDate: '2026-09-23' };
      assert.deepEqual(await formValues(page), expected, 'values before first POST');
      await clickText(page, '保存'); await textAppears(page, '提交后响应丢失');
      await textAppears(page, '原请求已保留在本标签页');
      assert.equal(posts.length, 1); const original = posts[0];
      const { requestId, ...sentValues } = original.body;
      assert.match(requestId, /^[0-9a-f-]{36}$/i);
      assert.deepEqual(sentValues, { ...expected, productIds: [1] }, 'actual HTTP body');
      const stored = await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8'));
      assert.deepEqual(JSON.parse(stored).body, original.body, 'tab backup equals submitted request');
      assert.ok(!stored.includes('csrfToken') && !stored.includes('expiresAt'));
      await page.evaluate(() => document.querySelector('[data-test-leave]').click());
      await page.waitForSelector('[data-test-return]');
      await page.click('[data-test-return]');
      await restored(page, '恢复测试主播'); assert.equal(posts.length, 1);
      assert.deepEqual(await formValues(page), expected, 'SPA restores every original field');
      await page.reload(); await restored(page, '恢复测试主播'); assert.equal(posts.length, 1);
      assert.deepEqual(await formValues(page), expected, 'reload restores every original field');
      products = [{ id: 2, name: '吹风机' }];
      await page.reload(); await restored(page, '恢复测试主播');
      assert.equal(await saveDisabled(page), false, 'missing catalog product must not block original request reconciliation');
      await textAppears(page, '原归属品已不在可用字典中（ID：1）');
      await textAppears(page, '请保留请求编号人工核查，勿另建请求');
      const formProductStates = await page.evaluate(() => [...document.querySelectorAll('form button[aria-pressed]')]
        .filter(el => el.getClientRects().length && el.textContent.trim() === '吹风机').map(el => el.disabled));
      assert.equal(formProductStates.length, 1, 'the original form must contain the replacement product option');
      assert.deepEqual(formProductStates, [true],
        'a pending request cannot switch to another product');
      assert.deepEqual(await formValues(page), expected);
      assert.equal(posts.length, 1, 'catalog changes cannot auto-submit');
      if (!committed) {
        await clickText(page, '保存'); await textAppears(page, '品不存在，请刷新后重新选择');
        assert.equal(posts.length, 2); assert.deepEqual(posts[1], original);
        assert.equal(receipts.size, 0); assert.equal(row, null);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), stored);
        await page.reload(); await restored(page, '恢复测试主播');
        await clickText(page, '保存'); await textAppears(page, '品不存在，请刷新后重新选择');
        assert.equal(posts.length, 3); posts.forEach(post => assert.deepEqual(post, original));
        assert.equal(receipts.size, 0); assert.equal(row, null);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), stored);
        assert.deepEqual(errors, []);
        return;
      }
      // Actual identity reads gate storage restoration; a different employee gets no previous request.
      owner = '9'; await page.reload(); await textAppears(page, '服务端当前姓名');
      await page.waitForFunction(() => !document.body.textContent.includes('正在核对创建请求所属员工'));
      assert.equal(await page.evaluate(() => document.body.textContent.includes('请求编号：')), false);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('input')].some(el => el.value === '仅原员工的请求备注')), false);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), stored);
      owner = null; await page.reload(); await textAppears(page, '暂时无法核验创建请求所属员工'); assert.equal(posts.length, 1);
      owner = '8'; await clickText(page, '重试核对创建请求'); await restored(page, '恢复测试主播');
      // Restoring or re-login never sends automatically. Explicit retry gets a receipt but readback fails.
      await clickText(page, '保存'); await textAppears(page, '当前档案读回失败');
      await textAppears(page, '已收到创建回执'); assert.equal(posts.length, 2); assert.deepEqual(posts[1], original);
      products = [];
      await page.reload(); await textAppears(page, '已收到创建回执'); await restored(page, '恢复测试主播');
      assert.equal(posts.length, 2);
      assert.equal(await saveDisabled(page), false, 'confirmed receipt remains readable without current products');
      const output = path.resolve(__dirname, '../output/playwright/streamer-t4b2c'); fs.mkdirSync(output, { recursive: true });
      await page.screenshot({ path: path.join(output, 'recovered-' + width + '.png'), fullPage: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      expireAfterRead = true;
      await clickText(page, '保存');
      await textAppears(page, '暂时无法核验创建请求所属员工');
      assert.notEqual(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), null,
        'final identity check failure must retain the confirmed request, not permit a new create');
      assert.equal(posts.length, 2);
      owner = '8'; await clickText(page, '重试核对创建请求');
      await clickText(page, '保存');
      await page.waitForFunction(() => sessionStorage.getItem('workbench:streamer-create:v1:8') === null);
      // Existing success feedback lives in the collapsed message drawer, not an always-visible toast.
      await page.waitForSelector('[aria-controls="pending-message-drawer"]');
      await page.evaluate(() => document.querySelector('[aria-controls="pending-message-drawer"]').click());
      await textAppears(page, '已核对主播');
      assert.equal(posts.length, 2); assert.equal(receipts.size, 1);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), null);
      // A corrupt existing record blocks another creation and remains available for diagnosis.
      await page.evaluate(() => sessionStorage.setItem('workbench:streamer-create:v1:8', '{broken'));
      await page.reload(); await textAppears(page, '备份无法读写或已损坏');
      assert.equal(posts.length, 2);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('workbench:streamer-create:v1:8')), '{broken');
      assert.deepEqual(errors, []);
      } catch (error) {
        console.log('recovery failure diagnostics', width, await page.evaluate(() => ({ text: document.body.innerText.slice(-4500),
          inputs: [...document.querySelectorAll('input')].map(el => ({ value: el.value, disabled: el.disabled, visible: !!el.getClientRects().length })) })));
        throw error;
      } finally { await page.close(); }
    });
  } finally { await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
async function textAppears(page, text) { await page.waitForFunction(text => document.body.textContent.includes(text), {}, text); }
async function saveDisabled(page) {
  return page.evaluate(() => [...document.querySelectorAll('button[type=submit]')].find(el => el.getClientRects().length)?.disabled);
}
async function holdAnimationFrames(page) {
  await page.evaluate(() => {
    const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
    const frames = window.testHeldFrames = new Map(); let nextId = -1;
    window.requestAnimationFrame = callback => { const id = nextId--; frames.set(id, callback); return id; };
    window.cancelAnimationFrame = id => frames.has(id) ? frames.delete(id) : cancel.call(window, id);
    window.testFlushFrames = () => {
      window.requestAnimationFrame = request; window.cancelAnimationFrame = cancel;
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(performance.now()));
    };
  });
}
async function formValues(page) {
  return page.evaluate(() => {
    const value = selector => [...document.querySelectorAll(selector)].find(el => el.getClientRects().length)?.value;
    return { name: value('input[maxlength="40"]'), notes: value('input[maxlength="200"]'),
      stage: value('form select'), startDate: value('input[type=date]') };
  });
}
async function restored(page, name) {
  await page.waitForFunction(name => [...document.querySelectorAll('input[maxlength="40"]')].some(el => el.getClientRects().length && el.value === name && el.disabled), {}, name);
  await textAppears(page, '原请求已保留在本标签页');
}
async function clickText(page, text, selector = 'button') {
  await page.waitForFunction((text, selector) => [...document.querySelectorAll(selector)].some(el => el.getClientRects().length && el.textContent.trim() === text && !el.disabled), {}, text, selector);
  await page.evaluate((text, selector) => [...document.querySelectorAll(selector)].find(el => el.getClientRects().length && el.textContent.trim() === text && !el.disabled).click(), text, selector);
}
async function typeVisible(page, selector, text) {
  const handle = await page.evaluateHandle(selector => [...document.querySelectorAll(selector)].find(el => el.getClientRects().length), selector);
  await handle.asElement().type(text); await handle.dispose();
}
async function setVisibleValue(page, selector, value) {
  await page.evaluate((selector, value) => {
    const el = [...document.querySelectorAll(selector)].find(el => el.getClientRects().length);
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, selector, value);
}
