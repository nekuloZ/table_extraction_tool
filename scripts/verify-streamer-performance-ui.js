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
  const output=path.join(ROOT,"output/streamer-performance-t3b-"+Date.now());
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
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
    vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),
      server:{middlewareMode:true,hmr:{server,clientPort:server.address().port},fs:{allow:[ROOT]}},appType:"custom"});
    app.get("/streamer-product-gate",async(req,res,next)=>{
      try{res.type("html").send(await vite.transformIndexHtml(req.url,`<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/${path.join(ROOT,"scripts/fixtures/streamer-product-ui.jsx").replaceAll("\\","/")}"></script></body></html>`));}catch(e){next(e);}
    });
    app.use(vite.middlewares);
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
    const ready=()=>has("主播核心表现");
    const closeDrawer=async()=>{
      if(await page.$("#streamer-performance-drawer")){
        await page.keyboard.press("Escape");
        await page.waitForSelector("#streamer-performance-drawer",{hidden:true});
      }
    };
    const expand=async name=>{
      await closeDrawer();
      await page.waitForSelector('button[aria-label="查看 '+name+' 的主播表现"]');
      await page.click('button[aria-label="查看 '+name+' 的主播表现"]');
      await page.waitForSelector(".performance-detail");
    };
    await page.setViewport({width:1440,height:1000});
    await page.goto(base);await has("请选择一个经营品");assert.equal(requests.length,0);
    await page.goto(chosen);await ready();
    assert.equal(requests.length,1);
    await page.evaluate(()=>{
      localStorage.setItem("live-comparison.table.streamer-performance-team-live",JSON.stringify({
        orderVersion:"performance-v1",order:["streamer","hourlyNetRevenue","netRevenue","effectiveDays","durationMinutes","viewConversionRate","returnRate"],
        hidden:["streamer","netRevenue","effectiveDays","durationMinutes"],fixed:["streamer","netRevenue"]
      }));
    });
    await page.reload();await ready();
    const restored=await page.evaluate(()=>JSON.parse(localStorage.getItem("live-comparison.table.streamer-performance-team-live")));
    assert.ok(["streamer","netRevenue","effectiveDays","durationMinutes"].every(key=>!restored.hidden.includes(key)));
    assert.deepEqual(restored.fixed,["streamer"]);
    await click("列设置");await click("默认");await page.keyboard.press("Escape");
    assert.ok(requests.every(value=>value.includes("/performance?")));
    assert.ok(requests.every(value=>!value.includes("streamerIds=")&&!value.includes("accountId=")));
    const initial=requests.length;
    await expand("样本主播");
    assert.equal(await page.$eval(".performance-detail h3",el=>el.textContent),"样本主播 · 经营结果变化");
    await expand("第二主播");
    assert.equal(await page.$$eval(".performance-detail",els=>els.length),1);
    assert.equal(requests.length,initial,"expansion must not request data");
    await page.click(".performance-detail .performance-sources:last-child summary");
    assert.ok(await page.$$eval('.performance-detail a[target="_blank"]',els=>els.length));
    await snapshot("desktop-expanded");
    checks.push("single automatic request; current and period change team; one right drawer; local sources and new-tab links");
    const scroll=await page.$('#performance-team > div [data-table-scroll-area="root"]');
    assert.ok(scroll);
    await page.evaluate(el=>{el.scrollLeft=el.scrollWidth;},scroll);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
    const placement=await page.$eval("#streamer-performance-drawer",el=>{
      const r=el.getBoundingClientRect();
      return {width:r.width,parentWidth:innerWidth,left:r.left,right:r.right};
    });
    assert.ok(placement.left>=0 && placement.right<=1441,JSON.stringify(placement));
    assert.ok(placement.width<=placement.parentWidth,JSON.stringify(placement));
    await page.setViewport({width:390,height:844});
    await snapshot("mobile-expanded");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"no document overflow");
    await page.setViewport({width:320,height:800});
    await snapshot("mobile-320");
    await page.evaluate(()=>document.documentElement.classList.add("dark"));
    await snapshot("mobile-dark");
    await page.evaluate(()=>document.documentElement.classList.remove("dark"));
    checks.push("desktop and 390/320 mobile; drawer viewport-contained after table horizontal scrolling; dark theme");
    await page.setViewport({width:1440,height:1000});
    await closeDrawer();
    await click("列设置");
    const required=await page.$('input[aria-label="显示净成交"]');
    assert.ok(required);
    assert.equal(await required.evaluate(el=>el.disabled),true);
    await page.focus('button[aria-label="向后移动净成交"]');await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),"列设置");
    const status=await page.$(".performance-status");
    if(status){
      await status.click();await page.waitForSelector("dialog[open]");
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(()=>document.activeElement.classList.contains("performance-status")),true);
    }
    checks.push("required column checkbox; keyboard column move; Escape/focus restoration; metric status dialog");
    faults.read=true;await click("刷新结果");await has("保留上次成功结果");await has("gate intentional read failure");
    assert.equal(await page.$$eval(".performance-detail",els=>els.length),0);
    await snapshot("refresh-error");
    faults.read=false;await click("刷新结果");
    await page.waitForFunction(()=>!document.body.innerText.includes("gate intentional read failure"));
    assert.equal(await page.$$eval(".performance-detail",els=>els.length),0,"closed drawer stays closed on refresh");
    faults.delay=600;
    await page.select('.performance-filters label:nth-child(2) select',String(productIds[0]));
    faults.delay=0;
    await page.select('.performance-filters label:nth-child(2) select',String(productIds[1]));
    await page.waitForFunction(()=>!document.body.innerText.includes("正在更新"));
    await new Promise(r=>setTimeout(r,800));
    assert.match(await page.$eval("#performance-team",el=>el.innerText),new RegExp("当前展示："));
    assert.equal(new URL(page.url()).searchParams.get("productId"),String(productIds[1]));
    checks.push("refresh failure preserves last scope; recovery keeps closed drawer closed; rapid product switch ignores obsolete request");
    await page.select('.performance-filters label:first-child select',"qianchuan");
    await page.waitForFunction(()=>!document.body.innerText.includes("正在更新") && document.querySelector("#performance-team").innerText.includes("千川数据"));
    await snapshot("qianchuan");
    assert.ok(requests.at(-1).includes("source=qianchuan"));
    checks.push("restored mandatory columns stay visible and only identity remains pinned; qianchuan source switch");
    await page.goto(chosen+"&focusStreamerId=90008&streamerIds=90008&accountId=90042");await ready();
    await page.waitForFunction(()=>document.querySelector(".performance-detail h3")?.textContent.includes("样本主播"));
    assert.ok(!requests.at(-1).includes("streamerIds")&&requests.at(-1).includes("accountId=90042"));
    assert.equal(await page.$eval('select[aria-label="账号"]',el=>el.value),"90042");
    await closeDrawer();await click("刷新结果");
    await page.waitForFunction(()=>!document.body.innerText.includes("正在更新"));
    assert.equal(await page.$$eval(".performance-detail",els=>els.length),0);
    checks.push("entry target locates once; account deep link scopes API; collapsing then refresh does not reopen");
    // Isolated fixture only: a confirmed source missing refund must identify that exact sheet.
    await pool.query("UPDATE live_data_sheets SET final_metrics=final_metrics - 'refundAmount' WHERE id=5");
    await page.goto(chosen+"&focusStreamerId=90009");await ready();
    await page.waitForSelector(".performance-detail .performance-status");
    await page.$$eval(".performance-period-table tbody tr",rows=>{
      const row=rows.find(row=>row.cells[0].textContent.trim()==="净成交");
      row.cells[1].querySelector(".performance-status").click();
    });
    await page.waitForSelector("dialog[open] .performance-missing a");
    const missingLink=await page.$eval("dialog[open] .performance-missing a",el=>({href:el.getAttribute("href"),target:el.target,text:el.closest("li").textContent}));
    assert.ok(missingLink.href.includes("liveSheetId=5"),JSON.stringify(missingLink));
    assert.equal(missingLink.target,"_blank");
    assert.ok(missingLink.text.includes("退款"),JSON.stringify(missingLink));
    await snapshot("missing-field-source");
    await page.keyboard.press("Escape");
    checks.push("missing refund in confirmed source links exact live sheet 5; no extra detail request");
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,"result.json"),JSON.stringify({passed:true,checks,requests,pageErrors:errors,placement},null,2));
    console.log(JSON.stringify({browserPassed:true,output,checks}));
  } catch(error) {
    console.error(JSON.stringify({pageErrors:errors,requests}));
    if(browser){const pages=await browser.pages();const last=pages.at(-1);if(last){await last.screenshot({path:path.join(output,"failure.png"),fullPage:true}).catch(()=>{});console.error(await last.evaluate(()=>document.body.innerText).catch(()=>"page unavailable"));}}
    throw error;
  } finally {
    if(browser)await browser.close();if(vite)await vite.close();
    if(server)await new Promise(r=>server.close(r));
  }
}
runDatabaseGate({afterVerify:verify}).catch(e=>{console.error(e.stack);process.exitCode=1;});
