const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const express = require("express");
const puppeteer = require("puppeteer-core");
const {main:runDatabaseGate} = require("./verify-account-product-scope-postgres");
const {createStreamerComparisonRouter} = require("../src/routes/streamer-comparison");
const {createStreamerComparisonService} = require("../src/services/streamer-comparison-service");
const {createSchedulesRouter} = require("../src/routes/schedules");
const {createScheduleService} = require("../src/services/schedule-service");
const {createScheduleRepository} = require("../src/db/repositories/schedule-repository");
const {createAccountProductPeriodRepository}=require("../src/db/repositories/account-product-period-repository");
const {createAccountProductPeriodService}=require("../src/services/account-product-period-service");
const ROOT=path.resolve(__dirname,"..");

async function verify({pool,service,productIds}) {
  const output=path.join(ROOT,"output/streamer-product-t8-"+Date.now());
  fs.mkdirSync(output,{recursive:true});
  let vite,server,browser;
  const errors=[],requests=[],checks=[];
  const faults={read:false,delay:0};
  try {
    // 仅修改隔离样本：停用主播与其他房间绑定不影响历史比较资格。
    await pool.query("UPDATE account_product_periods SET product_id=$1 WHERE account_id=90042 AND start_date='2026-09-10'",[productIds[1]]);
    await pool.query("UPDATE schedule_streamers SET is_active=false,room_ids=ARRAY[5]::smallint[] WHERE id=90008");
    await pool.query("INSERT INTO schedule_streamers(id,name,room_ids) VALUES (90009,'第二主播',ARRAY[5]),(90010,'待补录主播',ARRAY[5]),(90011,'没有数据的长名称主播用于窄屏完整显示核对',ARRAY[5])");
    await pool.query("UPDATE live_data_sheets SET actual_streamer_id=90009,actual_streamer_name_snapshot='第二主播' WHERE id=5");
    await pool.query(`INSERT INTO live_data_sheets(id,account_id,business_date,room_id,room_name,host_name,account_name,start_minute,end_minute,actual_streamer_id,actual_streamer_name_snapshot,occurrence_state,status,final_metrics,room_name_snapshot)
      VALUES(9,90043,'2026-09-10',1,'样本房间','待补录主播','样本乙',1100,1160,90010,'待补录主播','recorded','pending','{}'::jsonb,'样本房间')`);
    const app=express();app.use(express.json());
    const streamerService=createStreamerComparisonService({chainsService:service});
    app.use("/api/streamer-comparison",async(req,res,next)=>{
      requests.push(req.originalUrl);
      if(faults.delay) await new Promise(r=>setTimeout(r,faults.delay));
      if(faults.read || (faults.availability && req.path==="/availability"))return res.status(503).json({error:"gate intentional read failure"});
      next();
    },createStreamerComparisonRouter({service:streamerService}));
    app.use("/api/schedules",createSchedulesRouter({service:createScheduleService({repository:createScheduleRepository(pool)}),accountProductPeriodService:createAccountProductPeriodService({pool,repository:createAccountProductPeriodRepository(pool)})}));
    app.use("/api",(_req,res)=>res.status(404).json({error:"gate route not configured"}));
    app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
    process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
    process.chdir(path.join(ROOT,"frontend/dashboard"));
    const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
    vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),
      server:{middlewareMode:true,fs:{allow:[ROOT]}},appType:"custom"});
    app.get("/streamer-product-gate",async(req,res,next)=>{
      try{res.type("html").send(await vite.transformIndexHtml(req.url,`<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/${path.join(ROOT,"scripts/fixtures/streamer-product-ui.jsx").replaceAll("\\","/")}"></script></body></html>`));}catch(e){next(e);}
    });
    app.use(vite.middlewares);
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    const url="http://127.0.0.1:"+server.address().port+"/streamer-product-gate?date=2026-09-10";
    const executablePath=["C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p=>fs.existsSync(p));
    assert.ok(executablePath,"local Chromium required");
    browser=await puppeteer.launch({executablePath,headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage();page.setDefaultTimeout(15000);
    page.on("pageerror",e=>errors.push(e.message));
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
    const base=url.split("?")[0]+"?dateRangeType=custom&startDate=2026-09-10&endDate=2026-09-10";
    const chosen=base+"&productId="+productIds[1];
    const self=chosen+"&mode=self&streamerIds=90008";
    const roster='[aria-labelledby="streamer-roster-heading"]';
    const hasResult=()=>has("已应用：");
    const candidate=async(name)=>page.evaluate((r,n)=>[...document.querySelectorAll(r+" li button")].find(b=>b.innerText.includes(n)).innerText,roster,name);
    const pick=async(name)=>{
      await page.evaluate((r,n)=>[...document.querySelectorAll(r+" li button")].find(b=>b.innerText.includes(n)).click(),roster,name);
    };
    await page.setViewport({width:1440,height:1000});await page.goto(base);
    await has("没有数据的长名称主播");
    assert.equal(requests.length,0,"without product no analysis request");
    await page.select("#streamer-comparison-product",String(productIds[1]));
    await has("无数据");
    await page.waitForFunction(()=>!document.querySelector('[aria-labelledby="streamer-roster-heading"]').innerText.includes("正在核对"));
    assert.match(await candidate("样本主播"),/已停用/);
    assert.match(await candidate("第二主播"),/已确认/);
    assert.match(await candidate("没有数据"),/无数据/);
    await page.type("#streamer-roster-search","90009");
    assert.equal(await page.$$eval(roster+" li",els=>els.length),1);
    // 原生键盘清空搜索，以 React 事件更新输入。
    await page.click("#streamer-roster-search");await page.keyboard.down("Control");await page.keyboard.press("KeyA");await page.keyboard.up("Control");await page.keyboard.press("Backspace");
    await has("没有数据的长名称主播");
    await pick("样本主播");await pick("第二主播");await click("开始对比");await hasResult();
    assert.ok(new URL(page.url()).searchParams.get("productId"));
    assert.ok(requests.every(r=>!r.includes("roomId=")));
    await snapshot("inter-desktop");
    const overviewRequests=()=>requests.filter(r=>r.includes("/overview")).length;
    const beforeTabs=overviewRequests();
    for(const tab of ["按账号","按场次","按时段","主播总览"]) {await click(tab);await page.waitForSelector("table");}
    assert.equal(overviewRequests(),beforeTabs,"dimension changes must not refetch");
    checks.push("single product, optional formal account, complete searchable roster including inactive/out-of-room, four dimensions");

    await page.goto(self+"&accountId=90042");await hasResult();await has("当前范围表现");
    assert.match(await page.$eval('[aria-label="分析维度"]',el=>el.innerText),/水泵/);
    const direct=await streamerService.getOverview({source:"live",mode:"self",startDate:"2026-09-10",endDate:"2026-09-10",productId:productIds[1],accountId:90042,streamerIds:[90008]});
    assert.equal(direct.selectedProfiles[0].metrics.liveRevenue.value,1299);
    assert.equal(direct.comparison.availability.status,"missing_baseline");
    await snapshot("self-current-only");
    await page.select("#streamer-comparison-product",String(productIds[0]));
    await has("当前范围无已确认场次，将保留上一周期证据");
    assert.equal(await page.$$eval(roster+' button[aria-pressed="true"]',els=>els.length),1,"changing product preserves selected streamer");
    await click("查看上一周期");await has("当前范围无已确认场次，已保留上一周期证据");
    await snapshot("self-baseline-only");
    checks.push("same-product self comparison, no cross-product baseline, baseline-only evidence, selection retained");

    await page.goto(self+"&source=qianchuan");await hasResult();
    await has("待补录（缺本来源）");
    for(const tab of ["按账号","按场次","按时段","个人总览"])await click(tab);
    const q=await streamerService.getOverview({source:"qianchuan",mode:"self",startDate:"2026-09-10",endDate:"2026-09-10",productId:productIds[1],streamerIds:[90008]});
    assert.equal(q.selectedProfiles[0].metrics.qianchuanGmv.value,57);
    assert.equal(q.selectedProfiles[0].metrics.liveRevenue,undefined);
    await snapshot("self-qianchuan");
    checks.push("qianchuan independent metrics and missing-source status; full dimensions retained");

    // 证据只验证所选已确认数据单的深链，完整详情渲染留 T10。
    await click("按场次");
    await page.waitForSelector('tr[tabindex="0"]');
    await page.click('tr[tabindex="0"]');
    if(new URL(page.url()).pathname==="/streamer-product-gate"){
      await page.waitForSelector('[role="dialog"]');
      await page.evaluate(()=>[...document.querySelectorAll('[role="dialog"] li button')].find(b=>!b.disabled).click());
    }
    await page.waitForFunction(()=>location.pathname==="/qianchuan-data");
    assert.ok(Number(new URL(page.url()).searchParams.get("sheetId"))>100);
    checks.push("confirmed qianchuan evidence deep link preserves source and sheet ID");

    for(const width of [1440,768,390,320])for(const dark of [false,true]){
      await page.setViewport({width,height:1000});await page.goto(self);await hasResult();await has("没有数据的长名称主播");
      await page.waitForFunction(()=>!document.querySelector('[aria-labelledby="streamer-roster-heading"]').innerText.includes("正在核对"));
      await page.evaluate(d=>document.documentElement.classList.toggle("dark",d),dark);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page horizontal overflow");
      await snapshot(`matrix-${width}-${dark?"dark":"light"}`);
    }
    await pick("第二主播");
    assert.equal(await page.$$eval(roster+' button[aria-pressed="true"]',els=>els.length),1);
    assert.match(await page.$eval(roster+' button[aria-pressed="true"]',el=>el.innerText),/第二主播/);
    checks.push("1440/768/390/320 light/dark populated real React/API matrix; self selection replaces one streamer");

    faults.availability=true;await page.goto(self);await has("数据状态读取失败");await snapshot("availability-error");
    faults.availability=false;await click("重试可用性");await has("当前：已确认");
    faults.read=true;await click("刷新结果");await has("保留上次成功结果");await snapshot("stale-error");
    faults.read=false;await click("刷新结果");await page.waitForFunction(()=>!document.body.innerText.includes("gate intentional read failure"));
    faults.delay=700;await click("刷新结果");await has("正在更新对比");faults.delay=0;
    await page.waitForFunction(()=>!document.body.innerText.includes("正在更新对比"));
    await page.goto(base+"&productId=unclassified&mode=self&streamerIds=90008");await hasResult();
    await page.goto(base+"&productId="+productIds[1]+"&mode=self&streamerIds=90011");await has("两期均无已确认场次");
    await snapshot("no-data");
    checks.push("unclassified, empty, availability error/retry, overview stale/retry/loading");
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,"result.json"),JSON.stringify({passed:true,checks,requests,pageErrors:errors},null,2));
    console.log(JSON.stringify({browserPassed:true,output,checks}));
  } catch(error) {
    if(browser){ const pages=await browser.pages();const last=pages.at(-1);if(last){await last.screenshot({path:path.join(output,"failure.png"),fullPage:true}).catch(()=>{});console.error(await last.evaluate(()=>document.body.innerText).catch(()=>"page unavailable"));} }
    throw error;
  } finally {
    if(browser)await browser.close();if(vite)await vite.close();
    if(server)await new Promise(r=>server.close(r));
  }
}
runDatabaseGate({afterVerify:verify}).catch(e=>{console.error(e.stack);process.exitCode=1;});
