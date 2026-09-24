const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const Scheduler = require('../extensions/qianchuan-material-capture/capture-lab-scheduler-controller');
const Upload = require('../extensions/qianchuan-material-capture/capture-upload-controller');
const extension = path.resolve(__dirname, '../extensions/qianchuan-material-capture');
const tab = { id: 17, windowId: 1, title: '素材', url: 'https://qianchuan.jinritemai.com/uni-prom/detail?adId=1' };
const profile = { id: 'qianchuan_material', label: '千川素材页', defaultTabs: ['video'], sameTargetUrl: (a, b) => a === b };

test('actual popup registers and updates stable scope through scheduler storage and upload', async () => {
  const storage = {};
  const messages = [], uploads = [], pageErrors = [];
  let failConnections = false;
  let connections = [
    { connectionId: 71, accountId: 7, roomName: '水泵', accountName: '同名账号', sourceType: 'qianchuan', bindingStatus: 'bound' },
    { connectionId: 81, accountId: 8, roomName: '水泵', accountName: '同名账号', sourceType: 'qianchuan', bindingStatus: 'bound' },
    { connectionId: 91, accountId: 9, roomName: '水泵', accountName: '罗盘账号', sourceType: 'compass', bindingStatus: 'bound' },
    { connectionId: 92, roomName: '水泵', accountName: '旧账号', sourceType: 'qianchuan', bindingStatus: 'bound' },
    { connectionId: 93, accountId: 10, roomName: '水泵', accountName: '已解绑', sourceType: 'qianchuan', bindingStatus: 'unbound' },
  ];
  const alarms = { clear: async () => {}, create: async () => {} };
  const scheduler = Scheduler.create({
    chrome: { storage: { local: { get: async () => structuredClone(storage), set: async data => Object.assign(storage, structuredClone(data)) } } },
    activeTab: async () => tab, alarmApi: () => alarms, requireAlarmApi: () => alarms,
    autoFollowProfileIds: new Set(), captureLabExecutorsKey: 'executors', captureLabConfigKey: 'legacy',
    captureLabAlarmName: 'fixture', captureProfile: () => profile,
    defaultCaptureProfileId: profile.id, defaultCaptureIntervalMs: 3600000,
    defaultCaptureScheduleMode: 'hourly', defaultCaptureScheduleMinute: 0,
    isSupportedCaptureUrl: url => url === tab.url,
  });
  const upload = Upload.create({
    browserExtensionVersion: () => 'fixture', captureProfile: () => profile,
    resolveBrowserSessionWorkstation: async () => ({ id: 'fixture-device', credential: 'fixture-proof' }),
    resolveUploadScope: async input => {
      const saved = (await scheduler.getCaptureLabExecutors()).find(item => item.id === input.executorInstanceId);
      return { accountId: saved?.accountId, connectionId: saved?.connectionId };
    },
    requestJson: async (url, options) => { uploads.push({ url, options }); return { accepted: true }; },
  });
  const browser = await puppeteer.launch({
    executablePath: process.env.PROFILE_TEST_BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(fs.existsSync),
    headless: true, args: ['--disable-background-networking', '--no-sandbox'],
  });
  try {
    for (const width of [1440, 390]) {
      storage.executors = [{ id: 'legacy', profileId: profile.id, roomName: '水泵', accountName: '同名账号', pageUrl: tab.url, enabled: false }];
      const page = await browser.newPage();
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.setViewport({ width, height: 1000 });
      await page.exposeFunction('runtimeFixture', async message => {
        messages.push(message);
        if (message.type === 'EXECUTOR_STATUS') return { ok: true, captureProfiles: [profile],
          scheduleRooms: [{ name: '水泵', accountNames: ['同名账号'] }], captureLabExecutors: await scheduler.getCaptureLabExecutors() };
        if (message.type === 'BROWSER_SESSION_CONNECTIONS_GET')
          return failConnections ? { ok: false, error: '设备已撤销' } : { ok: true, data: connections };
        if (message.type === 'CAPTURE_LAB_REGISTER')
          return { ok: true, data: await scheduler.registerCaptureLabExecutor(message.payload) };
        return { ok: true, data: {} };
      });
      await page.setContent(fs.readFileSync(path.join(extension, 'popup.html'), 'utf8').replace(/<script[^>]*src="[^"]+"[^>]*><\/script>/g, ''));
      await page.evaluate(tab => {
        window.chrome = {
          tabs: { query: async () => [tab], sendMessage: (_id, _message, callback) => callback?.({ ok: true, data: {} }) },
          runtime: { getManifest: () => ({ version: 'fixture' }),
            sendMessage: (message, callback) => window.runtimeFixture(message).then(callback).catch(error => callback({ ok: false, error: error.message })) },
        };
      }, tab);
      await page.addScriptTag({ path: path.join(extension, 'live-dashboard-page-scope.js') });
      await page.addScriptTag({ path: path.join(extension, 'popup.js') });
      await page.waitForSelector('[data-update-instance="legacy"]');
      await page.click('#labSetupPanel > summary');
      assert.equal(await page.$eval('#labAccountName', el => el.value), '', 'legacy names must not auto-bind');
      const options = await page.$$eval('#labAccountName option', items => items.map(item => ({ value: item.value, label: item.textContent })));
      assert.deepEqual(options.map(item => item.value), ['', '71', '81']);
      assert.ok(options[1].label.includes('7') && options[2].label.includes('8'));
      const initialCount = messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length;
      await page.click('#labRegisterButton');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('请明确选择'));
      assert.equal(messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length, initialCount);
      // Also exercise a fresh executor, not only updating a historical name-only row.
      storage.executors = [];
      await page.evaluate(() => loadStatus());
      await page.select('#labAccountName', '71');
      const before = messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length;
      await page.click('#labRegisterButton');
      await page.waitForFunction(() => !document.querySelector('#labRegisterButton').disabled);
      assert.match(await page.$eval('#status', el => el.textContent), /注册成功/);
      const registration = messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER')[before].payload;
      assert.equal(registration.accountId, 7);
      assert.equal(registration.connectionId, 71);
      let saved = (await scheduler.getCaptureLabExecutors())[0];
      assert.notEqual(saved.id, 'legacy');
      assert.equal(saved.connectionId, 71, 'normalization and storage must retain exact connection');
      assert.equal(saved.enabled, false);
      await upload.uploadFormalCapture({ ...saved, executorInstanceId: saved.id, accountId: 999, connectionId: 999 });
      assert.equal(uploads.at(-1).options.body.accountId, 7);
      assert.equal(uploads.at(-1).options.body.connectionId, 71);
      await page.select('#labAccountName', '81');
      await page.click('[data-update-instance]');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('绑定已修改'));
      saved = (await scheduler.getCaptureLabExecutors())[0];
      assert.equal(saved.accountId, 8);
      assert.equal(saved.connectionId, 81);
      await page.waitForFunction(() => document.querySelector('#labAccountName').value === '81');
      await upload.uploadFormalCapture({ ...saved, executorInstanceId: saved.id });
      assert.equal(uploads.at(-1).options.body.accountId, 8);
      assert.equal(uploads.at(-1).options.body.connectionId, 81);
      if (process.env.REGISTRATION_SCREENSHOTS) await page.screenshot({ path: path.resolve('output', 'material-registration-selected-' + width + '.png'), fullPage: true });
      // Same connection ID reassigned to another account must not be silently accepted.
      const count = messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length;
      connections[1].accountId = 18;
      await page.click('[data-update-instance]');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('连接已变化'));
      assert.equal(messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length, count);
      assert.equal((await scheduler.getCaptureLabExecutors())[0].accountId, 8);
      connections[1].accountId = 8;
      await page.select('#labAccountName', '71');
      const removed = connections.shift();
      await page.click('[data-update-instance]');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('连接已变化'));
      assert.equal(messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length, count);
      connections.unshift(removed);
      await page.evaluate(() => loadStatus());
      failConnections = true;
      await page.select('#labAccountName', '71');
      await page.click('#labRegisterButton');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('设备已撤销'));
      assert.equal(messages.filter(m => m.type === 'CAPTURE_LAB_REGISTER').length, count);
      failConnections = false;
      // This desktop extension has a pre-existing fixed-width popup; check controls
      // within its own canvas also at a narrow viewport, without changing layout.
      const geometry = await page.$eval('#labAccountName', el => {
        const a = el.getBoundingClientRect(), b = document.body.getBoundingClientRect();
        return { left: a.left >= b.left, right: a.right <= b.right };
      });
      assert.deepEqual(geometry, { left: true, right: true });
      if (process.env.REGISTRATION_SCREENSHOTS) await page.screenshot({ path: path.resolve('output', 'material-registration-' + width + '.png'), fullPage: true });
      await page.close();
    }
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});
