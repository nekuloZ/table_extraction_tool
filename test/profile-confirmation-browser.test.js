const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

// 离线 DOM fixture + 真实 isolated-world 脚本。Chrome 消息 API 为测试边界，
// 不连接用户 Profile，不请求平台，不代替真实账号验收。
test('actual content scripts are repeatable and recover in a fresh isolated document', async () => {
  const executablePath = process.env.PROFILE_TEST_BROWSER ||
    ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome']
      .find(file => fs.existsSync(file));
  assert.ok(executablePath, 'Set PROFILE_TEST_BROWSER to run the required browser regression');
  const dir = path.join(__dirname, '../extensions/qianchuan-material-capture');
  const background = fs.readFileSync(path.join(dir, 'background.js'), 'utf8');
  const files = JSON.parse(background.match(/const CONTENT_SCRIPT_FILES = (\[[^\n]+\]);/)[1]);
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => request.respond({ status: 200, contentType: 'text/html', body: '<html><body>offline fixture</body></html>' }));
    const cdp = await page.createCDPSession();
    async function world(url = 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=fixture') {
      await page.goto(url);
      const { frameTree } = await cdp.send('Page.getFrameTree');
      return (await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'profile-regression' })).executionContextId;
    }
    async function run(contextId, expression) {
      const result = await cdp.send('Runtime.evaluate', { contextId, expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    const api = `globalThis.messageListeners = new Set();
      globalThis.intervalIds = new Set();
      const originalSetInterval = window.setInterval.bind(window);
      const originalClearInterval = window.clearInterval.bind(window);
      window.setInterval = (...args) => { if (globalThis.failInterval) throw new Error('fixture timer failure'); const id = originalSetInterval(...args); intervalIds.add(id); return id; };
      window.clearInterval = id => { intervalIds.delete(id); originalClearInterval(id); };
      globalThis.chrome = { runtime: { id: 'fixture', getManifest: () => ({ version: 'test' }), onMessage: {
        addListener: fn => messageListeners.add(fn), removeListener: fn => messageListeners.delete(fn)
      }, getURL: () => 'data:text/css,', sendMessage: (_message, callback) => { callback?.({}); return Promise.resolve({}); } },
      storage: { local: { get: async () => ({}), set: async () => ({}) }, sync: { get: async () => ({}) } } };`;
    const context = await world();
    await run(context, api);
    const content = fs.readFileSync(path.join(dir, 'content-script.js'), 'utf8');
    // 缺少实际依赖的首次初始化失败后，可重新加载完整依赖和入口。
    await assert.rejects(run(context, content), /CONTENT_SCRIPT_INITIALIZATION_FAILED/);
    assert.equal(await run(context, 'globalThis.__jarvisContentScriptInitialization'), undefined);
    for (const file of files) await run(context, fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.equal(await run(context, '__jarvisContentScriptInitialization.status'), 'ready');
    await Promise.all([run(context, content), run(context, content)]);
    assert.equal(await run(context, 'messageListeners.size'), 1);
    // 后台 worker 重启不影响页面自身防重；重跑整个实际文件列表仍只有一份监听。
    for (const file of files) await run(context, fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.equal(await run(context, 'messageListeners.size'), 1);
    const next = await world('https://qianchuan.jinritemai.com/uni-prom/detail?fixture=1');
    await run(next, api);
    assert.equal(await run(next, 'globalThis.__jarvisContentScriptInitialization'), undefined);
    for (const file of files) await run(next, fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.equal(await run(next, 'messageListeners.size'), 1);
    const intervals = await run(next, 'intervalIds.size');
    assert.ok(intervals >= 1, 'actual capture page initializes a heartbeat');
    await Promise.all([run(next, content), run(next, content)]);
    assert.equal(await run(next, 'intervalIds.size'), intervals);
    assert.equal(await run(next, 'messageListeners.size'), 1);
    const retry = await world('https://qianchuan.jinritemai.com/uni-prom/detail?fixture=retry');
    await run(retry, api);
    await run(retry, 'globalThis.failInterval = true');
    for (const file of files.filter(file => file !== 'content-script.js')) await run(retry, fs.readFileSync(path.join(dir, file), 'utf8'));
    await assert.rejects(run(retry, content), /CONTENT_SCRIPT_INITIALIZATION_FAILED/);
    assert.equal(await run(retry, 'messageListeners.size'), 0, 'failed initialization removes the already registered listener');
    assert.equal(await run(retry, 'globalThis.__jarvisContentScriptInitialization'), undefined);
    await run(retry, 'globalThis.failInterval = false');
    await run(retry, content);
    assert.equal(await run(retry, 'messageListeners.size'), 1);
    assert.equal(await run(retry, 'intervalIds.size'), 1);
  } finally { await browser.close(); }
});
