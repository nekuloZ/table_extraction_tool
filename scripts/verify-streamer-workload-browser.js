const assert=require('node:assert/strict');
const express=require('express');
const fs=require('node:fs');
const path=require('node:path');
const puppeteer=require('puppeteer-core');

async function verifyWorkloadBrowser({app,id,token,readExpected,mutate,control,outputPrefix='t5'}) {
  const frontend=path.resolve(__dirname,'../frontend/dashboard');
  const esbuild=require(require.resolve('esbuild',{paths:[frontend]}));
  const bundle=await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BrowserRouter,Routes,Route} from 'react-router-dom';
    import {StreamerDetailView} from './src/views/StreamerDetailView';
    createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><Routes>
      <Route path="/streamers/:streamerId" element={<StreamerDetailView/>}/>
      <Route path="/streamers" element={<p>返回管理页成功</p>}/>
    </Routes></BrowserRouter></React.StrictMode>);`},
    bundle:true,write:false,outfile:'streamer-workload-gate.js',format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
    define:{'process.env.NODE_ENV':'"development"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'}});
  const css=fs.readdirSync(path.join(frontend,'dist/assets')).filter(file=>file.endsWith('.css'))
    .map(file=>fs.readFileSync(path.join(frontend,'dist/assets',file),'utf8')).join('\n');
  const wrapper=express();
  wrapper.get('/test.js',(req,res)=>res.type('js').send(bundle.outputFiles.find(file=>file.path.endsWith('.js')).text));
  wrapper.get('/test.css',(req,res)=>res.type('css').send(css));
  wrapper.get(/^\/streamers(?:\/.*)?$/,(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="workbench-employee-auth" content="enabled"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  wrapper.use(app);
  const server=await new Promise(resolve=>{const s=wrapper.listen(0,'127.0.0.1',()=>resolve(s));});
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless:true,args:['--no-sandbox','--disable-gpu']});
    for(const width of [1440,390,320]) {
      const page=await browser.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.setViewport({width,height:1000});
      await page.setCookie({url:base,name:'wb_employee_session',value:token});
      const returnTo='/streamers?productId=901&scope=all&selected='+id+'&query=Gate&scrollY=100';
      const target=base+'/streamers/'+id+'?'+new URLSearchParams({startDate:'2026-09-22',endDate:'2026-09-23',returnTo});
      await page.goto(target);await visibleText(page,'直播工作量');await page.waitForSelector('[data-workload-summary]');
      const before=await readExpected();await assertSummary(page,before.summary);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'detail has no viewport overflow');
      const href=await page.$eval('[data-workload-table] a',node=>node.getAttribute('href'));
      assert.ok(href.startsWith('/live-data?'));assert.match(href,/liveSheetId=\d+/);
      const firstId=String(before.items[0].liveSheetId);assert.equal(new URL(href,base).searchParams.get('liveSheetId'),firstId);
      await click(page,'下一页');await visibleText(page,'第 2 页');await assertSummary(page,before.summary);
      await mutate();
      await click(page,'上一页');await visibleText(page,'来源已变化，请刷新工作量');
      assert.match(await page.$eval('[aria-label="工作量分页"]',node=>node.textContent),/第 2 页/);
      assert.equal(await page.$eval('[aria-label="工作量分页"] button',node=>node.disabled),true);
      await click(page,'刷新工作量');await visibleText(page,'第 1 页');
      const after=await readExpected();await assertSummary(page,after.summary);
      await page.click('input[type="checkbox"]');await page.waitForFunction(()=>document.querySelector('[aria-labelledby="streamer-workload-title"]')?.getAttribute('aria-busy')==='false');
      await assertSummary(page,after.summary);
      await visibleText(page,'共 '+after.summary.pendingSheetCount+' 张');
      const conflictHref=await page.$eval('[data-workload-table] .text-ed-warning a',node=>node.getAttribute('href'));
      assert.equal(new URL(conflictHref,base).searchParams.get('date'),'2026-09-21','outside-range source must open its own sheet day, not today');
      if(width===320) await page.evaluate(()=>document.documentElement.classList.add('dark'));
      await page.screenshot({path:path.resolve('.runtime/'+outputPrefix+'-workload-'+width+'.png'),fullPage:true});
      if(control) {
        const held=control.deferNext();
        await click(page,'刷新工作量');await held.started;
        await selectRange(page,'2020-01-01','2020-01-02');
        const empty={broadcastDays:0,verifiedDurationMinutes:0,actualSheetCount:0,pendingSheetCount:0};
        await assertSummary(page,empty);
        held.release();await page.waitForNetworkIdle({idleTime:100});
        await assertSummary(page,empty);
        control.failNext();await click(page,'刷新工作量');await visibleText(page,'Gate存储读取失败');
        await assertSummary(page,empty);
        await selectRange(page,'2026-09-22','2026-09-23');await assertSummary(page,after.summary);
      }
      assert.deepEqual(errors,[]);
      await click(page,'返回主播管理');await visibleText(page,'返回管理页成功');
      assert.equal(new URL(page.url()).searchParams.get('productId'),'901');
      assert.equal(new URL(page.url()).searchParams.get('selected'),String(id));
      await page.goto(base+'/streamers/'+encodeURIComponent('同名主播'));await visibleText(page,'请重新选择主播');
      assert.equal(await page.$('[data-workload-summary]'),null);
      await page.close();
    }
  } finally {
    await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
}
async function click(page,text) {
  const found=await page.evaluate(text=>{
    const button=[...document.querySelectorAll('button,a')].find(node=>node.textContent.trim()===text);
    if(!button||button.disabled)return false;button.click();return true;
  },text);assert.equal(found,true,'click '+text);
}
async function visibleText(page,text) {await page.waitForFunction(text=>document.body.textContent.includes(text),{timeout:15000},text);}
async function selectRange(page,start,end) {
  await click(page,'自定义');await click(page,'起止日期');
  for(const [index,value] of [[0,start],[1,end]]) {
    await page.evaluate(({index,value})=>{
      const input=document.querySelectorAll('.date-range-custom-panel input[type="date"]')[index];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    },{index,value});
  }
  await click(page,'应用范围');
}
async function assertSummary(page,summary) {
  const expected=[summary.broadcastDays+' 天',Math.floor(summary.verifiedDurationMinutes/60)+' 小时 '+summary.verifiedDurationMinutes%60+' 分钟',summary.actualSheetCount+' 张',summary.pendingSheetCount+' 张'];
  await page.waitForFunction(expected=>{
    const root=document.querySelector('[data-workload-summary]');
    return root&&expected.every((value,index)=>root.children[index]?.textContent.includes(value));
  },{timeout:15000},expected);
}
module.exports={verifyWorkloadBrowser};
