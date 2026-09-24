const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

// External network and Chrome APIs are test boundaries; initialize the actual shipped
// file list and the real injection guard, never a fabricated successful page state.
test('packaged scripts initialize and advertise capabilities at the manifest version', async () => {
  const dir = path.resolve(process.env.PROFILE_EXTENSION_DIR || path.join(__dirname, '../extensions/qianchuan-material-capture'));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const background = fs.readFileSync(path.join(dir, 'background.js'), 'utf8');
  const files = JSON.parse(background.match(/const CONTENT_SCRIPT_FILES = (\[[^\n]+\]);/)[1]);
  const Injection = require(path.join(dir, 'content-script-injection.js'));
  const executablePath = process.env.PROFILE_TEST_BROWSER ||
    ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium']
      .find(file => fs.existsSync(file));
  assert.ok(executablePath, 'Set PROFILE_TEST_BROWSER for this required gate');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', req => req.respond({ status: 200, contentType: 'text/html', body: '<html><body>offline fixture</body></html>' }));
    const cdp = await page.createCDPSession();
    for (const version of [...new Set([manifest.version, '99.0.0'])]) {
      for (const host of ['buyin.jinritemai.com', 'compass.jinritemai.com']) {
        await page.goto(`https://${host}/offline-profile-version-fixture`);
        const { frameTree } = await cdp.send('Page.getFrameTree');
        const documentId = frameTree.frame.loaderId;
        const { executionContextId: contextId } = await cdp.send('Page.createIsolatedWorld', {
          frameId: frameTree.frame.id, worldName: 'packaged-profile-version',
        });
        async function evaluate(expression) {
          const result = await cdp.send('Runtime.evaluate', { contextId, expression, returnByValue: true, awaitPromise: true });
          if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
          return result.result.value;
        }
        await evaluate(`globalThis.messageListeners = new Set();
          globalThis.chrome = { runtime: { id: 'fixture', getManifest: () => ({ version: ${JSON.stringify(version)} }),
            onMessage: { addListener: fn => messageListeners.add(fn), removeListener: fn => messageListeners.delete(fn) },
            getURL: () => 'data:text/css,', sendMessage: (_m, cb) => { cb?.({}); return Promise.resolve({}); } },
            storage: { local: { get: async () => ({}), set: async () => ({}) }, sync: { get: async () => ({}) } } };`);
        const chrome = { scripting: { executeScript: async input => {
          if (input.files) {
            assert.deepEqual(input.target.documentIds, [documentId]);
            for (const file of input.files) await evaluate(fs.readFileSync(path.join(dir, file), 'utf8'));
            return [];
          }
          return [{ frameId: 0, documentId, result: await evaluate(`(${input.func.toString()})()`) }];
        } } };
        const injection = Injection.create({ chrome, files, version });
        await injection.ensure(1);
        assert.equal(await evaluate('__jarvisContentScriptInitialization.version'), version);
        await injection.ensure(1);
        assert.equal(await evaluate('messageListeners.size'), 1);
        const response = await evaluate(`new Promise(resolve => {
          for (const listener of messageListeners) listener({ type: 'PROFILE_CONFIRMATION_CAPABILITIES' }, {}, resolve);
        })`);
        assert.equal(response.ok, true);
        assert.deepEqual(response.capabilities, ['competitor-profile-confirmation-v1']);
        // A prior document/version must still be refused rather than mislabeled ready.
        await evaluate('__jarvisContentScriptInitialization.version = "0.0.0"');
        await assert.rejects(injection.ensure(1), { code: 'CONTENT_SCRIPT_REFRESH_REQUIRED' });
      }
    }
  } finally { await browser.close(); }
});
