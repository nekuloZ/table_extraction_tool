const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const puppeteer = require("puppeteer-core");

test("实际排班编辑器：桌面手机同品候选、历史引用、刷新草稿和失败恢复", {timeout:120000}, async t => {
  const frontend=path.resolve(__dirname,"../frontend/dashboard");
  const esbuild=require(require.resolve("esbuild",{paths:[frontend]}));
  const bundle=await esbuild.build({stdin:{resolveDir:frontend,loader:"jsx",contents:`
    import React from "react"; import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {ShiftEditor} from "./src/schedule/components/ShiftEditor";
    const rooms=[{slotIndex:1,name:"吹风机直播间",productId:2,accounts:[]},
      {slotIndex:2,name:"水泵直播间",productId:1,accounts:[]},
      {slotIndex:5,name:"未分品直播间",productId:null,accounts:[]}];
    const streamers=[{id:7,name:"同品主播",isActive:true,productIds:[2],roomIds:[2]},
      {id:8,name:"多品主播",isActive:true,productIds:[1,2]},
      {id:9,name:"异品主播",isActive:true,productIds:[1],roomIds:[1]},
      {id:10,name:"归档主播",isActive:false,productIds:[2]},
      {id:11,name:"未分品主播",isActive:true,productIds:[]}];
    const initial={id:41,revision:3,roomId:1,roomName:rooms[0].name,streamerId:7,
      hostNames:["同品主播"],hostNameSnapshot:"同品主播",scheduleDate:"2099-09-23",startMinute:600,endMinute:660,notes:""};
    function Harness() {
      const [props,setProps]=React.useState({rooms,streamers,shift:initial});
      window.changeProps=next=>flushSync(()=>setProps(current=>({...current,...next})));
      window.props=props; window.refreshCount=window.refreshCount||0;
      return <ShiftEditor isOpen={true} {...props} entries={[]} selectedDate="2099-09-23"
        activeRoom="吹风机直播间" onClose={()=>{window.closed=true}} onSaved={()=>{window.saved=true}}
        onDeleted={()=>{}} onRefresh={async()=>{window.refreshCount++;changeProps({rooms:props.rooms.map(x=>({...x})),
          shift:{...props.shift},streamers:props.streamers.map(x=>({...x}))})}}/>;
    }
    createRoot(document.getElementById("root")).render(<React.StrictMode><Harness/></React.StrictMode>);
  `},bundle:true,write:false,format:"iife",jsx:"automatic",alias:{"@":path.join(frontend,"src")},
    define:{"process.env.NODE_ENV":'"development"',"import.meta.env.VITE_API_BASE":'""',"import.meta.env.VITE_DEMO_MODE":'false'}});
  const app=express();app.use(express.json());const writes=[];let failure="SCHEDULE_PRODUCT_CONFLICT";
  app.put("/api/schedules/:id",(req,res)=>{writes.push(req.body);res.status(409).json({code:failure,error:"controlled failure"});});
  app.get("/",(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'));
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||"C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless:true,args:["--disable-background-networking"]});
  const output=path.resolve(__dirname,"../output/playwright/streamer-t2c");fs.mkdirSync(output,{recursive:true});
  const click=(page,text)=>page.evaluate(text=>{
    const button=[...document.querySelectorAll("button")].find(el=>el.textContent.trim()===text);
    if(!button)throw Error("missing button: "+text);button.click();
  },text);
  const state=page=>page.evaluate(()=>({
    buttons:[...document.querySelectorAll("button[aria-pressed]")].map(el=>el.textContent.trim()),
    note:document.querySelector("textarea").value,
    disabled:[...document.querySelectorAll("button")].find(el=>el.textContent.trim()==="保存")?.disabled,
    text:document.body.textContent,
  }));
  try {
    for (const width of [1440,390]) await t.test("viewport "+width,async()=>{
      writes.length=0;failure="SCHEDULE_PRODUCT_CONFLICT";
      const page=await browser.newPage();page.setDefaultTimeout(7000);
      await page.setViewport({width,height:width===390?844:1000});
      const errors=[];page.on("pageerror",error=>errors.push(error.message));
      await page.goto("http://127.0.0.1:"+server.address().port);
      const assets=path.join(frontend,"dist/assets");
      const cssFiles=fs.readdirSync(assets).filter(name=>name.endsWith(".css"));
      assert.ok(cssFiles.length,"must run build:dashboard before this browser gate");
      for(const name of cssFiles)await page.addStyleTag({content:fs.readFileSync(path.join(assets,name),"utf8")});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.waitForSelector("button[aria-pressed]");
      assert.deepEqual((await state(page)).buttons,["同品主播","多品主播"]);
      await page.type("textarea","需要保留的备注");
      await click(page,"保存");
      await page.waitForFunction(()=>document.body.textContent.includes("主播归属品或录用状态已变化"));
      assert.equal(writes.length,1);assert.equal(writes[0].streamerId,7);
      await click(page,"刷新排班并保留草稿");
      await page.waitForFunction(()=>window.refreshCount===1);
      assert.equal((await state(page)).note,"需要保留的备注");
      await page.evaluate(()=>changeProps({streamers:props.streamers.map(x=>x.id===7?{...x,isActive:false}:x),
        rooms:props.rooms.map(x=>({...x})),shift:{...props.shift,notes:"远端变更",revision:4}}));
      assert.equal((await state(page)).note,"需要保留的备注");
      assert.match((await state(page)).text,/原排班主播：同品主播/);
      assert.equal((await state(page)).disabled,false,"unchanged original reference can keep notes");
      await click(page,"2小时");
      assert.equal((await state(page)).disabled,true,"moving archived placement must revalidate");
      await page.screenshot({path:path.join(output,"history-"+width+".png"),fullPage:true});
      await click(page,"多品主播");assert.equal((await state(page)).disabled,false);
      // Room selection uses the real existing Headless UI listbox.
      await page.click("button[aria-haspopup=listbox]");
      await page.waitForSelector('[role="option"]');
      await page.$$eval('[role="option"]',els=>els.find(el=>el.textContent.includes("未分品直播间")).click());
      await page.waitForFunction(()=>document.body.textContent.includes("当前直播间未配置品"));
      assert.deepEqual((await state(page)).buttons,[]);
      assert.equal((await state(page)).disabled,true);
      assert.equal((await state(page)).note,"需要保留的备注");
      await page.screenshot({path:path.join(output,"missing-product-"+width+".png"),fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      const saveBox=await page.evaluate(()=>{const el=[...document.querySelectorAll("button")].find(el=>el.textContent.trim()==="保存");
        const rect=el.getBoundingClientRect();return {top:rect.top,bottom:rect.bottom,height:innerHeight};});
      assert.ok(saveBox.top>=0 && saveBox.bottom<=saveBox.height+1,"save action remains visible");
      assert.deepEqual(errors,[]);
      await page.close();
    });
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
});
