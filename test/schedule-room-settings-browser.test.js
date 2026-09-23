const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs");
const express=require("express");
const puppeteer=require("puppeteer-core");

test("房间品设置真实组件：失败保草稿、固定目标与版本、未知品和刷新回执", {timeout:120000}, async t=>{
  const frontend=path.resolve(__dirname,"../frontend/dashboard");
  const esbuild=require(require.resolve("esbuild",{paths:[frontend]}));
  const bundle=await esbuild.build({stdin:{resolveDir:frontend,loader:"jsx",contents:`
    import React from "react";import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {useScheduleRoomSettings} from "./src/schedule/hooks/useScheduleRoomSettings";
    import {ScheduleLarkSettingsDialog} from "./src/schedule/components/ScheduleLarkSettingsDialog";
    function Harness(){
      const [room,setRoom]=React.useState({slotIndex:1,revision:7,name:"吹风机直播间",productId:901,accountIds:[3]});
      window.setRoom=next=>flushSync(()=>setRoom(next));
      const h=useScheduleRoomSettings({activeRoom:room.name,activeRoomRecord:room,
        refreshDictionaries:async()=>({ok:window.refreshOk!==false})});
      window.h=h;
      return <><button onClick={h.open}>打开设置</button><output>{h.feedback?.message}</output>
        <ScheduleLarkSettingsDialog isOpen={h.isOpen} roomNameDraft={h.roomNameDraft}
          onRoomNameDraftChange={h.setRoomNameDraft} productIdDraft={h.productIdDraft}
          onProductIdDraftChange={h.setProductIdDraft} products={h.products}
          productsLoading={h.productsLoading} productsError={h.productsError} onRetryProducts={h.reloadProducts}
          accountIds={h.accountIdsDraft} accounts={[{id:3,displayName:"原账号",status:"confirmed"}]}
          onToggleAccount={h.toggleAccount} error={h.error} saving={h.saving}
          onClose={h.close} onSubmit={h.save} onOpenAccounts={()=>{}}/></>;
    }
    createRoot(document.getElementById("root")).render(<React.StrictMode><Harness/></React.StrictMode>);
  `},bundle:true,write:false,format:"iife",jsx:"automatic",alias:{"@":path.join(frontend,"src")},
    define:{"process.env.NODE_ENV":'"development"',"import.meta.env.VITE_API_BASE":'""',"import.meta.env.VITE_DEMO_MODE":'false'}});
  const app=express();app.use(express.json());
  const products=[{id:"901",name:"吹风机"},{id:"902",name:"水泵"}];
  let productMode="ok",putCode="REVISION_CONFLICT";const writes=[],pending=[];
  app.get("/api/schedules/operating-products",(req,res)=>{
    if(productMode==="hold"){pending.push(res);return;}
    if(productMode==="failed"){res.status(503).json({error:"字典暂时不可用"});return;}
    res.json({data:productMode==="malformed"?{}:products});
  });
  app.put("/api/schedules/rooms/:id",(req,res)=>{
    writes.push({id:Number(req.params.id),body:req.body});
    if(putCode){res.status(409).json({code:putCode,error:"controlled conflict"});return;}
    res.json({data:{slotIndex:Number(req.params.id),...req.body,revision:req.body.expectedRevision+1}});
  });
  app.get("/",(req,res)=>res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'));
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  let server;
  const click=(page,label)=>page.evaluate(label=>{
    const button=[...document.querySelectorAll("button")].find(el=>el.textContent.trim()===label);
    if(!button)throw Error("missing button "+label);button.click();
  },label);
  const read=page=>page.evaluate(()=>({name:document.querySelector('input[type=text]')?.value,
    product:document.querySelector("select")?.value,
    disabled:[...document.querySelectorAll("button")].find(el=>el.textContent.trim()==="保存设置")?.disabled}));
  try{
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    for(const width of [1440,390])await t.test("viewport "+width,async()=>{
      const page=await browser.newPage();page.setDefaultTimeout(7000);
      await page.setCacheEnabled(false);
      await page.setViewport({width,height:width===390?844:1000});
      const errors=[];page.on("pageerror",err=>errors.push(err.message));
      await page.goto("http://127.0.0.1:"+server.address().port);
      const assets=path.join(frontend,"dist/assets");
      for(const file of fs.readdirSync(assets).filter(name=>name.endsWith(".css"))){
        await page.addStyleTag({content:fs.readFileSync(path.join(assets,file),"utf8")});
      }
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.waitForFunction(()=>Boolean(window.h));
      productMode="failed";putCode="REVISION_CONFLICT";writes.length=0;
      await click(page,"打开设置");
      await page.waitForFunction(()=>document.body.textContent.includes("品字典读取失败"));
      assert.equal((await read(page)).disabled,true);
      await page.type('input[type=text]',"改名");
      productMode="ok";await click(page,"重试品字典");
      await page.waitForFunction(()=>document.querySelectorAll("select option").length===3);
      assert.equal((await read(page)).name,"吹风机直播间改名");
      await page.select("select","902");
      await page.evaluate(()=>setRoom({slotIndex:2,revision:99,name:"另一间",productId:902,accountIds:[]}));
      await page.evaluate(()=>{const form=document.querySelector("form");form.requestSubmit();form.requestSubmit();});
      await page.waitForFunction(()=>document.body.textContent.includes("直播间设置已被更新"));
      assert.equal(writes.length,1,"duplicate synchronous submits are single-flight");
      assert.deepEqual(writes[0],{id:1,body:{name:"吹风机直播间改名",productId:902,accountIds:[3],expectedRevision:7}});
      assert.equal((await read(page)).product,"902");
      const output=path.resolve(__dirname,"../output/playwright/streamer-t2d");
      fs.mkdirSync(output,{recursive:true});
      await page.screenshot({path:path.join(output,"conflict-"+width+".png"),fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await click(page,"保存设置");
      await page.waitForFunction(()=>!h.saving);
      assert.equal(writes.at(-1).body.expectedRevision,7,"refresh must not silently replace the baseline");
      await click(page,"取消");await click(page,"打开设置");
      await page.waitForFunction(()=>!h.productsLoading);
      putCode="";await page.evaluate(()=>{window.refreshOk=false;});
      await click(page,"保存设置");
      await page.waitForFunction(()=>document.body.textContent.includes("设置已保存，但页面刷新失败"));
      assert.equal(writes.at(-1).id,2);assert.equal(writes.at(-1).body.expectedRevision,99);
      assert.equal(await page.$("form"),null);
      await page.evaluate(()=>setRoom({slotIndex:1,revision:8,name:"旧品",productId:999,accountIds:[3]}));
      await click(page,"打开设置");await page.waitForFunction(()=>!h.productsLoading);
      assert.deepEqual(await read(page),{name:"旧品",product:"999",disabled:true});
      await page.select("select","");
      await click(page,"保存设置");
      await page.waitForFunction(()=>!h.isOpen);
      assert.equal(writes.at(-1).body.productId,null,"only explicit unconfigured choice sends null");
      // A malformed response is an error, not an empty product dictionary.
      productMode="malformed";await click(page,"打开设置");
      await page.waitForFunction(()=>document.body.textContent.includes("品字典响应无效"));
      assert.equal((await read(page)).disabled,true);await click(page,"取消");
      // Responses from a closed dialog cannot overwrite a new dialog's dictionary.
      productMode="hold";await click(page,"打开设置");
      await waitPending(1);
      await click(page,"取消");await click(page,"打开设置");
      await waitPending(2);
      const first=pending.shift(),second=pending.shift();
      second.json({data:[{id:999,name:"最新品"}]});
      await page.waitForFunction(()=>document.body.textContent.includes("最新品"));
      first.json({data:products});
      await page.waitForNetworkIdle({idleTime:100});
      assert.equal(await page.$eval("select",el=>el.textContent.includes("最新品")),true);
      assert.equal((await read(page)).disabled,false);
      assert.deepEqual(errors,[]);
      await page.close();
    });
  }finally{
    for(const response of pending.splice(0))response.end();
    await browser.close();
    if(server)await new Promise(resolve=>server.close(resolve));
  }
  async function waitPending(count) {
    const deadline=Date.now()+5000;
    while(pending.length<count && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(pending.length,count,"controlled requests must arrive before their timeout");
  }
});
