const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const puppeteer = require('puppeteer-core');
const { createCollaborationEventHub } = require('../src/realtime/collaboration-events');

// Real React hooks, HTTP client and SSE transport/hub. Business responses are
// controlled local fixtures; this is not a production-write/SQL acceptance test.
test('live data realtime: two viewers, reconnect, failed reads and draft protection', {timeout:60000}, async () => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', {paths:[frontend]}));
  const bundle = await esbuild.build({
    stdin:{resolveDir:frontend,loader:'jsx',contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {useSheets} from './src/live-data/hooks/useSheets';
      import {ScreenshotBackupPanel} from './src/sheets/ScreenshotBackupPanel';
      import {ManualCalculationFlow} from './src/sheets/ManualCalculationFlow';
      function Harness() {
        const model=useSheets('2026-09-22');
        const [editing,setEditing]=React.useState(false);
        const sheet=model.selectedSheet;
        const queue={items:[],summaryFor:s=>s.screenshotBackup,enqueue:()=>[],refresh:model.refreshWithFeedback};
        return <main>
          <output id="value">{sheet?.rawMetrics?.liveRevenue?.value ?? 'missing'}</output>
          <output id="pending">{String(model.remotePending)}</output>
          <output id="error">{model.error}</output>
          <output id="selected">{sheet?.id}</output>
          <button id="edit" onClick={()=>setEditing(true)}>人工核算</button>
          <button id="outside">继续查看</button>
          <section aria-label="指标单项修正">{editing ? <ManualCalculationFlow
            initiallyOpen fields={[{key:'liveRevenue',label:'成交金额',acceptsInput:true,kind:'currency'}]}
            initialFieldKeys={['liveRevenue']} onCancel={()=>setEditing(false)} onSubmit={()=>{throw new Error('No writes allowed');}}
          /> : null}</section>
          {sheet ? <ScreenshotBackupPanel apiBase='/api/live-data-sheets' sheet={sheet} queue={queue}/> : null}
        </main>;
      }
      createRoot(document.getElementById('root')).render(<Harness/>);
    `},bundle:true,write:false,format:'iife',jsx:'automatic',outfile:'realtime.js',
    alias:{'@':path.join(frontend,'src')},
    define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'},
  });
  const hub=createCollaborationEventHub();
  const app=express();
  let revenue=100, revision=1, failed=false;
  let images=[{id:31,originalFilename:'initial.png',status:'stored'}];
  const reads=[], writes=[], errors=[];
  app.get('/api/events',(req,res)=>hub.connect(req,res));
  app.use((req,res)=>{
    if(req.method!=='GET'){writes.push(req.url);return res.status(405).json({error:'No writes allowed'});}
    reads.push(req.url);
    if(req.path==='/api/live-data-sheets'){
      if(failed)return res.status(503).json({error:'test refresh unavailable'});
      return res.json({data:{businessDate:'2026-09-22',sheets:[{
        id:11,accountId:7,accountName:'水泵',roomName:'水泵1组',businessDate:'2026-09-22',
        hostName:'测试',startMinute:360,endMinute:600,status:'needs_review',revision,
        rawMetrics:{liveRevenue:{value:revenue}},
        screenshotBackup:{state:'known',count:images.length,latestSnapshotId:images[0]?.id},
      }]}});
    }
    if(req.path.endsWith('/screenshot-backups'))return res.json({data:{snapshots:images,nextBeforeId:null}});
    if(req.path.startsWith('/api/'))return res.json({data:[]});
    res.type('html').send('<!doctype html><meta charset="utf-8"><div id="root"></div>');
  });
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-sandbox']});
  const pages=[];
  const publish=()=>hub.publish({topics:['live-data'],resourceType:'live_data_sheet',resourceId:11,operation:'input_adopted'});
  const value=page=>page.$eval('#value',el=>el.textContent);
  const waitValue=async(page,expected)=>{
    try { await page.waitForFunction(expected=>document.querySelector('#value')?.textContent===String(expected),{timeout:5000},expected); }
    catch(error){
      const state=await page.evaluate(()=>({
        value:document.querySelector('#value')?.textContent,
        pending:document.querySelector('#pending')?.textContent,
        error:document.querySelector('#error')?.textContent,
        activeTag:document.activeElement?.tagName,
        manualOpen:Boolean(document.querySelector('[data-manual-calculation]')),
      }));
      throw new Error(JSON.stringify({expected,reads,errors,state}),{cause:error});
    }
  };
  const waitPending=page=>page.waitForFunction(()=>document.querySelector('#pending')?.textContent==='true');
  try {
    for(const width of [1440,390]){
      const page=await browser.newPage();pages.push(page);
      page.setDefaultTimeout(5000);
      // Background tabs pause requestAnimationFrame; poll DOM without depending on it.
      const waitForFunction=page.waitForFunction.bind(page);
      page.waitForFunction=(fn,options={},...args)=>waitForFunction(fn,{polling:50,...options},...args);
      page.on('pageerror',error=>errors.push(error.message));
      await page.setViewport({width,height:900});
      // Keep both simulated viewers visible except when explicitly exercising page suspension.
      await page.evaluateOnNewDocument(()=>Object.defineProperty(document,'hidden',{
        get:()=>window.__realtimeTestHidden===true,configurable:true,
      }));
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const assets=path.join(frontend,'dist/assets');
      for(const file of fs.readdirSync(assets).filter(name=>name.endsWith('.css')))
        await page.addStyleTag({content:fs.readFileSync(path.join(assets,file),'utf8')});
      for(const file of bundle.outputFiles) if(file.path.endsWith('.css'))await page.addStyleTag({content:file.text});
      await page.addScriptTag({content:bundle.outputFiles.find(file=>file.path.endsWith('.js')).text});
      await waitValue(page,100);
      await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent==='查看历史截图').click());
      await page.waitForSelector('[data-delete-backup="31"]');
    }
    assert.equal(hub.getClientCount(),2);
    console.log('realtime: both viewers connected');
    revenue=200;revision++;
    images=[{id:32,originalFilename:'other-user.png',status:'stored'},...images];publish();
    for(const page of pages){await waitValue(page,200);await page.waitForSelector('[data-delete-backup="32"]');}
    console.log('realtime: remote upload delivered');

    // Leave/re-enter the document: changes during the closed transport are not replayed.
    await pages[0].evaluate(()=>{
      // Include a pending debounce: closing SSE alone does not cancel a queued read.
      window.dispatchEvent(new Event('focus'));
      window.__realtimeTestHidden=true;
      window.dispatchEvent(new Event('pagehide'));
    });
    revenue=250;revision++;publish();
    await waitValue(pages[1],250);
    assert.equal(await value(pages[0]),'200');
    await pages[0].evaluate(()=>{
      window.__realtimeTestHidden=false;
      window.dispatchEvent(new Event('pageshow'));
    });
    await waitValue(pages[0],250);
    console.log('realtime: reconnect recovered');

    failed=true;publish();
    await pages[0].waitForFunction(()=>document.querySelector('#error')?.textContent.includes('test refresh unavailable'));
    await waitPending(pages[0]);assert.equal(await value(pages[0]),'250');
    failed=false;
    await pages[0].evaluate(()=>window.dispatchEvent(new Event('focus')));
    await pages[0].waitForFunction(()=>document.querySelector('#pending')?.textContent==='false');
    assert.equal(await pages[0].$eval('#error',el=>el.textContent),'');
    console.log('realtime: failed read recovered');

    // Real manual form stays mounted even after its input loses focus.
    const page=pages[0];await page.bringToFront();await page.click('#edit');
    await page.waitForSelector('[data-manual-calculation] textarea');
    await page.type('[aria-label="修正 成交金额"]','321');
    await page.type('[data-manual-calculation] textarea','保留未保存的原因');
    await page.click('#outside');
    revenue=300;revision++;publish();await waitPending(page);
    await waitValue(pages[1],300); // Enough real event/HTTP work to drain the debounce.
    assert.equal(await value(page),'250');
    assert.equal(await page.$eval('textarea',el=>el.value),'保留未保存的原因');
    assert.equal(await page.$eval('[aria-label="修正 成交金额"]',el=>el.value),'321');
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent==='取消').click());
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await waitValue(page,300);
    for(const item of pages){
      assert.equal(await item.$eval('#selected',el=>el.textContent),'11');
      assert.ok(await item.$('[data-backup-history]'),'history remains expanded');
      assert.equal(await item.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    }
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    assert.ok(reads.filter(url=>url.startsWith('/api/live-data-sheets?')).length>=6);
  } finally {
    await browser.close();hub.close();server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
