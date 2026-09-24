const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const puppeteer = require('puppeteer-core');
const {createScheduleService}=require('../src/services/schedule-service');

test('T4b3 actual roster uses product IDs, protects drafts and retains missing filter scope', {timeout:180000}, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', {paths:[frontend]}));
  const bundle = await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
    import {StreamersView} from './src/views/StreamersView';
    createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><StreamersView/></BrowserRouter></React.StrictMode>);
  `},bundle:true,write:false,outfile:'hr-roster-test.js',format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
    define:{'process.env.NODE_ENV':'"development"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'}});
  const css = fs.readdirSync(path.join(frontend,'dist/assets')).filter(f=>f.endsWith('.css')).map(f=>fs.readFileSync(path.join(frontend,'dist/assets',f),'utf8')).join('\n');
  const catalog = [{id:1,name:'水泵'},{id:2,name:'吹风机'}];
  const rows = [
    {id:1,name:'甲单品',productIds:[1],roomNames:['吹风机旧房间']},
    {id:2,name:'乙多品',productIds:[1,2],roomNames:[]},
    {id:3,name:'丙未分品',productIds:[],roomNames:['水泵旧房间']},
    {id:4,name:'丁已归档',productIds:[2],isActive:false},
    {id:5,name:'戊待核对',productIds:[99]},
  ].map(row=>({isActive:true,cooperationStatus:'full_time',revision:1,notes:'原备注',...row}));
  let products=catalog, roomReads=0, writes=[], workloadReads=[], holdFirst=false, held=[], notifyHeld=()=>{};
  const service=createScheduleService({repository:{
    async readStreamerWorkloadSources(id){return [{liveSheetId:100+id,actualStreamerId:id,businessDate:'2026-09-22',
      startMinute:600,endMinute:600+id*60,actualRoomId:1,actualRoomName:'合成直播间',actualAccountName:'合成账号',
      occurrenceState:'recorded',hasActualInput:true,reviewStatus:'pending'}];},
  }});
  const app=express();
  app.use((req,res,next)=>{if(req.method!=='GET'){writes.push(req.path);return res.status(403).json({error:'no writes in this test'});}next();});
  app.get('/test.js',(req,res)=>res.type('js').send(bundle.outputFiles[0].text));
  app.get('/test.css',(req,res)=>res.type('css').send(css));
  app.get('/streamers',(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  app.get('/api/schedules/streamers',(req,res)=>res.json({data:rows}));
  app.get('/api/schedules/operating-products',(req,res)=>res.json({data:products}));
  app.get('/api/schedules/rooms',(req,res)=>{roomReads++;res.status(503).json({error:'unrelated rooms unavailable'});});
  app.get('/api/schedules/streamers/:id/workload',async(req,res)=>{
    workloadReads.push({id:Number(req.params.id),...req.query});
    const result=await service.getStreamerWorkload(Number(req.params.id),req.query);
    const send=()=>res.json({data:result});
    if(holdFirst&&req.params.id==='1'){held.push(send);notifyHeld();return;}
    send();
  });
  app.get('/api/schedules/streamers/:id',(req,res)=>{
    const send=()=>res.json({data:{streamer:{...rows.find(row=>row.id===Number(req.params.id)),products:[catalog[0]]},
      cooperationPeriods:[],stagePeriods:[],historyIssues:[],lifecycleOperations:[]}});
    if(holdFirst&&req.params.id==='1'){held.push(send);return;}send();
  });
  app.get('/api/events',(req,res)=>{res.set('Content-Type','text/event-stream');res.write(': ready\n\n');req.on('close',()=>res.end());});
  // Unrelated background activity must not decide when profile assertions run.
  app.get('/gate/background',(_req,_res)=>{});
  app.get('/api/{*path}',(req,res)=>res.json({data:[]}));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for(const width of [1440,1024,390,320]) await t.test('viewport '+width,async()=>{
      products=catalog; roomReads=0; writes=[]; workloadReads=[];
      const page=await browser.newPage();page.setDefaultTimeout(7000);await page.setViewport({width,height:1000});
      const waitForFacts = trackFactRequests(page);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      try{
        await page.goto(base+'/streamers');
        await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        assert.equal(roomReads,0,'roster no longer depends on room endpoint');
        assert.equal(await page.evaluate(()=>document.querySelector('[aria-label="主播人员清单"]').textContent.includes('全部直播间')),false);
        await filter(page,'水泵');await names(page,['甲单品','乙多品']);
        // Explicit edit entry still reuses the guarded original drawer.
        await page.goto(base+'/streamers?productId=1&selected=1&edit=1');
        await page.waitForSelector('input[maxlength="200"]');
        const notes=await page.evaluateHandle(()=>[...document.querySelectorAll('input[maxlength="200"]')].find(el=>el.getClientRects().length));
        await notes.asElement().type('未保存');await notes.dispose();
        await filter(page,'吹风机');await text(page,'保存并继续');
        await button(page,'继续编辑');await names(page,['甲单品','乙多品']);
        assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input[maxlength="200"]')].some(el=>el.value==='原备注未保存')),true);
        await filter(page,'吹风机');await button(page,'放弃修改');await names(page,['乙多品']);
        await button(page,'取消');
        await filter(page,'归档 1');await names(page,['丁已归档']);
        await button(page,'清除筛选');await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        const search=await page.evaluateHandle(()=>[...document.querySelectorAll('input[placeholder]')].find(el=>el.getClientRects().length&&el.placeholder.startsWith('搜索主播')));
        await search.asElement().type('水泵');await search.dispose();await names(page,['甲单品','乙多品']);
        await button(page,'清除筛选');await filter(page,'需处理 2');await names(page,['丙未分品','戊待核对']);
        await page.goto(base+'/streamers?productId=1&scope=hired&selected=2&edit=1&startDate=2026-09-22&endDate=2026-09-23');
        await names(page,['甲单品','乙多品']);
        await page.waitForSelector('[role="dialog"]');
        const href=await page.evaluate(()=>[...document.querySelectorAll('a')].find(el=>el.getClientRects().length&&el.textContent.includes('查看工作量'))?.href);
        const target=new URL(href);assert.equal(target.pathname,'/streamers/2');
        const returnTo=target.searchParams.get('returnTo');const context=new URL(returnTo,base).searchParams;
        assert.equal(context.get('productId'),'1');assert.equal(context.get('selected'),'2');assert.equal(context.has('room'),false);
        assert.equal(target.searchParams.get('startDate'),'2026-09-22');
        assert.equal(context.get('endDate'),'2026-09-23');
        await page.goto(base+returnTo);await names(page,['甲单品','乙多品']);
        assert.equal(await page.evaluate(()=>document.querySelector('[aria-label="主播人员清单"] [aria-current=true] strong').textContent),'乙多品');
        products=[catalog[1]];
        await page.reload();await text(page,'范围已保留');await names(page,['甲单品','乙多品']);
        const output=path.resolve(__dirname,'../output/playwright/streamer-t4b3');fs.mkdirSync(output,{recursive:true});
        await page.screenshot({path:path.join(output,'missing-filter-'+width+'.png'),fullPage:true});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        await page.goto(base+'/streamers?productId=999');await text(page,'范围已保留');await names(page,[]);
        products=catalog;
        // Real HR workspace: one selected person's facts only, retained dates, direct section actions.
        workloadReads=[];
        await page.goto(base+'/streamers?productId=1&scope=hired&selected=1&startDate=2026-09-22&endDate=2026-09-23');
        await names(page,['甲单品','乙多品']);
        await summary(page,'1 小时 0 分钟');
        assert.ok(workloadReads.length>0);
        assert.ok(workloadReads.every(row=>row.id===1),'no per-roster workload fan-out');
        assert.equal(await page.$('[role="dialog"]'),null,'reading does not open editor');
        await page.evaluate(()=>document.querySelector('[role=listitem] button').click());
        await button(page,'下一位');await summary(page,'2 小时 0 分钟');
        assert.equal(new URL(page.url()).searchParams.get('startDate'),'2026-09-22');
        assert.equal(new URL(page.url()).searchParams.get('endDate'),'2026-09-23');
        assert.equal(await page.$eval('[data-workload-table] a',el=>new URL(el.href).searchParams.get('liveSheetId')),'102');
        await button(page,'档案资料');await button(page,'编辑档案');
        await page.waitForSelector('input[maxlength="200"]');
        const draft=await page.$('input[maxlength="200"]');await draft.type('人事草稿');
        await page.keyboard.press('Escape');await button(page,'继续编辑');
        assert.equal(await draft.evaluate(el=>el.value),'原备注人事草稿');
        await page.keyboard.press('Escape');await button(page,'放弃修改');
        await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
        await page.click('[aria-label="主播详情分区"] button');await summary(page,'2 小时 0 分钟');
        await button(page,'上月');
        const now=new Date(),shanghai=new Date(now.toLocaleString('en-US',{timeZone:'Asia/Shanghai'}));
        const previous=new Date(shanghai.getFullYear(),shanghai.getMonth()-1,1);
        assert.equal(new URL(page.url()).searchParams.get('startDate'),
          previous.getFullYear()+'-'+String(previous.getMonth()+1).padStart(2,'0')+'-01');
        await button(page,'本月');await page.waitForSelector('[data-workload-summary]');
        const hrOutput=path.resolve(__dirname,'../output/playwright/streamer-hr');fs.mkdirSync(hrOutput,{recursive:true});
        for(const theme of ['light','dark']){
          await page.evaluate(theme=>{
            document.documentElement.classList.toggle('dark',theme==='dark');
            document.documentElement.dataset.theme=theme;
          },theme);
          await checkLayout(page,width);
          await page.screenshot({path:path.join(hrOutput,'workspace-'+width+'-'+theme+'.png'),fullPage:true});
        }
        // The original date picker must remain operable and inside the viewport.
        await button(page,'自定义');await page.waitForSelector('[aria-label="自定义日期范围"]');
        assert.equal(await page.$eval('[aria-label="自定义日期范围"]',el=>{
          const box=el.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth+1;
        }),true,'date popup stays within the viewport');
        await button(page,'自定义');
        if(width===1440){
          await page.setViewport({width:720,height:500,deviceScaleFactor:2});
          await checkLayout(page,720);
          await page.screenshot({path:path.join(hrOutput,'workspace-reflow-200.png'),fullPage:true});
          await page.setViewport({width,height:1000,deviceScaleFactor:1});
        }
        if(width<1024)await button(page,'返回主播名册');
        await names(page,['甲单品','乙多品']);
        holdFirst=true;held=[];
        const started=new Promise(resolve=>{notifyHeld=resolve;});
        await page.goto(base+'/streamers?productId=1&selected=1&startDate=2026-09-22&endDate=2026-09-23');
        await started;await names(page,['甲单品','乙多品']);
        await page.evaluate(()=>document.querySelector('[role=listitem] button').click());
        await button(page,'下一位');await summary(page,'2 小时 0 分钟');
        holdFirst=false;held.splice(0).forEach(send=>send());
        const backgroundStarted=page.waitForRequest(req=>req.url().endsWith('/gate/background'));
        await page.evaluate(()=>{void fetch('/gate/background').catch(()=>{});});
        await backgroundStarted;
        await waitForFacts();await summary(page,'2 小时 0 分钟');
        assert.match(await page.$eval('.streamer-hr-detail h1',el=>el.textContent),/乙多品/,'late first-person profile cannot replace current person');
        await page.goto(base+'/streamers?room='+encodeURIComponent('水泵旧房间'));
        await text(page,'请按经营品重新选择');await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        assert.equal(roomReads,0);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
      }finally{await page.close();}
    });
  }finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
async function checkLayout(page,width){
  const geometry=await page.evaluate(()=>{
    const bounds=selector=>{const box=document.querySelector(selector).getBoundingClientRect();return {width:box.width,top:box.top,left:box.left,right:box.right};};
    const visible=selector=>!!document.querySelector(selector)?.getClientRects().length;
    return {overflow:document.documentElement.scrollWidth>innerWidth+1,
      roster:bounds('.streamer-hr-roster'),workspace:bounds('.streamer-hr-workspace'),table:bounds('[data-workload-table]'),
      tabs:[...document.querySelectorAll('[aria-label="主播详情分区"] button')].map(el=>({height:el.getBoundingClientRect().height,text:el.textContent})),
      back:visible('.streamer-hr-back'),rosterVisible:visible('.streamer-hr-roster'),
      searches:[...document.querySelectorAll('input[type=search]')].filter(el=>el.getClientRects().length).length,
      rowActions:document.querySelectorAll('.streamer-hr-person button').length,
      rowCount:document.querySelectorAll('.streamer-hr-person').length};
  });
  assert.equal(geometry.overflow,false,'page must not overflow horizontally');
  assert.deepEqual(geometry.tabs.map(tab=>tab.text),['工作量','合作历程','档案资料']);
  assert.ok(geometry.tabs.every(tab=>tab.height>=44),'section touch targets remain at least 44px');
  assert.equal(geometry.rowActions,geometry.rowCount,'one clear workload entry per roster row');
  if(width>=1024){
    assert.ok(geometry.workspace.width>geometry.roster.width,'facts receive more space than the directory');
    assert.ok(geometry.workspace.left>=geometry.roster.right-1,'panes do not overlap');
    assert.equal(geometry.searches,1,'one visible search at every desktop breakpoint');
    if(width===1440)assert.ok(geometry.table.top<760,'source table starts in the first desktop screen');
  }else{
    assert.equal(geometry.back,true,'mobile keeps an explicit return-to-roster action');
    assert.equal(geometry.rosterVisible,false,'mobile concentrates on the selected person');
  }
}
function trackFactRequests(page){
  const pending=new Set();
  page.on('request',request=>{
    // A new main document cannot deliver old fetch results into its React tree.
    // Chrome may omit terminal events for requests discarded during reload.
    // SPA person/range changes and iframe navigations must retain their requests.
    if(request.isNavigationRequest() && request.frame()===page.mainFrame()) pending.clear();
    if (/^\/api\/schedules\/streamers\/\d+(?:\/workload)?$/.test(new URL(request.url()).pathname)) pending.add(request);
  });
  page.on('requestfinished',request=>pending.delete(request));
  page.on('requestfailed',request=>pending.delete(request));
  return async()=>{
    const deadline=Date.now()+7000;
    while(pending.size && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(pending.size,0,'profile/workload requests must finish or be cancelled before checking late responses: '+
      [...pending].map(request=>new URL(request.url()).pathname+new URL(request.url()).search).join(', '));
    // Let completed fetch handlers and React rendering settle, not unrelated networking.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
}
test('fact barrier drops only replaced documents, retaining SPA and iframe pending facts',async()=>{
  const {EventEmitter}=require('node:events');
  const page=new EventEmitter(),main={},child={};
  page.mainFrame=()=>main;page.evaluate=async()=>{};
  const waitForFacts=trackFactRequests(page);
  const request=(pathname,navigation=false,frame=main)=>({url:()=> 'http://127.0.0.1'+pathname,
    isNavigationRequest:()=>navigation,frame:()=>frame});
  page.emit('request',request('/api/schedules/streamers/1'));
  // Reproduce a full reload with no terminal event for the discarded document.
  page.emit('request',request('/streamers?selected=2',true));
  await waitForFacts();
  const current=request('/api/schedules/streamers/2/workload');
  page.emit('request',current);
  page.emit('framenavigated',main); // history.pushState, not a new document
  page.emit('request',request('/iframe',true,child));
  let settled=false;const waiting=waitForFacts().then(()=>{settled=true;});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);
  page.emit('requestfinished',current);await waiting;
  const cancelled=request('/api/schedules/streamers/1');
  page.emit('request',cancelled);page.emit('requestfailed',cancelled);await waitForFacts();
});
async function names(page,expected){
  await page.waitForFunction(expected=>{
    const actual=[...document.querySelectorAll('[aria-label="主播人员清单"] [role=listitem] strong')].map(el=>el.textContent).sort();
    return JSON.stringify(actual)===JSON.stringify([...expected].sort());
  },{},expected);
}
async function summary(page,duration){await page.waitForFunction(value=>document.querySelector('[data-workload-summary]')?.textContent.includes(value),{},duration);}
async function text(page,value){await page.waitForFunction(value=>document.body.textContent.includes(value),{},value);}
async function button(page,value){await page.waitForFunction(value=>[...document.querySelectorAll('button')].some(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===value),{},value);await page.evaluate(value=>[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===value).click(),value);}
async function filter(page,value){await page.waitForFunction(value=>[...document.querySelectorAll('button[aria-pressed]')].some(el=>!el.closest('form')&&el.getClientRects().length&&el.textContent.trim()===value),{},value);await page.evaluate(value=>[...document.querySelectorAll('button[aria-pressed]')].find(el=>!el.closest('form')&&el.getClientRects().length&&el.textContent.trim()===value).click(),value);}
