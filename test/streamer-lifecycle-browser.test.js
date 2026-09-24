const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const puppeteer = require('puppeteer-core');
const { normalizeStreamerTransitionCommand, planStreamerTransition } = require('../src/domain/streamer-lifecycle');
const oldOperation = '12345678-1234-4123-8123-123456789012';

test('T4c3 original management drawer: lifecycle dates, conflicts, recovery, undo and resume', { timeout: 120000 }, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', { paths: [frontend] }));
  const bundle = await esbuild.build({ stdin: { resolveDir: frontend, loader: 'jsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {BrowserRouter} from 'react-router-dom'; import {StreamersView} from './src/views/StreamersView';
    createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><StreamersView/></BrowserRouter></React.StrictMode>);
  ` }, bundle:true, write:false, outfile:'lifecycle-test.js', format:'iife', jsx:'automatic', alias:{'@':path.join(frontend,'src')},
    define:{'process.env.NODE_ENV':'"development"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'} });
  const css=fs.readdirSync(path.join(frontend,'dist/assets')).filter(file=>file.endsWith('.css')).map(file=>fs.readFileSync(path.join(frontend,'dist/assets',file),'utf8')).join('\n');
  const csrf='c'.repeat(43);
  let owner, row, posts, operations, receipts, lose, failRead, delayedPreview, missingStage = false;
  const detail=()=>({streamer:row,currentCooperationId:row.isActive?10:null,
    cooperationPeriods:[{id:10,streamerId:7,startDate:'2026-09-01',endDate:row.isActive?null:'2026-09-24',state:row.isActive?'open':'closed'}],
    stagePeriods:missingStage?[]:[{id:11,streamerId:7,cooperationId:10,state:row.isActive?'open':'closed',stage:row.cooperationStatus,startDate:'2026-09-01',endDate:row.isActive?null:'2026-09-24'}],historyIssues:[],lifecycleOperations:operations});
  const app=express();app.use(express.json());
  app.get('/test.js',(req,res)=>res.type('js').send(bundle.outputFiles[0].text));
  app.get('/test.css',(req,res)=>res.type('css').send(css));
  app.get('/streamers',(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="workbench-employee-auth" content="enabled"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  app.get('/api/auth/me',(req,res)=>res.json({data:{user:{id:owner,name:'员工'},expiresAt:Date.now()+600000,csrfToken:csrf}}));
  app.get('/api/schedules/operating-products',(req,res)=>res.json({data:[{id:1,name:'水泵'},{id:2,name:'吹风机'}]}));
  app.get('/api/schedules/streamers',(req,res)=>res.json({data:[row]}));
  app.get('/api/schedules/streamers/7',(req,res)=>{
    if(failRead){failRead=false;return res.status(503).json({error:'模拟当前历程读取中断'});}
    res.json({data:detail()});
  });
  app.get('/api/schedules/streamers/7/archive-preview',(req,res)=>{
    assert.equal(req.query.cooperationId,'10');
    const preview={cooperationId:10,endDate:req.query.endDate,revision:row.revision,
      conflicts:req.query.endDate<'2026-09-24'?[{liveSheetId:42,startDate:'2026-09-24'}]:[],
      historyIssues:[],affectedEntries:[{id:31,scheduleDate:'2026-09-25'}]};
    if(delayedPreview){delayedPreview=()=>res.json({data:preview});return;}
    res.json({data:preview});
  });
  app.post('/api/schedules/streamers/:id/lifecycle',(req,res)=>{
    assert.equal(req.get('X-CSRF-Token'),csrf);
    // Real domain validation, controlled state/network fixtures; not a production/database acceptance.
    try{normalizeStreamerTransitionCommand(req.params.id,req.body);}catch(error){return res.status(400).json({error:error.message,code:error.code});}
    posts.push({body:req.body,owner});
    let receipt=receipts.get(req.body.requestId);
    if(!receipt){
      if(req.body.expectedRevision!==row.revision)return res.status(409).json({code:'REVISION_CONFLICT',error:'档案版本冲突'});
      if(req.body.action==='change_stage'){
        try{planStreamerTransition({...detail(),streamer:{...row,is_active:row.isActive,cooperation_status:row.cooperationStatus}},
          normalizeStreamerTransitionCommand(req.params.id,req.body));}
        catch(error){return res.status(409).json({error:error.message,code:error.code});}
      }
      row={...row,isActive:req.body.action!=='end_cooperation',revision:row.revision+1};
      if(req.body.action==='change_stage')row={...row,cooperationStatus:req.body.stage};
      if(req.body.action==='resume_cooperation')row={...row,productIds:req.body.productIds,cooperationStatus:req.body.stage};
      operations.unshift({operationId:req.body.requestId,action:req.body.action,afterRevision:row.revision});
      receipt={streamer:{id:7,revision:row.revision},operation:{operationId:req.body.requestId,resultRevision:row.revision,replayed:false}};
      receipts.set(req.body.requestId,receipt);
    }else receipt={...receipt,operation:{...receipt.operation,replayed:true}};
    if(lose){lose=false;return res.status(503).json({error:'模拟提交后响应中断'});}
    if(posts.length===2){failRead=true;row={...row,name:'稍后更新的姓名',revision:9};}
    res.json({data:receipt});
  });
  app.get('/api/events',(req,res)=>{res.set('Content-Type','text/event-stream');res.write(': ready\n\n');req.on('close',()=>res.end());});
  app.get('/api/{*path}',(req,res)=>res.json({data:[]}));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try{
    for(const width of [1440,390])await t.test('viewport '+width,async()=>{
      owner='8';row={id:7,name:'待归档主播',isActive:true,revision:3,productIds:[1],cooperationStatus:'part_time',notes:''};
      posts=[];operations=[];receipts=new Map();lose=true;failRead=false;delayedPreview=false;
      const page=await browser.newPage();page.setDefaultTimeout(10000);await page.setViewport({width,height:1050});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
      try{
        const url='http://127.0.0.1:'+server.address().port+'/streamers?scope=all&selected=7&edit=1';
        await page.goto(url);await click(page,'归档主播');
        await page.waitForSelector('[aria-label="最后合作日"]');
        assert.equal(await page.$eval('[aria-label="最后合作日"]',el=>el.value),'');
        assert.equal(await disabled(page,'归档并标记待处理'),true);
        await value(page,'最后合作日','2026-09-23');await value(page,'生命周期操作原因','已核实结束合作');
        await click(page,'核对归档影响');await text(page,'数据单 #42');
        assert.equal(await disabled(page,'归档并标记待处理'),true);assert.equal(posts.length,0);
        await value(page,'最后合作日','2026-09-24');
        assert.equal(await disabled(page,'归档并标记待处理'),true);
        delayedPreview=true;await click(page,'核对归档影响');
        await page.waitForFunction(()=>document.body.textContent.includes('正在核对未来排班'));
        await value(page,'最后合作日','2026-09-25');
        await waitUntil(()=>typeof delayedPreview==='function');
        const finishPreview=delayedPreview;delayedPreview=false;finishPreview();
        await page.waitForNetworkIdle({idleTime:100});
        assert.equal(await disabled(page,'归档并标记待处理'),true,'stale preview cannot enable submission');
        await value(page,'最后合作日','2026-09-24');await click(page,'核对归档影响');await text(page,'受影响日期：2026-09-25');
        const screenshot=path.resolve(__dirname,'../.runtime/t4c3-'+width+'.png');
        await page.screenshot({path:screenshot,fullPage:true});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no horizontal overflow');
        await click(page,'归档并标记待处理');await text(page,'模拟提交后响应中断');
        assert.equal(posts.length,1);const original=posts[0];
        assert.deepEqual({...original.body,requestId:undefined},{action:'end_cooperation',expectedRevision:3,reason:'已核实结束合作',cooperationId:10,endDate:'2026-09-24',endType:'cooperation_ended',requestId:undefined});
        assert.equal(await page.$eval('[aria-label="最后合作日"]',el=>el.disabled||el.closest('fieldset').disabled),true);
        const saved=await page.evaluate(()=>sessionStorage.getItem('workbench:streamer-lifecycle:v1:8'));assert.ok(saved);
        await page.setViewport({width:width===1440?390:1440,height:1050});
        await text(page,'核对原生命周期请求');
        assert.equal(await page.$eval('[aria-label="生命周期操作原因"]',el=>el.value),'已核实结束合作');
        await page.reload();await text(page,'核对原生命周期请求');assert.equal(posts.length,1);
        owner='9';await page.reload();await text(page,'再次合作');
        assert.equal(await page.$('[data-lifecycle-editor]'),null);assert.equal(posts.length,1);
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('workbench:streamer-lifecycle:v1:8')),saved);
        owner='8';await page.reload();await text(page,'核对原生命周期请求');
        await click(page,'核对原生命周期请求');await text(page,'模拟当前历程读取中断');
        await text(page,'已收到生命周期回执');assert.equal(posts.length,2);assert.deepEqual(posts[1],original);
        await page.reload();await text(page,'已收到生命周期回执');
        await click(page,'核对原生命周期请求');
        await page.waitForFunction(()=>!document.querySelector('[data-lifecycle-editor]') && !sessionStorage.getItem('workbench:streamer-lifecycle:v1:8'));
        assert.equal(posts.length,2);await text(page,'稍后更新的姓名');
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('workbench:streamer-lifecycle:v1:8')),null);
        await click(page,'撤销最近归档');await page.waitForSelector('[aria-label="生命周期操作原因"]');
        await value(page,'生命周期操作原因','误归档核对');await click(page,'确认撤销归档');
        await text(page,'归档主播');
        assert.equal(posts.at(-1).body.action,'undo_archive');assert.equal(posts.at(-1).body.targetOperationId,original.body.requestId);
        assert.equal(posts.at(-1).body.expectedRevision,9);
        row={...row,isActive:false,revision:11};operations=[{operationId:oldOperation,action:'end_cooperation',afterRevision:11}];
        await page.reload();await click(page,'再次合作');
        await page.waitForSelector('[aria-label="再次合作开始日"]');
        assert.equal(await page.$eval('[aria-label="再次合作阶段"]',el=>el.value),'');
        await value(page,'再次合作开始日','2026-09-26');await value(page,'再次合作阶段','part_time');
        await value(page,'生命周期操作原因','重新合作已确认');await click(page,'确认再次合作');await text(page,'归档主播');
        assert.deepEqual({...posts.at(-1).body,requestId:undefined},{action:'resume_cooperation',expectedRevision:11,reason:'重新合作已确认',stage:'part_time',startDate:'2026-09-26',productIds:[1],requestId:undefined});

        // Reuse the same real drawer, employee-aware client and request recovery for stage changes.
        posts=[];receipts=new Map();lose=false;failRead=false;operations=[];
        row={...row,isActive:true,revision:20,cooperationStatus:'part_time'};
        missingStage=true;await page.reload();await click(page,'变更合作阶段');
        await text(page,'当前合作历程不完整');assert.equal(posts.length,0);
        assert.equal(await page.$('[aria-label="新合作阶段"]'),null);
        await click(page,'取消生命周期操作');
        missingStage=false;await click(page,'变更合作阶段');
        await page.waitForSelector('[aria-label="新合作阶段"]');
        assert.equal(await page.$eval('[aria-label="新合作阶段"]',el=>el.value),'');
        assert.equal(await page.$eval('[aria-label="阶段生效日期"]',el=>el.value),'');
        await text(page,'当前阶段：兼职');await text(page,'开始日 2026-09-01');
        await value(page,'新合作阶段','part_time');await value(page,'阶段生效日期','2026-09-02');
        await value(page,'生命周期操作原因','确认转全职');
        assert.equal(await disabled(page,'确认变更阶段'),true);await text(page,'不同的新阶段');
        await value(page,'新合作阶段','full_time');await value(page,'阶段生效日期','2026-09-01');
        assert.equal(await disabled(page,'确认变更阶段'),true);await text(page,'历史更正');
        assert.equal(posts.length,0);
        await value(page,'阶段生效日期','2026-09-02');
        assert.equal(await disabled(page,'确认变更阶段'),false);
        await page.screenshot({path:path.resolve(__dirname,'../.runtime/t4c4-stage-'+width+'.png'),fullPage:true});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        // A newer revision must reject, not silently retag the old draft.
        row={...row,revision:21};await click(page,'确认变更阶段');await text(page,'档案版本冲突');
        assert.equal(posts.length,1);assert.equal(posts[0].body.expectedRevision,20);
        assert.equal(row.cooperationStatus,'part_time');
        assert.equal(await page.$eval('[aria-label="生命周期操作原因"]',el=>el.value),'确认转全职');
        assert.equal(await page.evaluate(()=>sessionStorage.getItem('workbench:streamer-lifecycle:v1:8')),null);
        await click(page,'取消生命周期操作');await click(page,'变更合作阶段');
        await page.waitForSelector('[aria-label="新合作阶段"]');
        await value(page,'新合作阶段','full_time');await value(page,'阶段生效日期','2026-09-02');
        await value(page,'生命周期操作原因','确认转全职');
        posts=[];lose=true;
        await click(page,'确认变更阶段');await text(page,'模拟提交后响应中断');
        const stageRequest=posts[0];
        assert.deepEqual({...stageRequest.body,requestId:undefined},{action:'change_stage',expectedRevision:21,reason:'确认转全职',cooperationId:10,stage:'full_time',effectiveDate:'2026-09-02',requestId:undefined});
        assert.equal(row.cooperationStatus,'full_time');
        assert.equal(await page.$eval('[aria-label="新合作阶段"]',el=>el.disabled||el.closest('fieldset').disabled),true);
        await page.reload();await text(page,'核对原生命周期请求');assert.equal(posts.length,1);
        await click(page,'核对原生命周期请求');await text(page,'模拟当前历程读取中断');
        assert.deepEqual(posts[1],stageRequest);
        await page.reload();await text(page,'已收到生命周期回执');
        await click(page,'核对原生命周期请求');
        await page.waitForFunction(()=>!document.querySelector('[data-lifecycle-editor]') && !sessionStorage.getItem('workbench:streamer-lifecycle:v1:8'));
        assert.equal(posts.length,2);assert.equal(receipts.size,1);
        await text(page,'全职');
        assert.deepEqual(errors,[]);
      }finally{await page.close();}
    });
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
async function click(page,label){
  await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(el=>el.getClientRects().length&&el.textContent.trim()===label&&!el.disabled),{},label);
  const handle=await page.evaluateHandle(label=>[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&el.textContent.trim()===label&&!el.disabled),label);
  await handle.asElement().click();await handle.dispose();
}
async function disabled(page,label){return page.evaluate(label=>[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&el.textContent.trim()===label)?.disabled,label);}
async function text(page,label){await page.waitForFunction(label=>document.body.textContent.includes(label),{},label);}
async function value(page,label,value){await page.$eval('[aria-label="'+label+'"]',(el,value)=>{
  const prototype=el.tagName==='SELECT'?HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype,'value').set.call(el,value);
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
},value);}
async function waitUntil(predicate){const until=Date.now()+5000;while(!predicate()){if(Date.now()>until)throw Error('fixture response was not reached');await new Promise(resolve=>setTimeout(resolve,10));}}
