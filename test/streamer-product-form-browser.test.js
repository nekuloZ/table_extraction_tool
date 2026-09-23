const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const express = require("express");
const puppeteer = require("puppeteer-core");

test("T4b1 real product form uses create receipt retries and basic-edit fields only", { timeout: 90000 }, async t => {
  const frontend = path.resolve(__dirname, "../frontend/dashboard");
  const esbuild = require(require.resolve("esbuild", { paths: [frontend] }));
  const bundle = await esbuild.build({ stdin: { resolveDir: frontend, loader: "jsx", contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {MemoryRouter} from 'react-router-dom';
    import {StreamerEditDrawer} from './src/streamers/components/StreamerEditDrawer';
    import {createStreamerWriter} from './src/streamers/lib/create-streamer';
    const api={get:p=>request('GET',p),post:(p,b)=>request('POST',p,b)};
    async function request(method,path,body){
      const response=await fetch(path,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
      const data=await response.json();if(!response.ok)throw Object.assign(Error(data.error),{status:response.status,code:data.code});return data;
    }
    function Harness(){
      const [subject,setSubject]=React.useState(null);
      const [pending,setPending]=React.useState(null);
      const writer=React.useRef(null);if(!writer.current)writer.current=createStreamerWriter(api,{onPending:setPending});
      const [products,setProducts]=React.useState([{id:1,name:'水泵'},{id:2,name:'吹风机'}]);
      window.changeSubject=value=>flushSync(()=>setSubject(value));
      window.changeProducts=value=>flushSync(()=>setProducts(value));
      window.currentSubject=subject;
      return <StreamerEditDrawer streamer={subject} isNew={!subject} products={products} createPending={pending}
        onClose={()=>{window.closeAttempts=(window.closeAttempts||0)+1}}
        onCreate={async body=>{const result=await writer.current.submit(body);setSubject(result.streamer);return result.streamer}}
        onUpdate={async(id,body)=>{const result=await request('PUT','/api/schedules/streamers/'+id,body);setSubject(result.data);return result.data}}/>;
    }
    createRoot(document.getElementById('root')).render(<React.StrictMode><MemoryRouter><Harness/></MemoryRouter></React.StrictMode>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.join(frontend, "src") },
    define: { "process.env.NODE_ENV": '"development"' } });
  let posts = [], updates = [], row = null, loseFirstResponse = true;
  const app = express();app.use(express.json());
  app.get("/", (req,res) => res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'));
  app.post("/api/schedules/streamers", (req,res) => {
    posts.push(req.body);
    if (!row) row={id:7,revision:2,name:"服务端当前姓名",notes:req.body.notes,productIds:req.body.productIds,cooperationStatus:req.body.stage,isActive:true};
    if (loseFirstResponse) {loseFirstResponse=false;return res.status(503).json({error:"模拟提交后响应中断"});}
    res.json({data:{operation:{operationId:req.body.requestId,resultRevision:1,replayed:true},streamer:{...row,name:"旧回执姓名",revision:1}}});
  });
  app.get("/api/schedules/streamers", (req,res) => res.json({data:[row]}));
  app.put("/api/schedules/streamers/:id", (req,res) => {
    updates.push(req.body);
    if (req.body.expectedRevision !== row.revision) return res.status(409).json({code:"REVISION_CONFLICT",error:"conflict"});
    row={...row,...req.body,revision:row.revision+1};res.json({data:row});
  });
  const server = await new Promise(resolve=>{const value=app.listen(0,"127.0.0.1",()=>resolve(value));});
  const browser = await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  try {
    for (const width of [1440,390]) await t.test("viewport "+width,async()=>{
      posts=[];updates=[];row=null;loseFirstResponse=true;
      const page=await browser.newPage();page.setDefaultTimeout(6000);await page.setViewport({width,height:1000});
      const errors=[];page.on("pageerror",error=>errors.push(error.message));
      await page.goto("http://127.0.0.1:"+server.address().port);
      for(const file of fs.readdirSync(path.join(frontend,"dist/assets")).filter(file=>file.endsWith(".css")))
        await page.addStyleTag({content:fs.readFileSync(path.join(frontend,"dist/assets",file),"utf8")});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.waitForSelector("select");
      assert.equal(await page.$eval("select",el=>el.value),"");
      assert.equal(await page.$eval("input[type=date]",el=>el.value),"");
      assert.equal(await page.$eval("button[type=submit]",el=>el.disabled),true);
      await page.type("input[maxlength='40']","新主播");
      await button(page,"水泵");await button(page,"吹风机");
      await page.select("select","part_time");
      await page.$eval("input[type=date]",el=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"2026-09-23");
        el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
      });
      await page.type("input[maxlength='200']","新建备注");
      await page.waitForFunction(()=>!document.querySelector("button[type=submit]").disabled);
      await button(page,"保存");
      await page.waitForFunction(()=>document.body.textContent.includes("模拟提交后响应中断"));
      assert.equal(posts.length,1);
      assert.equal(await page.$eval("input[maxlength='40']",el=>el.disabled),true);
      await page.keyboard.press("Escape");assert.equal(await page.evaluate(()=>window.closeAttempts||0),0);
      await button(page,"保存");
      await page.waitForFunction(()=>window.currentSubject?.name==="服务端当前姓名");
      assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);
      assert.deepEqual(Object.keys(posts[0]).sort(),["name","stage","startDate","productIds","notes","requestId"].sort());
      assert.deepEqual(posts[0].productIds,[1,2]);
      assert.equal(posts[0].notes,"新建备注");
      assert.match(posts[0].requestId,/^[0-9a-f-]{36}$/);
      assert.equal(await page.$("select"),null);
      assert.equal(await page.$("input[type=date]"),null);
      await page.waitForFunction(()=>document.querySelector("input[maxlength='200']").value==="新建备注");
      await page.$eval("input[maxlength='200']",el=>{el.focus();el.setSelectionRange(el.value.length,el.value.length);});
      await page.type("input[maxlength='200']","编辑");
      await button(page,"吹风机");
      await button(page,"保存");
      await page.waitForFunction(()=>window.currentSubject?.revision===3);
      assert.deepEqual(updates,[{expectedRevision:2,name:"服务端当前姓名",productIds:[1],notes:"新建备注编辑"}]);
      // Legacy room assignments cannot auto-select products.
      await page.evaluate(()=>changeSubject({...currentSubject,id:9,productIds:[],roomIds:[1,2]}));
      await page.waitForFunction(()=>document.querySelector("button[type=submit]").disabled);
      assert.equal(await page.$$eval("[aria-pressed=true]",els=>els.length),0);
      assert.ok(await page.evaluate(()=>document.body.textContent.includes("未配置不代表全部品")));
      await button(page,"水泵");
      await page.evaluate(()=>changeProducts([]));
      await page.waitForFunction(()=>document.querySelector("button[type=submit]").disabled);
      assert.ok(await page.evaluate(()=>document.body.textContent.includes("原归属品已不在可用字典")));
      const output=path.resolve(__dirname,"../output/playwright/streamer-t4b1");fs.mkdirSync(output,{recursive:true});
      await page.screenshot({path:path.join(output,"product-form-"+width+".png"),fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      assert.deepEqual(errors,[]);await page.close();
    });
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
});
async function button(page,text){
  await page.waitForFunction(text=>[...document.querySelectorAll("button")].some(el=>el.textContent.trim()===text&&!el.disabled),{},text);
  await page.evaluate(text=>[...document.querySelectorAll("button")].find(el=>el.textContent.trim()===text&&!el.disabled).click(),text);
}
