const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const express=require('express');
const puppeteer=require('puppeteer-core');

test('T4a actual drawer keeps draft and revision together on refresh, review and save', {timeout:90000}, async t=>{
  const frontend=path.resolve(__dirname,'../frontend/dashboard');
  const esbuild=require(require.resolve('esbuild',{paths:[frontend]}));
  const bundle=await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {MemoryRouter} from 'react-router-dom';
    import {StreamerEditDrawer} from './src/streamers/components/StreamerEditDrawer';
    function Harness(){
      const [subject,setSubject]=React.useState({id:7,revision:1,name:'原姓名',notes:'',productIds:[1],cooperationStatus:'part_time',isActive:true});
      const [open,setOpen]=React.useState(true);
      const openerRef=React.useRef(null);
      window.setSubject=value=>flushSync(()=>setSubject(value));
      window.subject=subject;window.writes ||= [];
      return <><button id="opener" ref={openerRef} onClick={()=>setOpen(true)}>打开档案</button>{open &&
        <StreamerEditDrawer streamer={subject} products={[{id:1,name:'测试品'}]}
          onClose={()=>setOpen(false)} onDirtyChange={value=>{window.dirty=value}}
          fallbackFocusRef={openerRef}
          onRefresh={async()=>{if(window.refreshFails)return false;setSubject(window.nextSubject);return true}}
          onUpdate={async(id,body)=>{
            window.writes.push({id,body});
            if(window.failSave)throw {code:'REVISION_CONFLICT'};
            const result=window.holdSave ? await new Promise(resolve=>{window.resolveSave=resolve})
              : {...subject,...body,name:body.name.trim(),revision:body.expectedRevision+1};
            setSubject(current=>current.id===id?result:current);
            return result;
          }}/>
      }</>;
    }
    createRoot(document.getElementById('root')).render(<React.StrictMode><MemoryRouter><Harness/></MemoryRouter></React.StrictMode>);
  `},bundle:true,write:false,format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
  define:{'process.env.NODE_ENV':'"development"'}});
  const app=express();app.get('/',(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'));
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  let server;
  try{
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
    for(const width of [1440,390])await t.test('viewport '+width,async()=>{
      const page=await browser.newPage();page.setDefaultTimeout(6000);
      await page.setViewport({width,height:900});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto('http://127.0.0.1:'+server.address().port);
      for(const file of fs.readdirSync(path.join(frontend,'dist/assets')).filter(file=>file.endsWith('.css')))
        await page.addStyleTag({content:fs.readFileSync(path.join(frontend,'dist/assets',file),'utf8')});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.waitForSelector('input[type=text]');
      await page.waitForFunction(()=>document.activeElement===document.querySelector('input[type=text]'));
      // Clean same-ID refresh must replace values AND version.
      await page.evaluate(()=>setSubject({...subject,name:'远端姓名',revision:2}));
      await page.waitForFunction(()=>document.querySelector('input[type=text]').value==='远端姓名');
      await page.type('input[maxlength="200"]','本地备注');
      assert.equal(await saveDisabled(page),false,'clean refresh must not require conflict review for later edits');
      await page.evaluate(()=>setSubject({...subject,name:'另一员工改名',revision:3}));
      await page.waitForFunction(()=>document.body.textContent.includes('档案已被其他人更新'));
      assert.equal(await page.$eval('input[type=text]',el=>el.value),'远端姓名');
      assert.equal(await page.$eval('input[maxlength="200"]',el=>el.value),'本地备注');
      assert.equal(await saveDisabled(page),true);
      await choose(page,'保留我的修改');
      assert.equal(await saveDisabled(page),false);
      await page.type('input[maxlength="200"]','临时');
      assert.equal(await saveDisabled(page),true);
      await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');
      // A second remote change invalidates earlier field choices.
      await page.evaluate(()=>setSubject({...subject,name:'最新姓名',revision:4}));
      await page.waitForFunction(()=>document.querySelector('button[type=submit]').disabled);
      await choose(page,'保留我的修改');
      await click(page,'保存');
      await page.waitForFunction(()=>writes.length===1 && dirty===false);
      assert.deepEqual(await page.evaluate(()=>writes[0]),{id:7,body:{name:'远端姓名',notes:'本地备注',productIds:[1],expectedRevision:4}});
      await click(page,'打开档案');
      await page.waitForSelector('input[maxlength="200"]');
      // Save failure retains draft and the original version until explicit review.
      await page.type('input[maxlength="200"]','续写');
      await page.evaluate(()=>{window.failSave=true});
      await click(page,'保存');
      await page.waitForFunction(()=>document.body.textContent.includes('刷新并开始核对'));
      assert.equal(await page.$eval('input[maxlength="200"]',el=>el.value),'本地备注续写');
      await page.evaluate(()=>{window.refreshFails=true});
      await click(page,'刷新并开始核对');
      assert.equal(await saveDisabled(page),true);
      await page.evaluate(()=>{window.refreshFails=false;window.nextSubject={...subject,name:'服务端更新',revision:6}});
      await click(page,'刷新并开始核对');
      await page.waitForFunction(()=>document.body.textContent.includes('采用最新值'));
      await choose(page,'采用最新值');
      await page.evaluate(()=>{window.failSave=false});
      await click(page,'保存');
      await page.waitForFunction(()=>writes.length===3 && dirty===false);
      assert.equal(await page.evaluate(()=>writes.at(-1).body.expectedRevision),6);
      assert.equal(await page.evaluate(()=>writes.at(-1).body.name),'服务端更新');
      await click(page,'打开档案');await page.waitForSelector('input[maxlength="200"]');
      // Edits made during an in-flight save cannot be marked saved.
      await page.type('input[maxlength="200"]','提交');
      await page.evaluate(()=>{window.holdSave=true});
      await click(page,'保存');
      await page.waitForFunction(()=>Boolean(window.resolveSave));
      await page.type('input[maxlength="200"]','在途输入');
      await page.evaluate(()=>resolveSave({...subject,...writes.at(-1).body,name:'服务端规范姓名',revision:8}));
      await page.waitForFunction(()=>!document.querySelector('button[type=submit]')?.disabled);
      assert.equal(await page.$eval('input[maxlength="200"]',el=>el.value),'本地备注提交在途输入');
      assert.equal(await page.$eval('input[type=text]',el=>el.value),'服务端规范姓名');
      assert.equal(await page.evaluate(()=>dirty),true);
      // Discard is explicit and restores the actual saved baseline.
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role=alertdialog]');
      await click(page,'继续编辑');
      assert.equal(await page.evaluate(()=>document.querySelector('[role=dialog]').contains(document.activeElement)),true);
      const output=path.resolve(__dirname,'../output/playwright/streamer-t4a');fs.mkdirSync(output,{recursive:true});
      await page.screenshot({path:path.join(output,'draft-'+width+'.png'),fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      // A late save result for another person cannot clear or replace this person's draft.
      await click(page,'保存');
      await page.waitForFunction(()=>writes.length===5);
      await page.evaluate(()=>setSubject({id:9,revision:1,name:'另一主播',notes:'独立备注',productIds:[1],cooperationStatus:'trialing',isActive:true}));
      await page.waitForFunction(()=>document.querySelector('input[type=text]').value==='另一主播');
      await page.type('input[maxlength="200"]','新输入');
      await page.evaluate(()=>resolveSave({id:7,...writes.at(-1).body,revision:9}));
      await page.waitForFunction(()=>!document.querySelector('button[type=submit]')?.disabled);
      assert.equal(await page.$eval('input[type=text]',el=>el.value),'另一主播');
      assert.equal(await page.$eval('input[maxlength="200"]',el=>el.value),'独立备注新输入');
      assert.equal(await page.evaluate(()=>dirty),true);
      assert.deepEqual(errors,[]);
      await page.close();
    });
  }finally{await browser.close();if(server)await new Promise(resolve=>server.close(resolve));}
});
async function click(page,label){await page.evaluate(label=>{
  const button=[...document.querySelectorAll('button')].find(el=>el.textContent.trim()===label);
  if(!button||button.disabled)throw Error('button unavailable: '+label);button.click();
},label)}
async function choose(page,label){await page.evaluate(label=>{
  for(const button of [...document.querySelectorAll('button')].filter(el=>el.textContent.trim()===label))button.click();
},label)}
async function saveDisabled(page){return page.$eval('button[type=submit]',el=>el.disabled)}
