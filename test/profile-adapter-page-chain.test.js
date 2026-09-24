const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const Controller = require('../extensions/qianchuan-material-capture/collector-page-capture-controller');
const extension = path.join(__dirname, '../extensions/qianchuan-material-capture');
const background = fs.readFileSync(path.join(extension, 'background.js'), 'utf8');
const files = JSON.parse(background.match(/const CONTENT_SCRIPT_FILES = (\[[^\n]+\]);/)[1]);
const version = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8')).version;

// Actual content entry, message handler, metadata adapter, coordinator, table parser and
// worker controller execute unchanged. Platform DOM/network and Chrome APIs are fixtures.
// The supplied card is a retained enterprise sample; the creator variation is synthetic.
for (const targetKind of ['creator', 'enterprise']) {
  test(targetKind + ' actual page messages pair metadata and run original paginated table capture', async () => {
    const browser = await puppeteer.launch({
      executablePath: process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless: true, args: ['--disable-background-networking', '--no-sandbox'],
    });
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const uid = targetKind === 'creator' ? 'v2_creator_fixture' : 'enterprise_fixture';
      const name = targetKind === 'creator' ? '达人样本' : '华强北超级吹风机工厂';
      const profileUrl = 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=' + uid;
      const card = fs.readFileSync(path.join(__dirname, 'fixtures/buyin-profile-card.html'), 'utf8')
        .replaceAll('华强北超级吹风机工厂', name);
      const html = '<html><head><meta charset="utf-8"><title>巨量百应Buyin</title></head><body>' +
        '<h1>其他信息达人抖音主页</h1>' + card +
        '<button role="tab" id="scene">场景分析</button><div>数据详情</div>' +
        '<label><input type="radio" value="2" checked>直播</label>' +
        ['viewer', 'viewer_peak', 'exposed_num', 'average_online_number', 'transaction_num']
          .map(value => '<label><input type="checkbox" checked value="' + value + '">' + value + '</label>').join('') +
        '<table><thead><tr><th>开播时间</th><th>观看人数</th></tr></thead>' +
        '<tbody><tr><td>2026-09-14 10:00</td><td>123</td></tr></tbody></table>' +
        '<button id="next" title="下一页">下一页</button></body></html>';
      await page.setRequestInterception(true);
      page.on('request', request => request.isNavigationRequest()
        ? request.respond({status: 200, contentType: 'text/html; charset=utf-8', body: html})
        : request.abort());
      await page.goto(profileUrl + '&__jarvis_terminal_session=1&__jarvis_container_id=fixture');
      await page.evaluate(version => {
        const listeners = new Set();
        window.fixtureDispatch = message => new Promise(resolve => {
          for (const listener of listeners) listener(message, {}, resolve);
        });
        window.chrome = {runtime: {
          id: 'fixture', getManifest: () => ({version}),
          onMessage: {addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn)},
          getURL: () => 'data:text/css,',
          sendMessage: (_message, callback) => { callback?.({ok: true, data: {}}); return Promise.resolve({}); },
        }, storage: {local: {get: async () => ({}), set: async () => ({})}}};
        document.querySelector('#scene').addEventListener('click', () => {
          document.body.dataset.sceneClicked = 'true';
        });
        document.querySelector('#next').addEventListener('click', event => {
          document.querySelector('tbody').innerHTML = '<tr><td>2026-09-15 10:00</td><td>456</td></tr>';
          event.currentTarget.disabled = true;
        });
      }, version);
      for (const file of files) await page.addScriptTag({path: path.join(extension, file)});
      const messages = [];
      const send = async (_id, message) => {
        messages.push(message);
        return page.evaluate(message => window.fixtureDispatch(message), message);
      };
      const metadataMessage = {type: 'BUYIN_PROFILE_METADATA_READ', payload: {expectedPageUid: uid, requireAvatar: true}};
      const metadata = await send(1, metadataMessage);
      assert.equal(metadata.ok, true);
      assert.equal(metadata.data.name, name);
      assert.equal(metadata.data.profileUrl, profileUrl);
      assert.match(metadata.data.avatar, /aweme-avatar/);
      assert.doesNotMatch(metadata.data.avatar, /piu.byteimg/);
      const controller = Controller.create({
        chrome: {tabs: {
          get: async () => ({id: 1, status: 'complete', url: page.url()}),
          create: async () => {throw new Error('direct capture must not open another tab');},
        }},
        collectorTaskPingMessage: 'COLLECTOR_TASK_PING',
        collectorTaskCaptureMessage: 'COLLECTOR_TASK_CAPTURE',
        sendTabMessage: send, wait: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
      });
      const task = {id: 295188, target: {
        targetKind, sourceType: targetKind === 'enterprise' ? 'compass' : 'buyin',
        douyinAccountId: 'fixture-stable-id', name,
        confirmedProfile: {targetKind, canonicalPlatformUid: 'fixture-stable-id', profileUid: 'stored', profileUrl},
      }};
      const result = await controller.captureCollectorTaskForTab({id: 1, url: page.url()}, task, 'buyin');
      assert.equal(result.failure, undefined);
      assert.equal(result.resultSnapshot.recordCount, 2);
      assert.equal(result.resultSnapshot.sourceType, 'buyin');
      assert.equal(result.resultSnapshot.history.completeness, 'complete');
      assert.deepEqual(result.resultSnapshot.history.rows, [
        ['2026-09-14 10:00', '123'], ['2026-09-15 10:00', '456'],
      ]);
      assert.equal(await page.evaluate(() => document.body.dataset.sceneClicked), 'true');
      assert.equal(messages.filter(message => message.type === 'COLLECTOR_TASK_CAPTURE').length, 1);
      assert.equal(messages.some(message => message.type === 'BUYIN_COMPETITOR_CAPTURE'), false);
      // Require-avatar survives both message layers; no fallback to the visible LV badge.
      await page.evaluate(() => document.querySelector('.auxo-dorami-info-card-avatar img').remove());
      assert.equal((await send(1, metadataMessage)).code, 'PROFILE_METADATA_NOT_READY');
      const optional = await send(1, {...metadataMessage, payload: {...metadataMessage.payload, requireAvatar: false}});
      assert.equal(optional.ok, true);
      assert.equal(optional.data.avatar, '');
      await page.evaluate(() => history.replaceState(null, '', '?uid=changed'));
      assert.equal((await send(1, metadataMessage)).code, 'PROFILE_CONFIRMATION_PAGE_MISMATCH');
      assert.deepEqual(errors, []);
    } finally {await browser.close();}
  });
}
