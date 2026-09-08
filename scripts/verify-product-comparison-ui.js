const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const express = require("express");
const http = require("node:http");
const puppeteer = require("puppeteer-core");
const {main:runDatabaseGate} = require("./verify-account-product-scope-postgres");
const {createLiveComparisonRouter} = require("../src/routes/live-comparison");
const {createSchedulesRouter} = require("../src/routes/schedules");
const {createScheduleService} = require("../src/services/schedule-service");
const {createScheduleRepository} = require("../src/db/repositories/schedule-repository");
const ROOT=path.resolve(__dirname,"..");

async function verify({pool,service,productIds}) {
  const output=path.join(ROOT,"output/product-comparison-t7-"+Date.now());
  fs.mkdirSync(output,{recursive:true});
  let vite,server,browser;
  const errors=[],requests=[],checks=[];
  const faults={read:false,delay:0};
  try {
    // 隔离样本：同账号跨品、长名称、未知身份；不接触真实账号。
    await pool.query("UPDATE account_product_periods SET product_id=$1 WHERE account_id=90042 AND start_date='2026-09-10'",[productIds[1]]);
    await pool.query("UPDATE live_accounts SET display_name=$1,normalized_name=$1 WHERE id=90043",["样本长名称账号用于手机换行与完整名称核对"]);
    const app=express();app.use(express.json());
    app.use("/api/live-comparison",async(req,res,next)=>{
      requests.push(req.originalUrl);
      if(faults.delay) await new Promise(r=>setTimeout(r,faults.delay));
      if(faults.read)return res.status(503).json({error:"gate intentional read failure"});
      next();
    },createLiveComparisonRouter({chainsService:service}));
    app.use("/api/schedules",createSchedulesRouter({service:createScheduleService({repository:createScheduleRepository(pool)})}));
    // 本 gate 验证证据按来源调用及失败反馈；审计真实内容留 T10。
    app.get(/^\/api\/(live|qianchuan)-data-sheets\/\d+\/review$/, (req,res)=>{
      requests.push(req.originalUrl);res.status(503).json({error:"gate intentional audit failure"});
    });
    // New analysis subscriptions must never fall through Vite to a developer backend.
    app.use("/api",(_req,res)=>res.status(404).json({error:"gate route not configured"}));
    app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
    process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
    process.chdir(path.join(ROOT,"frontend/dashboard"));
    const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
    server=http.createServer(app);
    vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),
      server:{middlewareMode:true,hmr:{server},fs:{allow:[ROOT]}},appType:"custom"});
    app.get("/product-comparison-gate",async(req,res,next)=>{
      try{res.type("html").send(await vite.transformIndexHtml(req.url,`<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/${path.join(ROOT,"scripts/fixtures/product-comparison-ui.jsx").replaceAll("\\","/")}"></script></body></html>`));}catch(e){next(e);}
    });
    app.use(vite.middlewares);
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const url="http://127.0.0.1:"+server.address().port+"/product-comparison-gate?date=2026-09-10";
    const executablePath=["C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p=>fs.existsSync(p));
    assert.ok(executablePath,"local Chromium required");
    browser=await puppeteer.launch({executablePath,headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage();page.setDefaultTimeout(15000);
    page.on("pageerror",e=>errors.push(e.stack || e.message));
    const socketEvents=[];
    const cdp=await page.createCDPSession();await cdp.send("Network.enable");
    cdp.on("Network.webSocketCreated",e=>socketEvents.push({type:"created",url:e.url}));
    cdp.on("Network.webSocketHandshakeResponseReceived",e=>socketEvents.push({type:"handshake",status:e.response.status}));
    const has=async text=>page.waitForFunction(t=>document.body.innerText.includes(t),{},text);
    const click=async text=>{
      await page.waitForFunction(t=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()===t&&!b.disabled),{},text);
      await page.evaluate(t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t&&!b.disabled).click(),text);
    };
    const snapshot=async name=>{
      await page.evaluate(async()=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));
      });
      await page.screenshot({path:path.join(output,name+".png"),fullPage:true});
    };
    const overviewText=()=>page.$eval(".product-comparison > .comparison-analysis-surface",el=>el.innerText);
    const productChains=product=>'.product-chain-workspace[data-product-id="'+product+'"]';
    const chooseAccount=async(product,id)=>{
      const selector=`#product-accounts-${product} tbody tr`;
      await page.waitForFunction((s,id)=>[...document.querySelectorAll(s)].some(el=>el.innerText.includes("ID "+id)),{},selector,id);
      await page.evaluate((s,id)=>[...document.querySelectorAll(s)].find(el=>el.innerText.includes("ID "+id)).click(),selector,id);
      await page.waitForSelector(".product-account-detail .comparison-period-summary");
    };
    await page.setViewport({width:1440,height:1000});await page.goto(url);
    await has("账号经营对比");
    assert.ok(await page.$$eval(".product-account-section",els=>els.length)>0);
    assert.deepEqual(await page.$$eval(".product-comparison > *",els=>els.slice(0,3).map(el=>el.className)),["comparison-analysis-surface","comparison-panel","product-chain-workspace"]);
    assert.ok(requests.every(r=>!r.includes("roomId=")));
    await snapshot("desktop-default");checks.push("overview then visible account lists then chains; no required room");
    await chooseAccount(productIds[1],90042);
    const total=await overviewText();
    assert.ok(total.includes("¥2,029"),"scope total equals independently expected 2029");
    await page.waitForSelector(productChains(productIds[1])+' [role="option"]');
    await page.click(productChains(productIds[1])+' [role="option"]');
    await has("查看审计与数据单");
    assert.equal(await overviewText(),total);
    await click("查看审计与数据单");await has("审计链未能读取");
    assert.ok(requests.some(r=>/^\/api\/live-data-sheets\/\d+\/review/.test(r)));
    await snapshot("desktop-account-chain");checks.push("account detail and evidence; selection leaves range total unchanged");
    // 同一账号的两个品：各自的链选择不能串用。
    await page.goto(url+"&dateRangeType=custom&startDate=2026-09-09&endDate=2026-09-10");
    await has("账号经营对比");await chooseAccount(productIds[0],90042);
    await page.waitForSelector(productChains(productIds[0])+' [role="option"]');
    await page.click(productChains(productIds[0])+' [role="option"]');
    await chooseAccount(productIds[1],90042);
    assert.equal(await page.$$eval(productChains(productIds[1])+' [role="option"][aria-selected="true"]',els=>els.length),0);
    await chooseAccount(productIds[0],90042);
    await page.waitForSelector(productChains(productIds[0])+' [role="option"][aria-selected="true"]');
    assert.equal(await page.$$eval("[id]",nodes=>{
      const ids=nodes.map(n=>n.id);return ids.length-new Set(ids).size;
    }),0,"expanded products must not duplicate DOM IDs");
    checks.push("same formal account under two products keeps separate selections");
    // 来源和筛选真实改变请求；不借用直播金额。
    await click("千川数据");await has("消耗 / ROI");
    await page.select(".comparison-product-select select",String(productIds[1]));
    await has("账号经营对比");await chooseAccount(productIds[1],90042);
    assert.ok(requests.at(-1).includes("source=qianchuan")&&requests.at(-1).includes("groupKey="));
    await snapshot("desktop-qianchuan");checks.push("qianchuan source and product scope");
    // 未分类独立分组，补丁保证能真实打开，不以整链替代。
    await page.goto(url+"&productId=unclassified");await has("账号经营对比");
    await page.waitForSelector("#product-accounts-unclassified tbody tr");
    await page.click("#product-accounts-unclassified tbody tr");
    await page.waitForSelector(".product-account-detail .comparison-period-summary");
    assert.ok(requests.at(-1).includes("groupKey=unclassified"));
    await snapshot("unclassified-detail");checks.push("unresolved group opens real independently scoped detail");
    for (const width of [1440,768,390,320]) for(const dark of [false,true]) {
      await page.setViewport({width,height:1000});
      await page.goto(url);await has("账号经营对比");
      await page.evaluate(d=>document.documentElement.classList.toggle("dark",d),dark);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page must not overflow; tables own their scroll");
      await snapshot(`matrix-${width}-${dark?"dark":"light"}`);
    }
    checks.push("1440/768/390/320 light/dark, no page horizontal overflow");
    await page.goto(url+"&productId="+productIds[1]+"&accountId=90043");await has("账号经营对比");
    await page.waitForSelector('.product-chain-accounts input:checked');
    assert.deepEqual(await page.$$eval('.product-chain-accounts input:checked',els=>els.map(el=>el.parentElement.innerText.includes("90043"))),[true]);
    await page.goto(url.replace("date=2026-09-10","date=2026-08-01"));await has("当前范围没有可对比场次");
    faults.read=true;await page.goto(url);await has("gate intentional read failure");await snapshot("read-error");
    assert.equal(await page.evaluate(()=>document.body.innerText.includes("当前范围没有可对比场次")),false,"read failure is not empty data");
    faults.read=false;await click("重试");await has("账号经营对比");
    faults.delay=800;await click("刷新");await has("正在刷新");faults.delay=0;
    await page.waitForFunction(()=>!document.body.innerText.includes("正在刷新"));checks.push("account filter, empty/read error/retry/loading states");
    await page.focus(".product-chain-accounts input");
    const beforeKey=await page.$eval(".product-chain-accounts input",el=>el.checked);
    await page.keyboard.press("Space");
    await page.waitForFunction(previous=>document.querySelector(".product-chain-accounts input").checked!==previous,{},beforeKey);
    checks.push("keyboard account selection and unique DOM IDs");
    fs.writeFileSync(path.join(output,"browser-diagnostics.json"),JSON.stringify({errors,socketEvents,checks},null,2));
    assert.ok(socketEvents.some(e=>e.type==="handshake"&&e.status===101),"Vite websocket must complete handshake");
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,"result.json"),JSON.stringify({passed:true,checks,requests,pageErrors:errors},null,2));
    console.log(JSON.stringify({browserPassed:true,output,checks}));
  } finally {
    if(browser)await browser.close();if(vite)await vite.close();
    if(server)await new Promise(r=>server.close(r));
  }
}
runDatabaseGate({afterVerify:verify}).catch(e=>{console.error(e.stack);process.exitCode=1;});
