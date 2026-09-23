const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const puppeteer = require('puppeteer-core');

test('T4b3 actual roster uses product IDs, protects drafts and retains missing filter scope', {timeout:90000}, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', {paths:[frontend]}));
  const bundle = await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
    import {StreamersView} from './src/views/StreamersView';
    createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><StreamersView/></BrowserRouter></React.StrictMode>);
  `},bundle:true,write:false,format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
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
  let products=catalog, roomReads=0, writes=[];
  const app=express();
  app.use((req,res,next)=>{if(req.method!=='GET'){writes.push(req.path);return res.status(403).json({error:'no writes in this test'});}next();});
  app.get('/test.js',(req,res)=>res.type('js').send(bundle.outputFiles[0].text));
  app.get('/test.css',(req,res)=>res.type('css').send(css));
  app.get('/streamers',(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  app.get('/api/schedules/streamers',(req,res)=>res.json({data:rows}));
  app.get('/api/schedules/operating-products',(req,res)=>res.json({data:products}));
  app.get('/api/schedules/rooms',(req,res)=>{roomReads++;res.status(503).json({error:'unrelated rooms unavailable'});});
  app.get('/api/events',(req,res)=>{res.set('Content-Type','text/event-stream');res.write(': ready\n\n');req.on('close',()=>res.end());});
  app.get('/api/{*path}',(req,res)=>res.json({data:[]}));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for(const width of [1440,390]) await t.test('viewport '+width,async()=>{
      products=catalog; roomReads=0; writes=[];
      const page=await browser.newPage();page.setDefaultTimeout(7000);await page.setViewport({width,height:1000});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      try{
        await page.goto(base+'/streamers');
        await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        assert.equal(roomReads,0,'roster no longer depends on room endpoint');
        assert.equal(await page.evaluate(()=>document.querySelector('[aria-label="主播人员清单"]').textContent.includes('全部直播间')),false);
        await filter(page,'水泵');await names(page,['甲单品','乙多品']);
        await page.evaluate(()=>[...document.querySelectorAll('[role=listitem] button')].find(el=>el.textContent.includes('甲单品')).click());
        const notes=await page.evaluateHandle(()=>[...document.querySelectorAll('input[maxlength="200"]')].find(el=>el.getClientRects().length));
        await notes.asElement().type('未保存');await notes.dispose();
        await filter(page,'吹风机');await text(page,'保存并继续');
        await button(page,'继续编辑');await names(page,['甲单品','乙多品']);
        assert.equal(await page.evaluate(()=>[...document.querySelectorAll('input[maxlength="200"]')].some(el=>el.value==='原备注未保存')),true);
        await filter(page,'吹风机');await button(page,'放弃修改');await names(page,['乙多品']);
        await filter(page,'归档 1');await names(page,['丁已归档']);
        await button(page,'清除筛选');await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        const search=await page.evaluateHandle(()=>[...document.querySelectorAll('input[placeholder]')].find(el=>el.getClientRects().length&&el.placeholder.startsWith('搜索主播')));
        await search.asElement().type('水泵');await search.dispose();await names(page,['甲单品','乙多品']);
        await button(page,'清除筛选');await filter(page,'需处理 2');await names(page,['丙未分品','戊待核对']);
        await page.goto(base+'/streamers?productId=1&scope=hired&selected=2');
        await names(page,['甲单品','乙多品']);
        if(width<1280)await page.evaluate(()=>[...document.querySelectorAll('[role=listitem] button')].find(el=>el.textContent.includes('乙多品')).click());
        const href=await page.evaluate(()=>[...document.querySelectorAll('a')].find(el=>el.getClientRects().length&&el.textContent.includes('查看历史详情'))?.href);
        const target=new URL(href);assert.equal(target.pathname,'/streamers/2');
        const returnTo=target.searchParams.get('returnTo');const context=new URL(returnTo,base).searchParams;
        assert.equal(context.get('productId'),'1');assert.equal(context.get('selected'),'2');assert.equal(context.has('room'),false);
        // Check the generated return context by reloading the real roster; detail redesign is a later batch.
        await page.goto(base+returnTo);await names(page,['甲单品','乙多品']);
        assert.equal(await page.evaluate(()=>document.querySelector('[aria-label="主播人员清单"] [aria-current=true] strong').textContent),'乙多品');
        products=[catalog[1]];
        await page.reload();await text(page,'范围已保留');await names(page,['甲单品','乙多品']);
        const output=path.resolve(__dirname,'../output/playwright/streamer-t4b3');fs.mkdirSync(output,{recursive:true});
        await page.screenshot({path:path.join(output,'missing-filter-'+width+'.png'),fullPage:true});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
        await page.goto(base+'/streamers?productId=999');await text(page,'范围已保留');await names(page,[]);
        products=catalog;
        await page.goto(base+'/streamers?room='+encodeURIComponent('水泵旧房间'));
        await text(page,'请按经营品重新选择');await names(page,['甲单品','乙多品','丙未分品','戊待核对']);
        assert.equal(roomReads,0);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
      }finally{await page.close();}
    });
  }finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
async function names(page,expected){
  await page.waitForFunction(expected=>{
    const actual=[...document.querySelectorAll('[aria-label="主播人员清单"] [role=listitem] strong')].map(el=>el.textContent).sort();
    return JSON.stringify(actual)===JSON.stringify([...expected].sort());
  },{},expected);
}
async function text(page,value){await page.waitForFunction(value=>document.body.textContent.includes(value),{},value);}
async function button(page,value){await page.waitForFunction(value=>[...document.querySelectorAll('button')].some(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===value),{},value);await page.evaluate(value=>[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===value).click(),value);}
async function filter(page,value){await page.waitForFunction(value=>[...document.querySelectorAll('button[aria-pressed]')].some(el=>!el.closest('form')&&el.getClientRects().length&&el.textContent.trim()===value),{},value);await page.evaluate(value=>[...document.querySelectorAll('button[aria-pressed]')].find(el=>!el.closest('form')&&el.getClientRects().length&&el.textContent.trim()===value).click(),value);}
