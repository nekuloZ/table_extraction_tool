// Isolated browser/UI acceptance. Actual built React + HTTP router; identity service is a fixed fixture.
// This is NOT real Feishu login, production access, or proof of business endpoint protection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const puppeteer = require('puppeteer-core');
const { createApp } = require('../src/app');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');
const { AuthError } = require('../src/domain/employee-auth');
const { createEmployeeAccess } = require('../src/middleware/employee-access');
const { csrfToken } = require('../src/auth/employee-http');

async function main() {
  const directory = path.resolve(__dirname, '../output/employee-login-ui', new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(directory, { recursive: true });
  const web = express();
  const server = await new Promise(resolve => { const instance = web.listen(0, '127.0.0.1', () => resolve(instance)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let mode = 'healthy', active = false, returnPath = '/', writes = 0, releaseRead = null;
  let businessWrites = 0;
  const sessionToken = 's'.repeat(43), state = 'a'.repeat(43), binding = 'b'.repeat(43);
  const service = {
    async startAuthorization(input) {
      returnPath = input.returnPath;
      return { url: origin + '/fixture-auth', bindingToken: binding, expiresAt: Date.now() + 300000 };
    },
    async finishAuthorization(input) {
      assert.equal(input.state, state); assert.equal(input.bindingToken, binding); assert.equal(input.code, 'fixture-code');
      if (mode === 'callback-denied') throw new AuthError('EMPLOYEE_IDENTITY_REJECTED', 403);
      active = true;
      return { token: sessionToken, expiresAt: Date.now() + 604800000, returnPath };
    },
    async readSession(token) {
      if (mode === 'hold') await new Promise(resolve => { releaseRead = resolve; });
      if (mode === 'unavailable') throw new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503);
      if (mode === 'denied') throw new AuthError('EMPLOYEE_INACTIVE', 403);
      if (!active || token !== sessionToken) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
      return { user: { id: '8', name: '验收员工（固定样本）' }, expiresAt: Date.now() + 604800000, validUntil: Date.now() + 300000 };
    },
    async logout() { writes++; if (mode === 'logout-failure') throw new AuthError('EMPLOYEE_AUTH_STORAGE_UNAVAILABLE', 503); active = false; },
  };
  web.get('/fixture-auth', (req, res) => res.redirect('/api/auth/feishu/callback?' + new URLSearchParams({ state, code: 'fixture-code' })));
  // A destination marker, not a fake business page; shared visual smoke verifies unchanged modules separately.
  web.get('/competitors', (req, res) => res.type('html').send('<main>UI gate destination marker</main>'));
  const schedule = express.Router();
  const streamers = [{ id: 7, name: '验收主播', isActive: true, cooperationStatus: 'full_time', roomIds: [1], roomNames: ['水泵直播间'], notes: '' }];
  schedule.get('/rooms', (req, res) => res.json({ data: [{ slotIndex: 1, name: '水泵直播间' }] }));
  schedule.get('/streamers', (req, res) => res.json({ data: streamers }));
  schedule.get('/streamers/identity-issues', (req, res) => res.json({ data: [] }));
  schedule.post('/streamers', (req, res) => {
    assert.equal(req.get('X-CSRF-Token'), csrfToken(sessionToken));
    businessWrites++;
    const row = { ...req.body, id: 8, isActive: true, roomNames: ['水泵直播间'] }; streamers.push(row); res.status(201).json({ data: row });
  });
  web.use(createApp({
    employeeAuthRouter: createEmployeeAuthRouter({ service, publicBaseUrl: origin, allowHttp: true }),
    employeeAccess: createEmployeeAccess({ service, publicBaseUrl: origin, allowHttp: true }),
    scheduleRouter: schedule,
  }));
  let browser;
  const screenshots = [], failures = [], checks = [];
  const ok = name => { checks.push(name); console.log('PASS ' + name); };
  try {
    browser = await puppeteer.launch({ executablePath: process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-first-run', '--disable-background-networking'] });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', req => { if (new URL(req.url()).origin === origin || req.url().startsWith('data:')) req.continue(); else { failures.push('Unexpected external request'); req.abort(); } });
    page.on('pageerror', error => failures.push(error.message));
    const wait = phase => page.waitForSelector(`[data-session-state="${phase}"]`, { timeout: 8000 });
    const destination = '/competitors?tab=benchmark&productId=1';
    const loginUrl = origin + '/login?' + new URLSearchParams({ returnPath: destination });
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(loginUrl); await wait('anonymous');
    assert.equal(await page.$eval('.employee-login-primary', el => new URL(el.href).searchParams.get('returnPath')), destination);
    await page.keyboard.press('Tab');
    assert.match(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), /主题/);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '飞书登录');
    await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
    assert.equal(page.url(), origin + destination);
    await page.goto(loginUrl); await wait('authenticated');
    const cookies = await browser.defaultBrowserContext().cookies();
    const cookie = cookies.find(c => c.name === 'wb_employee_session');
    assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, 'Lax');
    assert.ok(!(await page.evaluate(() => document.cookie)).includes('wb_employee'));
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(sessionToken));
    ok('keyboard authorization navigation, exact return path and actual HttpOnly cookie');

    // Actual built business view + api.js + employeeFetch + HTTP employee guard.
    await page.goto(origin + '/streamers');
    await page.waitForSelector('[aria-label="登录与退出"]');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(el => el.textContent.trim() === '新增主播'));
    await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === '新增主播').click());
    await page.waitForSelector('[aria-labelledby="streamer-edit-title"] input[type="text"]');
    await page.type('[aria-labelledby="streamer-edit-title"] input[type="text"]', '请求层验收主播');
    await page.evaluate(() => {
      const scope = document.querySelector('[aria-labelledby="streamer-edit-title"]');
      const room = [...scope.querySelectorAll('button')].find(el => el.textContent.trim() === '水泵直播间');
      if (room.getAttribute('aria-pressed') !== 'true') room.click();
    });
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-labelledby="streamer-edit-title"] button')].some(el => el.textContent.trim() === '保存' && !el.disabled));
    const savedResponse = page.waitForResponse(response => response.url() === origin + '/api/schedules/streamers' && response.request().method() === 'POST');
    await page.evaluate(() => [...document.querySelectorAll('[aria-labelledby="streamer-edit-title"] button')].find(el => el.textContent.trim() === '保存').click());
    assert.equal((await savedResponse).status(), 201);
    await page.waitForFunction(() => document.body.textContent.includes('请求层验收主播'));
    assert.equal(streamers.at(-1).name, '请求层验收主播');
    assert.equal(businessWrites, 1);
    ok('actual built business save sends CSRF through shared api and guarded HTTP exactly once');

    for (const width of [1440, 390, 320]) {
      await page.setViewport({ width, height: 900 });
      await page.goto(origin + '/streamers?query=' + encodeURIComponent('验收'));
      await page.waitForFunction(() => document.body.textContent.includes('请求层验收主播'));
      if (width < 768) {
        // The roster auto-selects its first result. On mobile that opens a modal
        // editor over the menu button; a coordinate click would close the editor.
        const closeEditor = '[role="dialog"][aria-modal="true"] [aria-label="关闭编辑抽屉"]';
        await page.waitForSelector(closeEditor, { visible: true });
        await page.click(closeEditor);
        await page.waitForSelector(closeEditor, { hidden: true });
        assert.equal(await page.$eval('[aria-label="打开导航"]', button => {
          const r = button.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === button;
        }), true, 'navigation button must be unobstructed, not merely present in DOM');
        await page.click('[aria-label="打开导航"]');
        await page.waitForSelector('[aria-label="打开导航"][aria-expanded="true"]');
        await page.waitForFunction(() => document.getElementById('workbench-sidebar').getBoundingClientRect().left >= 0);
      }
      await page.waitForSelector('[aria-label="登录与退出"]', { visible: true });
      const link = await page.$eval('[aria-label="登录与退出"]', el => {
        const r = el.getBoundingClientRect();
        return { href: el.href, left: r.left, right: r.right, width: r.width, height: r.height };
      });
      assert.ok(link.left >= 0 && link.right <= width && link.width >= 44 && link.height >= 44, JSON.stringify({ width, link }));
      assert.equal(new URL(link.href).searchParams.get('returnPath'), '/streamers?query=' + encodeURIComponent('验收'));
      const filename = width + '-workbench-session-entry.png';
      await page.screenshot({ path: path.join(directory, filename), fullPage: true }); screenshots.push(filename);
      await Promise.all([page.waitForNavigation(), page.click('[aria-label="登录与退出"]')]);
      await wait('authenticated');
    }
    ok('desktop/mobile session entry is visible, reachable and preserves exact workbench return path');
    await page.goto(loginUrl); await wait('authenticated');

    mode = 'logout-failure';
    await page.click('.employee-login-secondary');
    await page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent.includes('退出结果尚未确认'));
    assert.equal(active, true); assert.equal(writes, 1);
    assert.equal(await page.$eval('.employee-login-primary', el => el.disabled), true);
    mode = 'healthy';
    await page.click('.employee-login-secondary'); await wait('anonymous');
    assert.equal(writes, 2); assert.equal(active, false);
    assert.ok(!(await browser.defaultBrowserContext().cookies()).some(c => c.name === 'wb_employee_session'));
    await page.reload(); await wait('anonymous');
    ok('failed logout is not success; explicit retry clears actual cookie; reload stays logged out');

    // Establish a cookie once so authenticated, rejected, unavailable and slow states reach the real HTTP adapter.
    await Promise.all([page.waitForNavigation(), page.click('.employee-login-primary')]);
    for (const width of [1440, 390, 320]) {
      await page.setViewport({ width, height: width === 1440 ? 900 : 844 });
      for (const theme of ['light', 'dark']) {
        await page.goto(loginUrl); await wait('authenticated');
        await page.evaluate(t => localStorage.setItem('live-workbench.theme', t), theme);
        for (const phase of ['anonymous', 'authenticated', 'unavailable', 'denied']) {
          active = phase !== 'anonymous'; mode = ['unavailable', 'denied'].includes(phase) ? phase : 'healthy';
          await page.goto(loginUrl); await wait(phase);
          await page.evaluate(() => document.fonts.ready);
          const geometry = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth > innerWidth,
            controls: [...document.querySelectorAll('.employee-login :is(button,a)')].map(el => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height, left: r.left, right: r.right }; }),
          }));
          assert.equal(geometry.overflow, false, `${width}/${theme}/${phase}`);
          assert.ok(geometry.controls.every(r => r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= width));
          const filename = `${width}-${theme}-${phase}.png`;
          await page.screenshot({ path: path.join(directory, filename), fullPage: true }); screenshots.push(filename);
        }
        mode = 'healthy'; active = true;
      }
    }
    ok('24 desktop/mobile/320px light/dark state screenshots and geometry checks');

    mode = 'hold'; active = true; await page.goto(loginUrl); await wait('checking');
    assert.equal(await page.$eval('.employee-login-primary', el => el.disabled), true);
    await page.screenshot({ path: path.join(directory, 'loading.png'), fullPage: true }); screenshots.push('loading.png');
    mode = 'unavailable'; releaseRead(); await wait('unavailable');
    mode = 'healthy'; await page.click('.employee-login-primary'); await wait('authenticated');
    ok('loading does not enable entry; outage retry recovers authenticated state');

    active = false; mode = 'callback-denied'; await page.goto(loginUrl); await wait('anonymous');
    await Promise.all([page.waitForNavigation(), page.click('.employee-login-primary')]); await wait('anonymous');
    assert.equal(new URL(page.url()).search, '?error=EMPLOYEE_IDENTITY_REJECTED');
    assert.match(await page.$eval('[role="alert"]', el => el.textContent), /本公司/);
    assert.ok(!page.url().includes('fixture-code') && !page.url().includes('state='));
    ok('real callback HTML redirect displays sanitized fixed error without code/state');
    assert.deepEqual(failures, []);
    const report = { status: 'passed', checks, screenshots, identity: 'fixed service fixture; not real Feishu', production: 'untouched' };
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ status: 'passed', checks: checks.length, screenshots: screenshots.length, directory }));
  } catch (error) {
    if (browser) {
      const pages = await browser.pages(); const page = pages.at(-1);
      await page.screenshot({ path: path.join(directory, 'failure.png'), fullPage: true });
      console.error(JSON.stringify({ directory, businessWrites, pageErrors: failures,
        text: await page.evaluate(() => document.body.innerText.slice(-2400)) }));
    }
    throw error;
  } finally { if (releaseRead) releaseRead(); if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
