// Real application routes against the local demo only. Never accepts a remote host.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

async function main() {
  const base = new URL(process.env.BACKUP_DEMO_URL || 'http://127.0.0.1:50381');
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Only a local demo is allowed');
  const output = path.resolve(__dirname, '../artifacts/screenshot-ocr-pages');
  fs.mkdirSync(output, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const results = [];
  try {
    for (const domain of ['live', 'qianchuan']) for (const [theme, width] of [['light', 1440], ['dark', 390], ['light', 320], ['dark', 720]]) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      // The checkout has no optional demo-snapshots assets. Serve a clearly
      // marked test original; this checks image presentation, not OCR accuracy.
      await page.setRequestInterception(true);
      page.on('request', request => {
        if (new URL(request.url()).pathname.startsWith('/demo-snapshots/')) {
          const label = domain === 'live' ? '直播成交金额' : '千川消耗金额';
          void request.respond({status:200,contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="460"><rect width="800" height="460" fill="#fffefa"/><g fill="#25231e" font-family="sans-serif"><text x="40" y="65" font-size="30">${domain} · 测试原图（模拟）</text><text x="40" y="115" font-size="20">仅用于页面验收，不代表真实 OCR 准确率</text><path d="M40 150H760M40 255H760M40 365H760" stroke="#ddd7cb"/><text x="40" y="215" font-size="24">${label}</text><text x="640" y="215" font-size="32">0</text><text x="40" y="325" font-size="24">其他字段</text><text x="620" y="325" font-size="24">待核对</text></g></svg>`});
        } else void request.continue();
      });
      await page.setViewport({ width, height: 1000, deviceScaleFactor: width === 720 ? 2 : 1 });
      await page.evaluateOnNewDocument(theme => localStorage.setItem('live-workbench.theme', theme), theme);
      await page.goto(`${base.origin}/#/${domain}-data`, { waitUntil: 'networkidle0' });
      assert.ok(await page.evaluate(() => document.body.textContent.includes('演示环境') && document.body.textContent.includes('不连接真实后端')), 'Refuse writes outside the demo application');
      await page.waitForSelector('.backup-timeline-segment');
      // Select another room deliberately: the daily refresh must not jump back
      // to the route's original room. Random first-row coverage can miss this.
      await page.evaluate(async domain => {
        const date = new URL(location.href).searchParams.get('date');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('Selected business date required');
        const {data} = await (await fetch(`/api/${domain}-data-sheets?date=${date}`)).json();
        const otherRoom = data.sheets.find(sheet => sheet.roomName !== data.sheets[0].roomName)?.roomName;
        if (!otherRoom) throw new Error('Cross-room demo fixture required');
        const segment = [...document.querySelectorAll('.backup-timeline-segment')].find(el => el.getAttribute('aria-label').includes(otherRoom));
        if (!segment) throw new Error('Cross-room segment not found');
        segment.click();
      }, domain);
      await page.waitForSelector('.screenshot-backup-panel', { visible: true });
      await page.waitForFunction(() => !document.querySelector('.screenshot-backup-panel input[type=file]').disabled);
      const before = await page.$eval('.screenshot-backup-panel .screenshot-backup-status', el => el.textContent);
      const originalScope = await page.$eval('.screenshot-backup-panel', el => el.dataset.backupScope);
      await page.evaluate(() => {
        window.backupRequests = [];
        const original = window.fetch;
        window.fetch = (...args) => { backupRequests.push({ url: String(args[0]), method: args[1]?.method || 'GET' }); return original(...args); };
        const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII='), c => c.charCodeAt(0));
        const files = new DataTransfer();
        files.items.add(new File([bytes], '中控备份-1.png', { type: 'image/png' }));
        files.items.add(new File([bytes], '中控备份-2.png', { type: 'image/png' }));
        document.querySelector('.screenshot-backup-panel').dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }));
      });
      await page.waitForFunction(() => document.querySelectorAll('[data-backup-job][data-state=saved]').length === 2);
      await page.waitForFunction(() => !document.querySelector('.screenshot-backup-panel .screenshot-backup-status').textContent.includes('待刷新'));
      const after = await page.$eval('.screenshot-backup-panel .screenshot-backup-status', el => el.textContent);
      assert.equal(await page.$eval('.screenshot-backup-panel', el => el.dataset.backupScope), originalScope, 'refresh must retain selected sheet and room');
      const oldCount = Number(before.match(/(\d+) 张/)?.[1] || 0);
      assert.match(after, new RegExp(`${oldCount + 2} 张`));
      assert.equal(await page.$eval('.backup-timeline-segment[aria-pressed=true] .screenshot-backup-status', el => el.getAttribute('aria-label')), after);
      await page.evaluate(() => [...document.querySelectorAll('.screenshot-backup-panel button')].find(el => el.textContent === '查看历史截图').click());
      try {
        await page.waitForFunction(() => document.querySelector('[data-backup-history]')?.textContent.includes('中控备份-2.png'));
      } catch (error) {
        fs.writeFileSync(path.join(output, 'history-failure.json'), JSON.stringify(await page.evaluate(() => ({ text:document.querySelector('.screenshot-backup-panel')?.textContent, requests:backupRequests, selected:document.querySelector('.backup-timeline-segment[aria-pressed=true]')?.getAttribute('aria-label') })), null, 2));
        await page.screenshot({path:path.join(output,'history-failure.png')});
        throw error;
      }
      const requests = await page.evaluate(() => backupRequests);
      assert.equal(requests.filter(x => x.method === 'POST').length, 2);
      assert.ok(requests.filter(x => x.method === 'POST').every(x => x.url.endsWith('/screenshot-backups')));
      assert.ok(requests.filter(x => x.method === 'POST').every(x => x.url === `${originalScope}/screenshot-backups`));
      await page.evaluate(() => [...document.querySelectorAll('[data-backup-history] button')].find(el => el.textContent === 'OCR 补数据').click());
      await page.waitForSelector('[data-ocr-supplement]');
      await page.waitForSelector('[data-ocr-field]');
      assert.equal(await page.$$eval('[data-ocr-supplement]', els => els.length), 1, 'one OCR workspace per sheet');
      assert.equal(await page.$$eval('[data-backup-history] [data-ocr-supplement]', els => els.length), 0, 'history does not own a second workspace');
      assert.ok(await page.$('[aria-label="数据来源与版本"] [data-ocr-supplement]'), 'saved image enters original OCR source panel');
      assert.equal((await page.evaluate(() => backupRequests.filter(x => x.method === 'POST'))).length, 3, 'one click starts exactly one OCR request without re-upload');
      await page.waitForFunction(() => {const image=document.querySelector('.ocr-image img');return image?.complete && image.naturalWidth > 0});
      assert.equal(await page.$$eval('[data-ocr-field] input:checked', els => els.length), 0);
      assert.ok(await page.$$eval('[data-ocr-field]', els => els.length >= 7), 'show all domain input fields, including unrecognized fields');
      const geometry=await page.evaluate(()=>({
        clipped:[...document.querySelectorAll('.ocr-fields fieldset,.ocr-edit input,.ocr-check')].filter(el=>{const r=el.getBoundingClientRect();return r.left < -1 || r.right > innerWidth+1}).length,
        small:[...document.querySelectorAll('[data-ocr-supplement] button,.ocr-check,.ocr-edit input')].filter(el=>el.getBoundingClientRect().height < 44).length,
        nestedScroll:[...document.querySelectorAll('.ocr-fields,.ocr-fields fieldset')].filter(el=>/auto|scroll/.test(getComputedStyle(el).overflowY)&&el.scrollHeight>el.clientHeight).length
      }));
      assert.deepEqual(geometry,{clipped:0,small:0,nestedScroll:0});
      await page.$eval('[data-ocr-supplement]', el => el.scrollIntoView({block:'start'}));
      await page.screenshot({ path: path.join(output, `${domain}-${theme}-${width}-ocr.png`) });
      // Original modal must restore focus to its opener, also at narrow widths.
      await page.evaluate(() => {const el=[...document.querySelectorAll('[data-ocr-supplement] button')].find(el=>el.textContent==='放大原图');el.focus();el.click()});
      try { await page.waitForSelector('[role=dialog] [id^="headlessui-dialog-panel"]', {visible:true,timeout:5000}); }
      catch(error) {
        fs.writeFileSync(path.join(output,'dialog-failure.json'),JSON.stringify({errors,state:await page.evaluate(()=>({text:document.body.textContent,dialogs:[...document.querySelectorAll('[role=dialog]')].map(el=>el.outerHTML),ocr:document.querySelector('[data-ocr-supplement]')?.outerHTML}))},null,2));
        await page.screenshot({path:path.join(output,'dialog-failure.png')});throw error;
      }
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
      assert.equal(await page.evaluate(() => document.activeElement.textContent), '放大原图');
      const key = domain === 'live' ? 'liveRevenue' : 'qianchuanSpend';
      await page.focus(`[data-ocr-field=${key}] input[type=checkbox]`);await page.keyboard.press('Space');
      assert.equal(await page.$eval(`[data-ocr-field=${key}] input[type=checkbox]`,el=>el.checked),true);
      await page.evaluate(() => [...document.querySelectorAll('[data-ocr-supplement] button')].find(el => el.textContent === '创建候选').click());
      await page.waitForFunction(() => /候选 #\d+ 已创建/.test(document.querySelector('[data-ocr-supplement]')?.textContent || ''));
      const writes = await page.evaluate(() => backupRequests.filter(x => x.method === 'POST'));
      assert.deepEqual(writes.slice(2).map(x => x.url), [`${originalScope}/ocr-previews`,`${originalScope}/ocr-inputs`]);
      assert.ok(await page.evaluate(() => document.body.textContent.includes('待采用输入')));
      await page.evaluate(() => {
        const buttons=[...document.querySelectorAll('[aria-label="数据来源与版本"] button')].filter(el=>el.textContent==='采用');
        if(buttons.length!==1 || buttons[0].disabled)throw new Error('Expected one enabled explicit adoption');
        buttons[0].click();
      });
      await page.waitForFunction(()=>backupRequests.some(row=>row.method==='POST'&&row.url.endsWith('/adopt')));
      await page.waitForFunction(()=>![...document.querySelectorAll('[aria-label="数据来源与版本"] button')].some(el=>el.textContent==='采用'));
      assert.equal((await page.evaluate(()=>backupRequests.filter(row=>row.method==='POST'))).length,5);
      const overflow = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      assert.ok(overflow.scroll <= overflow.width + 2, JSON.stringify(overflow));
      await page.$eval('.screenshot-backup-panel', el => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(output, `${domain}-${theme}-${width}.png`) });
      assert.deepEqual(errors, []);
      results.push({ domain, theme, width, before, after, writes: 5, automaticAdoptions: 0, explicitAdoptions:1, geometry, overflow });
      console.log(`PASS ${domain} ${theme} ${width}px: ${before} -> ${after}`);
      await page.close();
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ demoOnly: true, results }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
