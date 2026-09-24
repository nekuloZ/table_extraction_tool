const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const express = require('express');
const multer = require('multer');

// Execute the real queue, API transport, panel and timeline. Only HTTP and the
// parent daily read are controlled; no internal upload/receipt step is mocked.
test('screenshot backup React workflow', { timeout: 180000 }, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', { paths: [frontend] }));
  const bundle = await esbuild.build({
    stdin: { resolveDir: frontend, loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {flushSync} from 'react-dom';
      import {createMemoryRouter, RouterProvider, Link} from 'react-router-dom';
      import {useScreenshotBackups, ScreenshotBackupLeaveGuard} from './src/sheets/useScreenshotBackups';
      import {ScreenshotBackupPanel} from './src/sheets/ScreenshotBackupPanel';
      import {FallbackCorrectionPanel} from './src/sheets/FallbackCorrectionPanel';
      import {AccountSheetTimeline} from './src/sheets/AccountSheetTimeline';
      const root = createRoot(document.getElementById('root'));
      const sheet = {id:11,businessDate:'2026-09-20',accountName:'水泵',hostName:'英子',startMinute:180,endMinute:420,status:'pending',screenshotBackup:{state:'known',count:2}};
      const short = {...sheet,id:12,hostName:'短场次',startMinute:420,endMinute:435,screenshotBackup:{state:'unknown',count:null}};
      const refreshDay = async () => { window.refreshCount = (window.refreshCount || 0)+1; if(window.refreshHook) return window.refreshHook(); if(window.failRefresh) return {ok:false}; return {ok:true}; };
      function Harness({apiBase, selected = sheet, disabled = false, ocr}) {
        const ocrEntryRef=React.useRef(null);
        const queue = useScreenshotBackups({apiBase,businessDate:selected.businessDate,refreshDay});
        window.queue = queue; window.selected = selected;
        return <main className="mx-auto min-w-0 max-w-5xl space-y-4 p-4">
          <ScreenshotBackupLeaveGuard pending={queue.pending}/><Link id="leave" to="/other">离开模块</Link>
          <AccountSheetTimeline businessDate={selected.businessDate} rows={[{accountKey:'a',accountName:'水泵',sheets:[selected,short]}]} selectedId={selected.id} backupSummaryFor={queue.summaryFor}/>
          <input id="text" aria-label="文字输入"/>
          {ocr ? <FallbackCorrectionPanel key={apiBase+'/'+selected.id} sheetId={selected.id} variant="source"
            ocrEntryRef={ocrEntryRef} fields={ocr.fields} onPrepareSavedOcr={ocr.onPrepareSaved} onSubmitOcr={ocr.onSubmit}/> : null}
          <ScreenshotBackupPanel apiBase={apiBase} sheet={selected} queue={queue} disabled={disabled}
            ocr={ocr ? {disabled:ocr.disabled,onSelect:snapshot=>ocrEntryRef.current?.openSaved(snapshot)} : null}/>
        </main>;
      }
      const router = createMemoryRouter([{path:'/',element:<Harness apiBase='/api/live-data-sheets'/>},{path:'/other',element:<p>已离开</p>}]);
      window.render = (props={}) => flushSync(() => root.render(<RouterProvider router={router}/>));
      // Keep the same hook owner while switching selection, as the production views do.
      function Mounted() { const [props,setProps]=React.useState({apiBase:'/api/live-data-sheets'}); window.mount=p=>flushSync(()=>setProps(p)); return <Harness {...props}/>; }
      router.routes[0].element=<Mounted/>;
      window.unmount=()=>flushSync(()=>root.unmount());
      window.sheet=sheet;
      window.released=[];
      const revoke=URL.revokeObjectURL.bind(URL); URL.revokeObjectURL=url=>{released.push(url);revoke(url)};
      const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII='),c=>c.charCodeAt(0));
      window.enqueue=(n=1)=>queue.enqueue(Array.from({length:n},(_,i)=>new File([png], '截图-'+i+'.png',{type:'image/png'})),selected);
      window.paste=(selector='body',n=1)=>{const data=new DataTransfer();for(let i=0;i<n;i++)data.items.add(new File(['png'],'粘贴-'+i+'.png',{type:'image/png'}));const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});document.querySelector(selector).dispatchEvent(event);return event.defaultPrevented};
      render();
    ` }, alias: { '@': path.join(frontend, 'src') }, bundle: true, write: false,
    outfile: 'backup.js', format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_API_BASE': '""', 'import.meta.env.VITE_DEMO_MODE': 'false' },
  });
  const executablePath = process.env.PROFILE_TEST_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium'].find(fs.existsSync);
  assert.ok(executablePath, 'A browser is required');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  const pages = [];
  const servers = [];
  async function fixture(options = {}) {
    const page = await browser.newPage(); pages.push(page);
    const requests = [], errors = [], receipts = new Map();
    page.on('pageerror', error => errors.push(error.message));
    // Parse real binary multipart on localhost: CDP postData may omit the entire
    // multipart payload for binary files and is not a reliable receipt fixture.
    const app = express();
    app.use(multer({ storage: multer.memoryStorage() }).single('image'));
    app.use(async (request, response) => {
      try {
        const url = new URL(request.url, 'http://localhost');
        if (!url.pathname.startsWith('/api/')) return response.type('html').send('<div id="root"></div>');
        const row = {path:url.pathname, query:url.searchParams, method:request.method,requestId:request.body?.requestId,fileSize:request.file?.size};
        requests.push(row);
        if (options.before) await options.before(row);
        let body, status = 200;
        if (row.method === 'POST') {
          const snapshot={id:100+requests.length,requestId:row.requestId,status:'stored'};
          receipts.set(row.requestId,snapshot);
          body={data:{snapshot}};
        } else if (url.searchParams.has('requestId')) body={data:{snapshot:receipts.get(url.searchParams.get('requestId')) || null}};
        else body={data:{snapshots:[{id:31,originalFilename:'历史原图.png',uploadedAt:'2026-09-19T12:00:00Z',status:'failed'}],nextBeforeId:null}};
        const override = options.reply?.(row, {body,status});
        if (override) ({body,status} = override);
        response.status(status).json(body);
      } catch (error) {errors.push(error.message);response.status(500).json({error:error.message})}
    });
    const server = await new Promise(resolve => { const instance=app.listen(0,'127.0.0.1',()=>resolve(instance)) });
    servers.push(server);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const assets=path.join(frontend,'dist/assets');
    if (fs.existsSync(assets)) for (const file of fs.readdirSync(assets).filter(x=>x.endsWith('.css'))) await page.addStyleTag({content:fs.readFileSync(path.join(assets,file),'utf8')});
    for (const file of bundle.outputFiles) if(file.path.endsWith('.css')) await page.addStyleTag({content:file.text});
    await page.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
    await page.waitForSelector('[aria-label="截图备份"]');
    return {page,requests,errors};
  }
  const settled = page => page.waitForFunction(() => queue.items.length && queue.items.every(x=>!['queued','uploading'].includes(x.state)));
  const capture = async (page, name) => { if(process.env.BACKUP_VISUAL_DIR) {fs.mkdirSync(process.env.BACKUP_VISUAL_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.BACKUP_VISUAL_DIR,`${name}.png`),fullPage:true})} };
  const clickText = (page,text) => page.evaluate(text=>[...document.querySelectorAll('button')].find(x=>x.textContent===text)?.click(),text);
  try {
    await t.test('remote uploads refresh expanded history without resetting the local draft', async () => {
      let remoteUploaded = false;
      const {page, requests, errors} = await fixture({reply: row => {
        if (row.method === 'GET' && !row.query.has('requestId')) return {status:200, body:{data:{
          snapshots: remoteUploaded
            ? [{id:32, originalFilename:'remote-new.png', status:'stored'}, {id:31, originalFilename:'existing.png', status:'stored'}]
            : [{id:31, originalFilename:'existing.png', status:'stored'}], nextBeforeId:null,
        }}};
      }});
      await clickText(page, '查看历史截图');
      await page.waitForSelector('[data-delete-backup="31"]');
      await page.type('#text', 'keep this unsaved draft');
      remoteUploaded = true;
      await page.evaluate(() => mount({apiBase:'/api/live-data-sheets', selected:{...sheet,
        screenshotBackup:{state:'known', count:3, latestSnapshotId:32}}}));
      await page.waitForSelector('[data-delete-backup="32"]', {timeout:1500});
      assert.equal(await page.$eval('#text', element => element.value), 'keep this unsaved draft');
      assert.equal(requests.filter(row => row.method === 'POST').length, 0);
      assert.deepEqual(errors, []);
      await page.close();
    });
    for (const domain of ['live','qianchuan']) await t.test(`${domain}: lost upload and deletion receipts never re-upload the original request`,async()=>{
      let key,deleted=false,retired=false;
      const {page,requests,errors}=await fixture({reply:row=>{
        if(row.method==='POST'){key=row.requestId;return {status:503,body:{error:'upload receipt lost'}}}
        if(row.method==='DELETE'){deleted=true;return {status:503,body:{error:'delete receipt lost'}}}
        if(row.query.has('requestId'))return retired
          ? {status:409,body:{error:'该截图已删除或正在删除，旧上传请求已停用',code:'BACKUP_REQUEST_RETIRED'}}
          : {status:200,body:{data:{snapshot:null}}};
        return {status:200,body:{data:{snapshots:deleted?[]:[{id:31,requestId:key,status:'stored',originalFilename:'unknown.png'}],nextBeforeId:null}}};
      }});
      try {
        await page.setViewport({width:domain==='live'?1440:390,height:900});
        await page.evaluate(domain=>mount({apiBase:'/api/'+domain+'-data-sheets'}),domain);
        await page.evaluate(()=>enqueue());await settled(page);
        await clickText(page,'查看历史截图');await page.waitForSelector('[data-delete-backup="31"]');
        page.on('dialog',dialog=>dialog.accept());await page.click('[data-delete-backup="31"]');
        await page.waitForFunction(()=>document.querySelector('[data-backup-history]')?.textContent.includes('本单尚无历史截图'));
        await page.evaluate(()=>queue.retry(queue.items[0].requestId));await settled(page);
        assert.equal(requests.filter(row=>row.method==='POST').length,1,'an absent receipt after unknown DELETE is not permission to upload');
        assert.match(await page.evaluate(()=>queue.items[0].error),/删除/);
        retired=true;
        await page.evaluate(()=>queue.retry(queue.items[0].requestId));await settled(page);
        assert.equal(requests.filter(row=>row.method==='POST').length,1);
        assert.equal(await page.evaluate(()=>queue.items[0].file),null,'retired request releases local image');
        assert.match(await page.evaluate(()=>queue.items[0].error),/停用/);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await capture(page,`delete-replay-${domain}`);
        assert.deepEqual(errors,[]);
      } finally {await page.close()}
    });
    await t.test('deleting an uploading job ignores its late receipt and starts the next queued job',async()=>{
      let key,release;const gate=new Promise(resolve=>{release=resolve});
      const {page,requests,errors}=await fixture({before:async row=>{
        if(row.method==='POST'&&!key){key=row.requestId;await gate}
      },reply:row=>{
        if(row.method==='DELETE')return {status:200,body:{data:{deleted:true,snapshotId:31}}};
        if(row.method==='GET'&&!row.query.has('requestId'))return {status:200,body:{data:{snapshots:[{id:31,requestId:key,status:'stored'}],nextBeforeId:null}}};
      }});
      try {
        await page.evaluate(()=>enqueue(2));
        for(let i=0;!key&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,20));
        assert.ok(key);
        await clickText(page,'查看历史截图');await page.waitForSelector('[data-delete-backup="31"]');
        page.on('dialog',dialog=>dialog.accept());await page.click('[data-delete-backup="31"]');
        await page.waitForFunction(()=>queue.items.length===1);
        release();await settled(page);
        assert.equal(requests.filter(row=>row.method==='POST').length,2,'only the two original uploads run');
        assert.equal(await page.evaluate(()=>queue.items[0].state),'saved');
        assert.notEqual(await page.evaluate(()=>queue.items[0].requestId),key);
        assert.deepEqual(errors,[]);
      }finally{release();await page.close()}
    });
    for (const domain of ['live','qianchuan']) await t.test(`${domain}: permanent delete confirms, rejects used evidence and refreshes the last backup`, async () => {
      let outcome = 'referenced', deleted = false;
      const {page,requests,errors} = await fixture({ reply: row => {
        if (row.method === 'DELETE') {
          if (outcome === 'referenced') return {status:409,body:{error:'截图已被 OCR 预览引用，不能删除',code:'BACKUP_REFERENCED'}};
          if (outcome === 'pending') return {status:503,body:{error:'删除尚未确认完成，请重试删除',code:'BACKUP_DELETE_INCOMPLETE'}};
          deleted = true;
          return {status:200,body:{data:{deleted:true,snapshotId:31}}};
        }
        if (row.path.endsWith('/screenshot-backups')) return {status:200,body:{data:{snapshots:deleted?[]:[{id:31,originalFilename:'传错的历史截图.png',status:'stored',deletionPending:outcome==='pending'}],nextBeforeId:null}}};
      }});
      try {
        await page.setViewport({width:domain==='live'?1440:390,height:900});
        await page.evaluate(domain=>{
          sheet.screenshotBackup={state:'known',count:1};
          window.refreshHook=async()=>{sheet.screenshotBackup={state:'known',count:0};return {ok:true}};
          mount({apiBase:'/api/'+domain+'-data-sheets'});
        },domain);
        await clickText(page,'查看历史截图'); await page.waitForSelector('[data-delete-backup="31"]');
        await capture(page,`delete-${domain}-before`);
        const dialogs=[]; let approve=false;
        page.on('dialog',async dialog=>{dialogs.push(dialog.message());if(approve)await dialog.accept();else await dialog.dismiss()});
        await page.click('[data-delete-backup="31"]');
        assert.equal(requests.filter(r=>r.method==='DELETE').length,0);
        assert.match(dialogs[0],/无法恢复/);
        approve=true;
        await page.click('[data-delete-backup="31"]');
        await page.waitForFunction(()=>document.querySelector('[data-backup-history] [role="alert"]')?.textContent.includes('不能删除'));
        assert.ok(await page.$('[data-delete-backup="31"]'));
        outcome='pending';
        await page.click('[data-delete-backup="31"]');
        await page.waitForFunction(()=>document.querySelector('[data-delete-backup="31"]')?.textContent==='重试删除');
        assert.equal(await page.$$eval('[data-backup-history] button',buttons=>buttons.find(b=>b.textContent==='查看原图').disabled),true);
        await capture(page,`delete-${domain}-pending`);
        outcome='success';
        await page.click('[data-delete-backup="31"]');
        await page.waitForFunction(()=>document.querySelector('[data-backup-history]')?.textContent.includes('本单尚无历史截图'));
        assert.equal(await page.$('[data-delete-backup="31"]'),null);
        assert.match(await page.$eval('.screenshot-backup-status',el=>el.textContent),/未备份/);
        assert.equal(await page.evaluate(()=>refreshCount),2,'unknown deletion also reconciles the backup summary');
        assert.ok(requests.filter(r=>r.method==='DELETE').every(r=>r.path===`/api/${domain}-data-sheets/11/screenshot-backups/31`));
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await capture(page,`delete-${domain}`);
        assert.deepEqual(errors,[]);
      } finally {await page.close()}
    });
    await t.test('delete success with failed count refresh stays stale; refresh never deletes twice', async()=>{
      let deleted=false;
      const {page,requests}=await fixture({reply:row=>{
        if(row.method==='DELETE'){deleted=true;return {status:200,body:{data:{deleted:true,snapshotId:31}}}}
        return {status:200,body:{data:{snapshots:deleted?[]:[{id:31,status:'stored'}],nextBeforeId:null}}};
      }});
      try {
        await page.evaluate(()=>{window.refreshHook=async()=>{throw new Error('refresh failed')}});
        await clickText(page,'查看历史截图');await page.waitForSelector('[data-delete-backup]');
        page.on('dialog',dialog=>dialog.accept());await page.click('[data-delete-backup]');
        await page.waitForFunction(()=>document.querySelector('[data-backup-history] [role="alert"]')?.textContent.includes('数量刷新失败'));
        assert.equal(await page.$eval('[data-backup-scope] .screenshot-backup-status',el=>el.textContent),'备份数量待刷新');
        assert.equal(await page.$eval('.backup-timeline-segment .screenshot-backup-status',el=>el.getAttribute('aria-label')),'备份数量待刷新');
        await page.evaluate(()=>{window.refreshHook=async()=>{sheet.screenshotBackup={state:'known',count:0};return {ok:true}}});
        await clickText(page,'刷新备份数量');
        await page.waitForFunction(()=>document.querySelector('[data-backup-scope] .screenshot-backup-status')?.textContent==='未备份');
        assert.equal(requests.filter(row=>row.method==='DELETE').length,1);
      } finally {await page.close()}
    });
    for (const domain of ['live','qianchuan']) await t.test(`${domain}: collapse preserves OCR draft and history; paste reopens without duplicate uploads`, async()=>{
      const {page,requests,errors}=await fixture();
      try {
        await page.evaluate(domain=>{
          window.ocrCalls=0;window.submits=0;
          mount({apiBase:'/api/'+domain+'-data-sheets',ocr:{
            fields:[{key:'gmv',label:'成交金额',acceptsInput:true}],
            onPrepareSaved:async id=>{ocrCalls++;return {id:41,snapshotId:id,basePatch:{gmv:123}}},
            onSubmit:async()=>{submits++;return {candidateCreated:true,inputVersionId:42}},
          }});
        },domain);
        assert.equal(await page.$eval('[data-backup-toggle]',el=>el.getAttribute('aria-expanded')),'true');
        await clickText(page,'查看历史截图');await page.waitForSelector('[data-backup-history] li');
        await clickText(page,'OCR 补数据');
        await page.waitForSelector('[data-ocr-field]');
        await page.focus('[aria-label="成交金额本次值"]');
        await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');
        await page.keyboard.type('456');
        const reads=requests.filter(row=>row.method==='GET'&&row.path.endsWith('/screenshot-backups')).length;
        await page.focus('[data-backup-toggle]');await page.keyboard.press('Enter');
        assert.deepEqual(await page.evaluate(()=>{
          const button=document.querySelector('[data-backup-toggle]');
          const body=document.getElementById(button.getAttribute('aria-controls'));
          return {expanded:button.getAttribute('aria-expanded'),hidden:body.hidden,rects:body.getClientRects().length,
            status:!!document.querySelector('[data-backup-scope] .screenshot-backup-status').getClientRects().length};
        }),{expanded:'false',hidden:true,rects:0,status:true});
        await page.keyboard.press('Space');
        assert.equal(await page.$eval('[aria-label="成交金额本次值"]',el=>el.value),'456');
        assert.equal(await page.$$eval('[data-ocr-field] input[type="checkbox"]',els=>els.length),0);
        assert.equal(requests.filter(row=>row.method==='GET'&&row.path.endsWith('/screenshot-backups')).length,reads);
        assert.deepEqual(await page.evaluate(()=>[ocrCalls,submits]),[1,0]);
        await clickText(page,'收起备份');
        assert.equal(await page.evaluate(()=>paste('[data-backup-scope]')),true,'explicit backup paste is independent of the original OCR workspace');
        await settled(page);
        assert.equal(await page.$eval('[data-backup-toggle]',el=>el.getAttribute('aria-expanded')),'true');
        assert.equal(requests.filter(row=>row.method==='POST').length,1);
        assert.equal(await page.$eval('[aria-label="成交金额本次值"]',el=>el.value),'456');
        await clickText(page,'收起备份');
        await page.evaluate(domain=>mount({apiBase:'/api/'+domain+'-data-sheets',selected:{...sheet,id:22}}),domain);
        await page.waitForFunction(()=>document.querySelector('[data-backup-toggle]')?.getAttribute('aria-expanded')==='true');
        assert.equal(await page.$('[data-backup-history]'),null);
        assert.deepEqual(errors,[]);
      } finally {await page.close()}
    });
    await t.test('collapsed file selection reopens; refresh failure and validation stay visible',async()=>{
      const {page,requests}=await fixture();
      try {
        await clickText(page,'收起备份');
        await page.evaluate(()=>{
          window.failRefresh=true;
          const data=new DataTransfer();data.items.add(new File(['png'],'selected.png',{type:'image/png'}));
          const input=document.querySelector('[aria-label="选择备份截图文件"]');
          input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await settled(page);
        assert.equal(await page.$eval('[data-backup-toggle]',el=>el.getAttribute('aria-expanded')),'true');
        assert.equal(requests.filter(row=>row.method==='POST').length,1);
        await page.waitForFunction(()=>queue.items[0].refreshError);
        await clickText(page,'收起备份');
        assert.match(await page.$eval('[data-backup-queue-summary]',el=>el.innerText),/备份数量刷新失败/);
        await clickText(page,'展开备份');
        await page.evaluate(()=>{
          const data=new DataTransfer();data.items.add(new File(['gif'],'invalid.gif',{type:'image/gif'}));
          const input=document.querySelector('[aria-label="选择备份截图文件"]');
          input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await clickText(page,'收起备份');
        assert.match(await page.$eval('[data-backup-scope] > [role="alert"]',el=>el.innerText),/PNG/);
        await page.evaluate(()=>mount({apiBase:'/api/live-data-sheets',disabled:true}));
        await clickText(page,'展开备份');
        assert.equal(await page.$eval('[data-backup-toggle]',el=>el.getAttribute('aria-expanded')),'true');
        assert.equal(await page.evaluate(()=>paste()),false);
        assert.equal(requests.filter(row=>row.method==='POST').length,1);
      } finally {await page.close()}
    });
    for (const [status,label] of [[400,'保存失败'],[503,'保存结果未知']]) await t.test(`collapsed upload continues and shows ${label}`,async()=>{
      let release,reached;
      const gate=new Promise(r=>release=r),arrived=new Promise(r=>reached=r);
      const {page,requests}=await fixture({before:row=>{if(row.method==='POST'){reached();return gate}},reply:row=>row.method==='POST'?{status,body:{error:'test failure'}}:null});
      try {
        await page.evaluate(()=>enqueue(2));await arrived;
        await clickText(page,'收起备份');
        assert.match(await page.$eval('[data-backup-queue-summary]',el=>el.innerText),/正在保存.*1.*等待上传.*1/);
        release();await settled(page);
        assert.match(await page.$eval('[data-backup-queue-summary]',el=>el.innerText),new RegExp(label+'.*2'));
        assert.equal(await page.$eval('[data-backup-toggle]',el=>el.getAttribute('aria-expanded')),'false');
        assert.equal(requests.filter(row=>row.method==='POST').length,2);
        await capture(page,`collapsed-${status}`);
      } finally {release();await page.close()}
    });
    for (const domain of ['live','qianchuan']) await t.test(`${domain}: serial multi-image upload freezes destination and releases files`, async()=>{
      let release, reached;
      const gate=new Promise(r=>release=r), arrived=new Promise(r=>reached=r);
      let held=false;
      const {page,requests,errors}=await fixture({before: row=>{if(row.method==='POST'&&!held){held=true;reached();return gate}}});
      try {
        await page.evaluate(domain=>mount({apiBase:'/api/'+domain+'-data-sheets',selected:sheet}),domain);
        await page.evaluate(()=>enqueue(2)); await arrived;
        await capture(page,`${domain}-uploading`);
        assert.equal(requests.filter(x=>x.method==='POST').length,1);
        await page.evaluate(domain=>mount({apiBase:'/api/'+domain+'-data-sheets',selected:{...sheet,id:22,businessDate:'2026-09-21'}}),domain);
        release(); await settled(page);
        assert.deepEqual(requests.filter(x=>x.method==='POST').map(x=>x.path),Array(2).fill(`/api/${domain}-data-sheets/11/screenshot-backups`));
        assert.equal(new Set(requests.filter(x=>x.method==='POST').map(x=>x.requestId)).size,2);
        assert.deepEqual(await page.evaluate(()=>queue.items.map(x=>[x.state,x.file,x.previewUrl])),[['saved',null,null],['saved',null,null]]);
        assert.equal(await page.evaluate(()=>released.length),2);
        assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),true,'refreshing another day must not clear original summary');
        assert.deepEqual(errors,[]);
      } finally {release();await page.close()}
    });
    for (const domain of ['live','qianchuan']) await t.test(`${domain}: hanging summary reads cannot block uploads or overwrite newer feedback`,async()=>{
      const {page,requests,errors}=await fixture();
      try {
        await page.evaluate(domain=>{
          mount({apiBase:'/api/'+domain+'-data-sheets',selected:sheet});
          window.heldRefreshes=[];
          window.refreshHook=()=>new Promise((resolve,reject)=>heldRefreshes.push({resolve,reject}));
          enqueue(2);
        },domain);
        // Neither summary read has replied. Both actual multipart writes must finish.
        await page.waitForFunction(()=>queue.items.length===2&&queue.items.every(item=>item.state==='saved'),{timeout:3000});
        assert.equal(requests.filter(row=>row.method==='POST').length,2);
        assert.deepEqual(await page.evaluate(()=>({pending:queue.pending,stale:queue.summaryFor(sheet).stale,
          retained:queue.items.some(item=>item.file||item.previewUrl),reads:heldRefreshes.length})),
          {pending:false,stale:true,retained:false,reads:2});
        await page.evaluate(()=>heldRefreshes[1].resolve({ok:false}));
        await page.waitForFunction(()=>queue.items.every(item=>item.refreshError));
        await page.evaluate(async()=>{
          heldRefreshes[0].resolve({ok:true});
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        });
        assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),true);
        assert.equal(await page.evaluate(()=>queue.items.every(item=>!!item.refreshError)),true);
        await page.evaluate(()=>{void queue.refresh().catch(()=>{});void queue.refresh().catch(()=>{})});
        await page.evaluate(()=>heldRefreshes[3].resolve({ok:true}));
        await page.waitForFunction(()=>!queue.summaryFor(sheet).stale&&queue.items.every(item=>item.refreshError===null));
        await page.evaluate(async()=>{
          heldRefreshes[2].reject(new Error('late network failure'));
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        });
        assert.equal(await page.evaluate(()=>queue.items.every(item=>item.refreshError===null)),true);
        assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),false);
        assert.equal(requests.filter(row=>row.method==='POST').length,2,'summary retry must not repost images');
        assert.deepEqual(errors,[]);
      } finally {
        await page.evaluate(()=>{window.refreshHook=null;for(const held of window.heldRefreshes||[])held.resolve({ok:true})});
        await page.close();
      }
    });
    await t.test('lost response queries original receipt without repost or OCR',async()=>{
      const {page,requests}=await fixture({reply:row=>row.method==='POST'?{status:503,body:{error:'commit response unknown'}}:null});
      await page.evaluate(()=>enqueue()); await settled(page);
      const id=await page.evaluate(()=>queue.items[0].requestId);
      await capture(page,'unknown-receipt');
      await page.evaluate(()=>queue.retry(queue.items[0].requestId)); await page.waitForFunction(()=>queue.items[0].state==='saved');
      assert.equal(requests.filter(x=>x.method==='POST').length,1);
      assert.equal(requests.at(-1).query.get('requestId'),id);
      assert.ok(requests.every(x=>x.path.endsWith('/screenshot-backups')));
      await page.close();
    });
    await t.test('partial failure retains only failed file and refresh retry never uploads again',async()=>{
      let posts=0;
      const {page,requests}=await fixture({reply:row=>row.method==='POST'&&++posts===1?{status:400,body:{error:'invalid image'}}:null});
      await page.evaluate(()=>{failRefresh=true;enqueue(2)}); await settled(page);
      assert.deepEqual(await page.evaluate(()=>queue.items.map(x=>[x.state,!!x.file])),[['failed',true],['saved',false]]);
      assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).count),2);
      assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),true);
      await capture(page,'partial-failure-stale-summary');
      await page.evaluate(async()=>{failRefresh=false;await queue.refresh()});
      assert.equal(await page.evaluate(()=>queue.items[1].refreshError),null);
      assert.equal(requests.filter(x=>x.method==='POST').length,2);
      await page.close();
    });
    await t.test('hiding a saved receipt does not prevent a later summary refresh',async()=>{
      const {page,requests}=await fixture();
      await page.evaluate(()=>{failRefresh=true;enqueue()});await settled(page);
      await page.evaluate(()=>queue.remove(queue.items[0].requestId));
      await page.waitForFunction(()=>queue.items.length===0);
      assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),true);
      await page.evaluate(async()=>{failRefresh=false;await queue.refresh()});
      assert.equal(await page.evaluate(()=>queue.summaryFor(sheet).stale),false);
      assert.equal(requests.filter(x=>x.method==='POST').length,1);
      await page.close();
    });
    await t.test('absent receipt reposts original file/request once; same-ID other domain cannot retarget it',async()=>{
      let posts=0;
      const {page,requests}=await fixture({reply:row=>{
        if(row.method==='POST'&&++posts===1)return {status:502,body:{error:'upload failed'}};
        if(row.query.has('requestId'))return {status:200,body:{data:{snapshot:null}}};
      }});
      await page.evaluate(()=>enqueue());await settled(page);
      const id=await page.evaluate(()=>queue.items[0].requestId);
      await page.evaluate(()=>mount({apiBase:'/api/qianchuan-data-sheets',selected:sheet}));
      await page.evaluate(()=>queue.retry(queue.items[0].requestId));
      await page.waitForFunction(()=>queue.items[0].state==='saved');
      assert.deepEqual(requests.filter(x=>x.method==='POST').map(x=>[x.path,x.requestId]),Array(2).fill(['/api/live-data-sheets/11/screenshot-backups',id]));
      await page.close();
    });
    await t.test('late history response cannot overwrite A to B to A selection',async()=>{
      let release,reached,held=false;
      const gate=new Promise(r=>release=r),arrived=new Promise(r=>reached=r);
      const {page,errors}=await fixture({before:row=>{if(row.method==='GET'&&!held){held=true;reached();return gate}}});
      try {
        await clickText(page,'查看历史截图');await arrived;
        await page.evaluate(()=>mount({apiBase:'/api/live-data-sheets',selected:{...sheet,id:22}}));
        await page.waitForSelector('[data-backup-history]',{hidden:true});
        await clickText(page,'查看历史截图');await page.waitForFunction(()=>document.querySelector('[data-backup-history]')?.textContent.includes('历史原图.png'));
        await page.evaluate(()=>mount({apiBase:'/api/live-data-sheets',selected:sheet}));
        await page.waitForSelector('[data-backup-history]',{hidden:true});
        await clickText(page,'查看历史截图');await page.waitForFunction(()=>document.querySelector('[data-backup-history]')?.textContent.includes('历史原图.png'));
        release();
        assert.equal(await page.$$eval('[data-backup-history] li',els=>els.length),1);
        assert.deepEqual(errors,[]);
      } finally {release();await page.close()}
    });
    await t.test('paste ignores text fields, dialogs, OCR surface and read-only; explicit backup paste is single-use',async()=>{
      const {page,requests}=await fixture();
      assert.equal(await page.evaluate(()=>paste('#text')),false);
      assert.equal(await page.evaluate(()=>{const el=document.createElement('div');el.dataset.ocrSupplement='';document.body.append(el);return paste()}),false);
      assert.equal(await page.evaluate(()=>paste('[aria-label="截图备份"]')),true); await settled(page);
      await page.evaluate(()=>{document.querySelector('[data-ocr-supplement]').remove();mount({apiBase:'/api/live-data-sheets',disabled:true})});
      assert.equal(await page.evaluate(()=>paste()),false);
      assert.equal(requests.filter(x=>x.method==='POST').length,1);
      await page.close();
    });
    await t.test('queue cap, invalid files, leave cancel and unmount cleanup',async()=>{
      const {page}=await fixture({reply:row=>row.method==='POST'?{status:400,body:{error:'invalid image'}}:null});
      assert.match((await page.evaluate(()=>enqueue(11))).join(''),/10 张/); await settled(page);
      assert.equal(await page.evaluate(()=>queue.items.length),10);
      assert.match((await page.evaluate(()=>queue.enqueue([new File(['x'],'x.gif',{type:'image/gif'})],selected))).join(''),/PNG/);
      let dialogs=0; page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});
      await page.click('#leave'); await page.waitForFunction(()=>document.querySelector('[aria-label="截图备份"]')!==null);
      assert.equal(dialogs,1);
      await page.evaluate(()=>unmount());
      assert.equal(await page.evaluate(()=>released.length),10);
      await page.close();
    });
    await t.test('history is per sheet, failure retains rows and original view uses controlled URL',async()=>{
      let fail=false;
      const {page,requests}=await fixture({reply:row=>fail&&row.method==='GET'?{status:503,body:{error:'history unavailable'}}:null});
      await clickText(page,'查看历史截图'); await page.waitForFunction(()=>document.body.textContent.includes('历史原图.png'));
      fail=true;await clickText(page,'刷新历史');await page.waitForFunction(()=>document.body.textContent.includes('history unavailable'));
      assert.match(await page.$eval('[data-backup-history]',el=>el.textContent),/历史原图.png/);
      assert.doesNotMatch(await page.$eval('[data-backup-history]',el=>el.textContent),/尚无历史/);
      await capture(page,'history-error-preserves-rows');
      fail=false;await clickText(page,'查看原图');await page.waitForSelector('[role="dialog"]');
      assert.ok(await page.$('img[src="/api/snapshots/31/image"]'));
      await page.waitForFunction(()=>document.querySelector('[role="dialog"]')?.textContent.includes('图片读取失败'));
      await capture(page,'original-unavailable');
      await page.keyboard.press('Escape');await page.waitForSelector('[role="dialog"]',{hidden:true});
      await page.evaluate(()=>mount({apiBase:'/api/live-data-sheets',selected:{...sheet,id:22}}));
      await page.waitForSelector('[data-backup-history]',{hidden:true});
      await clickText(page,'查看历史截图');await page.waitForSelector('[data-backup-history]');
      await page.waitForFunction(()=>document.body.textContent.includes('历史原图.png'));
      assert.equal(requests.at(-1).path,'/api/live-data-sheets/22/screenshot-backups');
      await page.close();
    });
    await t.test('real component geometry: themes, 320/390/tablet/desktop and 200% reflow',async()=>{
      const {page,errors}=await fixture();
      const output=process.env.BACKUP_VISUAL_DIR;
      if(output)fs.mkdirSync(output,{recursive:true});
      for(const theme of ['light','dark']) for(const [label,width] of [['desktop',1440],['tablet',768],['mobile',390],['narrow',320],['zoom200',720]]) {
        await page.setViewport({width,height:1000});
        await page.evaluate(theme=>{document.documentElement.classList.toggle('dark',theme==='dark');document.documentElement.dataset.theme=theme},theme);
        const geometry=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,badges:[...document.querySelectorAll('.backup-timeline-segment .screenshot-backup-status')].map(el=>({width:el.getBoundingClientRect().width,parent:el.parentElement.clientWidth})),buttons:[...document.querySelectorAll('.screenshot-backup-panel button')].map(el=>el.getBoundingClientRect().height)}));
        assert.ok(geometry.scroll<=geometry.width+1,JSON.stringify(geometry));
        assert.ok(geometry.badges.every(x=>x.width<=x.parent),JSON.stringify(geometry));
        assert.ok(geometry.buttons.every(x=>x>=44));
        if(output)await page.screenshot({path:path.join(output,`${theme}-${label}.png`),fullPage:true});
        await clickText(page,'收起备份');
        const collapsed=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
          body:document.querySelector('[data-backup-body]').getClientRects().length,
          buttons:[...document.querySelectorAll('.screenshot-backup-panel button')].filter(el=>el.getClientRects().length).map(el=>el.getBoundingClientRect().height)}));
        assert.equal(collapsed.body,0);
        assert.ok(collapsed.scroll<=collapsed.width+1,JSON.stringify(collapsed));
        assert.ok(collapsed.buttons.every(height=>height>=44));
        await capture(page,`${theme}-${label}-collapsed`);
        await clickText(page,'展开备份');
      }
      assert.deepEqual(errors,[]);await page.close();
    });
  } finally {
    await Promise.all(pages.filter(p=>!p.isClosed()).map(p=>p.close()));await browser.close();
    await Promise.all(servers.map(server=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)})));
  }
});
