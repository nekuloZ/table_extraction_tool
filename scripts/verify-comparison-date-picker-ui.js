const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{pathToFileURL}=require("node:url");
const express=require("express"),puppeteer=require("puppeteer-core");
const http=require("node:http");
const ROOT=path.resolve(__dirname,".."),output=path.join(ROOT,"output/comparison-date-picker");
async function main(){
  let browser,vite,server;
  try{
    process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
    process.chdir(path.join(ROOT,"frontend/dashboard"));
    const app=express();server=http.createServer(app);
    const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")));
    vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),server:{middlewareMode:true,hmr:{server},fs:{allow:[ROOT]}},appType:"custom"});
    app.use("/api",(_,res)=>res.status(405).end());
    app.get("/",async(req,res,next)=>{try{
      const entry=path.join(ROOT,"scripts/fixtures/comparison-date-picker-ui.jsx").replaceAll("\\","/");
      res.type("html").send(await vite.transformIndexHtml("/",'<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/'+entry+'"></script></body></html>'));
    }catch(e){next(e);}});
    app.use(vite.middlewares);
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const url="http://127.0.0.1:"+server.address().port;
    fs.mkdirSync(output,{recursive:true});
    if(process.argv.includes("--serve")){console.log("PREVIEW "+url);return;}
    browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage(),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    const click=async(label,root=".analysis-date-presets")=>{
      const element=await page.evaluateHandle((text,selector)=>[...document.querySelectorAll(selector+" button")].find(e=>e.textContent.trim()===text),label,root);
      assert.ok(element.asElement(),"button "+label);await element.asElement().click();await element.dispose();
    };
    const state=()=>page.$eval("output",e=>({updates:Number(e.dataset.updates),scope:JSON.parse(e.dataset.scope)}));
    const panel='.date-range-popover[role="dialog"]';
    await page.setViewport({width:1600,height:1000});await page.goto(url,{waitUntil:"networkidle0"});
    const height=()=>page.$eval(".comparison-global-filters",e=>e.getBoundingClientRect().height);
    const closedHeight=await height();
    await click("自定义");await page.waitForSelector(panel);
    assert.equal(await height(),closedHeight,"popover must not add a row");
    assert.deepEqual(await page.$$eval(".date-range-mode-options button",els=>els.map(e=>e.textContent)),["自然日","自然周","自然月","起止日期"]);
    await click("起止日期",panel);
    await page.screenshot({path:path.join(output,"desktop.png")});
    await click("8",panel);
    await new Promise(r=>setTimeout(r,550));
    assert.equal((await state()).updates,0,"half range must not apply");
    await click("10",panel);
    await page.waitForFunction(()=>document.querySelector("output").dataset.updates==="1");
    assert.equal((await state()).scope.startDate,"2026-09-08");
    assert.equal((await state()).scope.endDate,"2026-09-10");
    assert.equal(await page.$(panel),null);
    await click("自定义");await click("11",panel);await page.keyboard.press("Escape");
    assert.equal((await state()).updates,1);
    assert.ok(await page.evaluate(()=>document.activeElement.textContent.includes("自定义")));
    await click("自定义");
    await page.$eval(panel+' input[type=date]',e=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;setter.call(e,"2026-07-01");e.dispatchEvent(new Event("input",{bubbles:true}));});
    await click("应用范围",panel);
    await page.waitForFunction(()=>document.querySelector('[role="dialog"]').textContent.includes("最多 31 天"));
    assert.equal((await state()).updates,1);
    await page.keyboard.press("Escape");
    await click("昨日");await page.waitForFunction(()=>JSON.parse(document.querySelector("output").dataset.scope).dateRangeType==="yesterday");
    await click("近30天");await page.waitForFunction(()=>JSON.parse(document.querySelector("output").dataset.scope).dateRangeType==="last30");
    const range=(await state()).scope;
    assert.equal((Date.parse(range.endDate)-Date.parse(range.startDate))/86400000,29);
    await click("自定义");
    assert.deepEqual(await page.$$eval(panel+" input",els=>els.map(e=>e.value)),[range.startDate,range.endDate],"use applied dates not legacy preset dates");
    await page.keyboard.press("Escape");
    for(const width of [390,320]){
      await page.setViewport({width,height:844});await click("自定义");await page.waitForSelector(panel);
      const bounds=await page.$eval(panel,e=>{const r=e.getBoundingClientRect();return{left:r.left,right:r.right,bottom:r.bottom};});
      assert.ok(bounds.left>=0&&bounds.right<=width&&bounds.bottom<=844);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"no page overflow");
      await page.screenshot({path:path.join(output,"mobile-"+width+".png")});
      await page.keyboard.press("Escape");
    }
    await page.setViewport({width:1600,height:1000});await page.evaluate(()=>document.documentElement.classList.add("dark"));
    await click("自定义");await page.screenshot({path:path.join(output,"dark.png")});
    const pick=async label=>{await page.click(panel+' button[aria-label="'+label+'"]');await page.waitForSelector(panel,{hidden:true});};
    await click("自然日",panel);await pick("2026-08-20");
    assert.deepEqual([(await state()).scope.startDate,(await state()).scope.endDate],["2026-08-20","2026-08-20"]);
    await click("自定义");await click("自然周",panel);
    await pick("2026-08-31 至 2026-09-06");
    assert.deepEqual([(await state()).scope.startDate,(await state()).scope.endDate],["2026-08-31","2026-09-06"]);
    await click("自定义");await click("自然月",panel);await pick("2026-09");
    assert.deepEqual([(await state()).scope.startDate,(await state()).scope.endDate],["2026-09-01","2026-09-30"]);
    await click("自定义");
    await page.click(panel+' button[aria-label="上一年"]');await page.click(panel+' button[aria-label="上一年"]');
    await pick("2024-02");
    assert.deepEqual([(await state()).scope.startDate,(await state()).scope.endDate],["2024-02-01","2024-02-29"]);
    for(const width of [1600,390,320]){
      await page.setViewport({width,height:844});await click("自定义");
      for(const mode of ["自然日","自然周","自然月","起止日期"]){
        await click(mode,panel);
        assert.ok(await page.$eval(panel,e=>e.scrollWidth<=e.clientWidth+1),"picker has no horizontal clipping");
        await page.screenshot({path:path.join(output,"natural-"+width+"-"+mode+".png")});
      }
      await page.keyboard.press("Escape");
    }
    for(const consumer of ["streamer","materials"]){
      await page.setViewport({width:390,height:844});await page.goto(url+"?consumer="+consumer,{waitUntil:"networkidle0"});
      await click("自定义",".date-range-filter");
      await click("自然月",panel);await pick("2026-09");
      assert.deepEqual([(await state()).scope.startDate,(await state()).scope.endDate],["2026-09-01","2026-09-30"]);
      await click("自定义",".date-range-filter");await click("自然周",panel);
      assert.ok(await page.$eval(panel,e=>e.scrollWidth<=e.clientWidth+1));
      await page.screenshot({path:path.join(output,consumer+"-natural-week.png")});await page.keyboard.press("Escape");
      if(consumer==="materials"){
        await click("更多",".date-range-filter");
        assert.deepEqual(await page.$$eval(".date-range-extra-options button",els=>els.map(e=>e.textContent)),["近30天","近90天"]);
      }
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,"verification.json"),JSON.stringify({passed:true,checks:["no extra row","partial/cancel no apply","complete calendar range auto applies","31 day guard","yesterday and last30 preserve global scope","natural day","cross-month Monday-Sunday week","full month","leap February","all four modes desktop/390/320","Escape/focus","dark"],errors},null,2));
    console.log("PASS comparison date picker; evidence "+output);
  }finally{
    await browser?.close();
    if(!process.argv.includes("--serve")){await vite?.close();server?.close();}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
