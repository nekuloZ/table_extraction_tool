const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const puppeteer = require("puppeteer-core");

// Isolated boundary fixtures, no production requests or business writes.
const root = path.resolve(__dirname, "../frontend/dashboard");
const output = path.resolve(__dirname, "../output/playwright/sheet-timeline");
const fixture = `import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AccountSheetTimeline} from '/src/sheets/AccountSheetTimeline.jsx';
import {buildAccountTimelineRows} from '/src/sheets/accountTimeline.js';
import '/src/styles.css';
const day = [
 {id:1,accountId:1,accountName:'凌晨账号',hostName:'凌晨主播',startMinute:180,endMinute:420,status:'completed'},
 {id:2,accountId:2,accountName:'跨日账号',hostName:'跨日主播',startMinute:1380,endMinute:1860,status:'pending'},
 {id:3,accountId:1,accountName:'凌晨账号',hostName:'待确认主播',startMinute:null,endMinute:450,status:'pending'}
];
function Preview(){const [mode,setMode]=useState('day'),[selected,setSelected]=useState(null);
 const sheets=mode==='empty'?[]:mode==='invalid'?[day[2]]:mode==='short'?[{...day[0],startMinute:200,endMinute:245}]:day;
 return <main style={{padding:16,minWidth:0}}><h1>时间轴边界验证（测试数据）</h1>
 <nav>{['day','short','empty','invalid'].map(m=><button key={m} onClick={()=>setMode(m)} style={{padding:12}}>{m}</button>)}</nav>
 {['账号直播链','账号千川链'].map(title=><div key={title} style={{marginBottom:24}}><AccountSheetTimeline businessDate='2026-09-04' rows={buildAccountTimelineRows(sheets)} title={title} selectedId={selected} onSelectSheet={s=>setSelected(s.id)} scrollableHeightClassName='max-h-[17.5rem]'/></div>)}
 <output>已选择 {selected}</output></main>;
} createRoot(document.getElementById('root')).render(<Preview/>);`;

async function main() {
  let vite, browser;
  try {
    process.chdir(root);
    const { createServer, transformWithEsbuild } = await import(pathToFileURL(path.join(root, "node_modules/vite/dist/node/index.js")));
    vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), server: {host:"127.0.0.1",port:0,open:false}, plugins: [{
      name:"sheet-timeline-fixture",
      configureServer(server) { server.middlewares.use(async (req,res,next)=>{
        if (req.url.startsWith('/api/')) {res.statusCode=405;return res.end('Fixture only');}
        if (req.url==='/timeline-fixture') {res.setHeader('Content-Type','text/html');return res.end(await server.transformIndexHtml(req.url,'<html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="root"></div><script type="module" src="/timeline-fixture.jsx"></script></body></html>'));}
        next();
      }); },
      resolveId(id) { if(id==='/timeline-fixture.jsx')return '\0virtual:timeline-fixture.jsx'; },
      async load(id) { if(id==='\0virtual:timeline-fixture.jsx')return (await transformWithEsbuild(fixture,'timeline-fixture.jsx',{loader:'jsx',jsx:'transform'})).code; },
    }]});
    await vite.listen();
    const url='http://127.0.0.1:'+vite.httpServer.address().port+'/timeline-fixture';
    if(process.argv.includes('--serve')){console.log(url);return;}
    fs.mkdirSync(output,{recursive:true});
    browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
    const page=await browser.newPage(),errors=[],checks=[];
    page.on('pageerror',e=>errors.push(e.message));
    for(const width of [1440,768,390,320])for(const theme of ['light','dark']){
      await page.setViewport({width,height:900});
      await page.goto(url,{waitUntil:'networkidle0'});
      await page.waitForSelector('section[aria-label="账号直播链"] button');
      await page.evaluate(theme=>{document.documentElement.classList.toggle('dark',theme==='dark');document.documentElement.dataset.theme=theme;},theme);
      for(const title of ['账号直播链','账号千川链']){
        const prefix='section[aria-label="'+title+'"]';
        const early=await page.$(prefix+' button[title*="凌晨主播"]');
        assert.ok(early);
        assert.ok(await early.evaluate(e=>getComputedStyle(e).position==='absolute'),'early sheet is proportional');
        await early.click();
        assert.equal(await page.$eval('output',e=>e.textContent),'已选择 1');
        const scroller=await page.$(prefix+' div[tabindex="0"]');
        const fixedBefore=await page.$eval(prefix+' strong',e=>e.getBoundingClientRect().x);
        await scroller.evaluate(e=>e.scrollLeft=e.scrollWidth);
        assert.ok(Math.abs(await page.$eval(prefix+' strong',e=>e.getBoundingClientRect().x)-fixedBefore)<1,'account fixed');
        const late=await page.$(prefix+' button[title*="跨日主播"]');
        // 长按钮的中心可能位于窄屏外；点可见交集，不用 DOM click 绕过命中测试。
        const hit = await late.evaluate(e=>{const r=e.getBoundingClientRect(),s=e.closest('section').getBoundingClientRect();return {x:(Math.max(r.left,s.left+160)+Math.min(r.right,s.right-2))/2,y:(r.top+r.bottom)/2};});
        await page.mouse.click(hit.x,hit.y);
        await page.waitForFunction(()=>document.querySelector('output').textContent==='已选择 2',{timeout:2000}).catch(async error=>{await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});throw error;});
        assert.equal(await page.$eval('output',e=>e.textContent),'已选择 2');
        const invalid=await page.$(prefix+' button[title*="待确认主播"]');
        assert.ok(await invalid.evaluate(e=>e.textContent.includes('时段待确认')));
        await invalid.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('output').textContent==='已选择 3');
        await scroller.evaluate(e=>e.scrollLeft=0);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow');
      await page.screenshot({path:path.join(output,width+'-'+theme+'.png'),fullPage:true});
      for(const mode of ['short','invalid','empty']){
        await page.evaluate(mode=>[...document.querySelectorAll('nav button')].find(e=>e.textContent===mode).click(),mode);
        await page.waitForFunction(mode=>mode==='empty'?document.body.textContent.includes('当天没有可显示'):mode==='invalid'?document.querySelectorAll('section button[title*="时段待确认"]').length===2:document.body.textContent.includes('05:00'),{},mode);
        if(mode==='invalid')assert.equal(await page.$$eval('section span[style*="left"]',es=>es.length),0,'no invented axis');
      }
      checks.push({width,theme,passed:true});
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,'verification.json'),JSON.stringify({checks,errors,fixture:true},null,2));
    console.log('PASS shared timeline UI '+JSON.stringify(checks));
  }finally{await browser?.close();if(!process.argv.includes('--serve'))await vite?.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
