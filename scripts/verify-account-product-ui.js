const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const express = require("express");
const { Pool } = require("pg");
const puppeteer = require("puppeteer-core");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedHistoricalSnapshotsFixture } = require("./verify-wave-0-postgres-gate");
const { migrate } = require("../src/db/migrate");
const { createSchedulesRouter } = require("../src/routes/schedules");
const { createScheduleService } = require("../src/services/schedule-service");
const { createScheduleRepository } = require("../src/db/repositories/schedule-repository");
const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
const { createAccountProductPeriodService } = require("../src/services/account-product-period-service");
const { withTransaction } = require("../src/db/repositories/transaction");
const { toShanghaiDate } = require("../src/db/time");
const ROOT = path.resolve(__dirname, "..");
const today = toShanghaiDate(new Date());
const day = n => { const d = new Date(today + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0,10); };

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL) });
  let vite, server, browser;
  const output = path.join(ROOT, "output/playwright", "account-product-t5-" + Date.now());
  fs.mkdirSync(output, { recursive: true });
  const faults = { lost: false, read: false, loading: false };
  const requests = [];
  const pageErrors = [];
  try {
    assert.equal((await pool.query("SELECT to_regclass('live_accounts') AS t")).rows[0].t, null, "fresh gate database required");
    await seedHistoricalSnapshotsFixture(pool); await migrate(pool);
    await pool.query(`INSERT INTO live_accounts (id,display_name,normalized_name,status) VALUES
      (90011,'验收账号甲','验收账号甲','confirmed'), (90012,'验收账号乙','验收账号乙','confirmed'),
      (90013,'长名称验收账号长名称验收账号长名称验收账号','长名称验收账号长名称验收账号长名称验收账号','confirmed')`);
    const repo = createAccountProductPeriodRepository(pool);
    const a = await repo.createProduct("吹风机"); const b = await repo.createProduct("水泵");
    await withTransaction(pool, async client => {
      await repo.replacePeriods(90011, [{ productId:a.id,startDate:day(-7),endDate:day(6) },{productId:b.id,startDate:day(7),endDate:null}], {client});
      await repo.replacePeriods(90013, [{productId:a.id,startDate:day(-20),endDate:day(-10)},{productId:b.id,startDate:day(8),endDate:null}], {client});
    });
    const productService = createAccountProductPeriodService({ pool, repository: repo });
    const app = express(); app.use(express.json());
    app.use("/api/schedules", async (req,res,next) => {
      if (faults.loading && req.method === "GET") await new Promise(resolve => setTimeout(resolve, 1800));
      if (faults.read && req.method === "GET" && req.path.endsWith("/product-periods")) return res.status(503).json({error:"gate read unavailable"});
      next();
    });
    app.use("/api/schedules", createSchedulesRouter({
      service: createScheduleService({repository:createScheduleRepository(pool)}),
      accountProductPeriodService: {...productService, async apply(id, body) {
        requests.push(structuredClone(body));
        const result=await productService.apply(id,body);
        if(faults.lost) { faults.lost=false; throw Object.assign(new Error("gate response unavailable"),{status:503,expose:true}); }
        return result;
      }},
    }));
    app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.expose?err.message:"Internal server error",code:err.code,details:err.expose?err.details:undefined}));
    process.env.VITE_DEMO_MODE = ""; process.env.VITE_API_BASE = "";
    process.chdir(path.join(ROOT, "frontend/dashboard"));
    const { createServer } = await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
    vite = await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),
      server:{middlewareMode:true,fs:{allow:[ROOT]}},appType:"custom"});
    app.get("/account-product-gate",async(req,res,next)=>{
      try { res.type("html").send(await vite.transformIndexHtml(req.url,`<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><div id="root"></div><script type="module" src="/@fs/${path.join(ROOT,"scripts/fixtures/account-product-ui.jsx").replaceAll("\\","/")}"></script></body></html>`)); } catch(e){next(e);}
    });
    app.use(vite.middlewares);
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    const url="http://127.0.0.1:"+server.address().port+"/account-product-gate";
    const executablePath=[process.env.CHROME_PATH,"C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p=>p&&fs.existsSync(p));
    assert.ok(executablePath,"local Chromium required");
    browser=await puppeteer.launch({executablePath,headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage();
    page.on("pageerror",error=>pageErrors.push(error.message));
    await page.setViewport({width:1440,height:1000});
    await page.goto(url);
    const click=async text=>{
      await page.waitForFunction(t=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()===t&&!b.disabled),{},text);
      await page.evaluate(t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t&&!b.disabled).click(),text);
    };
    const has=async text=>{
      try { await page.waitForFunction(t=>document.body.innerText.includes(t),{},text); }
      catch(error) { console.error("Expected:",text,"DOM:",await page.$eval("body",el=>el.innerText)); await page.screenshot({path:path.join(output,"failure.png"),fullPage:true}); throw error; }
    };
    const fill=async(selector,value)=>{const element=await page.$(selector);assert.ok(element,selector);await element.evaluate((el,v)=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;setter.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));},value);};
    const screenshot=async name=>{
      await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));
      });
      await page.screenshot({path:path.join(output,name+".png"),fullPage:true});
    };
    await click("账号管理"); await page.waitForSelector("#account-product-toggle-90011:not([disabled])");
    await screenshot("desktop-list");
    await page.select(".ap-toolbar select",String(a.id));
    await page.click("#account-product-toggle-90011");
    await page.click(".ap-history-actions summary"); await click("修正历史归属");
    await page.select(".ap-edit-form select",String(b.id));
    await fill('.ap-edit-form input[type="date"]',today);
    const end=await page.$$('.ap-edit-form input[type="date"]');
    await end[1].evaluate((el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));},day(2));
    await page.keyboard.press("Escape"); await has("有未保存的修改"); await screenshot("desktop-draft-protection");
    await click("继续编辑"); await click("预览修改"); await has("修改后"); await screenshot("desktop-preview");
    // 在用户确认前模拟另一人保存真实配置，旧版本必须明确冲突。
    await productService.apply(90011,{operationId:randomUUID(),expectedRevision:0,operation:{type:"clear",startDate:day(-30),endDate:day(-25)}});
    await click("确认保存"); await has("配置已被更新"); await screenshot("desktop-conflict");
    await click("预览修改"); await has("修改后");
    faults.lost=true; await click("确认保存"); await has("保存结果待确认"); await screenshot("desktop-result-unknown");
    await click("确认原操作结果"); await has("该账号已不符合当前筛选");
    assert.equal(requests.at(-1).operationId,requests.at(-2).operationId);
    assert.equal((await productService.getPeriods(90011)).revision,2);
    assert.ok(!(await page.$("#account-product-toggle-90011")));
    await screenshot("desktop-filter-removed");
    await click("查看该账号"); await page.waitForSelector("#account-product-toggle-90011");
    assert.equal(await page.$eval(".ap-toolbar select",el=>el.value),"all");
    await click("收起");
    // 键盘关闭后必须返回触发按钮。
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>document.activeElement?.id==="open-accounts");
    // 明暗、桌面/移动：真实读取与原位配置，不用原型固定数据。
    for(const theme of ["light","dark"]) for(const [size,viewport] of Object.entries({desktop:{width:1440,height:1000},mobile:{width:390,height:844},reflow:{width:320,height:844}})){
      await page.goto(url); await page.setViewport(viewport);
      await page.evaluate(t=>document.documentElement.classList.toggle("dark",t==="dark"),theme);
      await click("账号管理"); await page.waitForSelector("#account-product-toggle-90013:not([disabled])");
      await screenshot(theme+"-"+size+"-list");
      await page.locator("#account-product-toggle-90013").click(); await has("未分类"); await screenshot(theme+"-"+size+"-periods");
      assert.ok(await page.$eval("#schedule-accounts-drawer",el=>el.scrollWidth<=el.clientWidth+1),"drawer overflow "+size);
      const clipped=await page.$$eval(".account-products input,.account-products select,.ap-button",nodes=>nodes.filter(n=>n.getBoundingClientRect().width&& (n.getBoundingClientRect().right>innerWidth+1||n.getBoundingClientRect().left< -1)).length);
      assert.equal(clipped,0,"controls overflow "+size);
      await click("收起");
      // 首次设置和已有当前品的日常入口均不要求结束日期；历史维护默认折叠。
      for (const [accountId, action] of [[90012,"设置当前经营品"],[90011,"换品"]]) {
        await page.locator("#account-product-toggle-"+accountId).click();
        assert.equal(await page.$eval(".ap-history-actions",el=>el.open),false);
        await page.$eval(".ap-daily-action",el=>el.scrollIntoView({block:"center"}));
        await screenshot(theme+"-"+size+"-"+accountId+"-entry");
        await click(action);
        assert.equal((await page.$$('.ap-edit-form input[type="date"]')).length,1);
        await has("无需填写结束日期");
        await page.select(".ap-edit-form select",String(b.id));
        await page.$eval(".ap-edit-form",el=>el.scrollIntoView({block:"center"}));
        await screenshot(theme+"-"+size+"-"+accountId+"-open-end");
        assert.ok(await page.$eval("#schedule-accounts-drawer",el=>el.scrollWidth<=el.clientWidth+1));
        const before = await productService.getPeriods(accountId);
        await click("预览修改");
        if(accountId===90012) await has("修改后"); else await has("所选开始日期及之后已有配置");
        assert.deepEqual(await productService.getPeriods(accountId),before,"preview must not save");
        await click("收起"); await click("放弃修改并离开");
      }
      await click("管理经营品"); await screenshot(theme+"-"+size+"-dictionary");
      await click("管理经营品");
      await page.keyboard.press("Escape"); await page.waitForFunction(()=>document.activeElement?.id==="open-accounts");
    }
    await page.goto(url); await page.setViewport({width:390,height:844});
    faults.loading=true; await click("账号管理"); await has("正在读取"); await screenshot("mobile-loading");
    await page.waitForSelector("#account-product-toggle-90012:not([disabled])",{timeout:15000});faults.loading=false;
    await page.click("#account-product-toggle-90012");await has("未配置经营品");await screenshot("mobile-empty-periods");
    await click("收起"); faults.read=true; await click("刷新"); await has("经营品读取失败"); await screenshot("mobile-read-error");
    faults.read=false; await click("刷新"); await page.waitForSelector("#account-product-toggle-90011:not([disabled])");
    // 用真实 UI 完成其余三类操作，不只验证后端纯函数。
    await page.locator("#account-product-toggle-90012").click();
    const commit=async()=>{
      await click("预览修改"); await has("修改后"); await click("确认保存");
      await page.waitForSelector(".ap-edit-form",{hidden:true});
    };
    await click("设置当前经营品"); await page.select(".ap-edit-form select",String(b.id)); await commit();
    assert.equal((await productService.getPeriods(90012)).periods[0].productId,Number(b.id));
    assert.equal((await productService.getPeriods(90012)).periods[0].endDate,null);
    await click("换品"); await page.select(".ap-edit-form select",String(a.id));
    await fill('.ap-edit-form input[type="date"]',day(5)); await commit();
    assert.deepEqual((await productService.getPeriods(90012)).periods,[{productId:Number(b.id),startDate:today,endDate:day(4)},{productId:Number(a.id),startDate:day(5),endDate:null}]);
    await click("取消换品"); await commit();
    assert.deepEqual((await productService.getPeriods(90012)).periods,[{productId:Number(b.id),startDate:today,endDate:null}]);
    await page.click(".ap-history-actions summary"); await click("清除这段归属"); await commit();
    assert.equal((await productService.getPeriods(90012)).periods[0].startDate,day(1));
    await screenshot("mobile-cleared-current");
    await click("收起"); await click("管理经营品");
    await fill('.ap-editor[aria-label="管理经营品"] input',"护肤品");
    await click("保存经营品"); await has("经营品已保存");
    assert.equal((await repo.listProducts()).filter(p=>p.name==="护肤品").length,1);
    // 同名保存拒绝并保留输入；放弃后同一组件不得残留草稿。
    await fill('.ap-editor[aria-label="管理经营品"] input',"水泵");
    await click("保存经营品"); await has("经营品名称已存在"); await screenshot("mobile-duplicate-product");
    await click("管理经营品"); await has("有未保存的修改"); await click("继续编辑");
    assert.equal(await page.$eval('.ap-editor[aria-label="管理经营品"] input',el=>el.value),"水泵");
    await click("管理经营品"); await click("放弃修改并离开");
    await click("管理经营品"); await page.waitForSelector('.ap-editor[aria-label="管理经营品"] input');
    assert.equal(await page.$eval('.ap-editor[aria-label="管理经营品"] input',el=>el.value),"");
    await page.$eval(".ap-products button",el=>el.click());
    await fill('.ap-editor[aria-label="管理经营品"] input',"吹风机改名");
    await click("保存经营品"); await has("经营品已保存");
    assert.equal((await repo.getProduct(a.id)).name,"吹风机改名");
    // 焦点在抽屉内循环，不逃向背景页面。
    await page.focus('[aria-label="关闭账号管理"]');
    for(let i=0;i<28;i++) {
      await page.keyboard.press("Tab");
      assert.ok(await page.evaluate(()=>Boolean(document.activeElement?.closest("#schedule-accounts-drawer"))));
    }
    assert.deepEqual(pageErrors,[]);
    fs.writeFileSync(path.join(output,"report.json"),JSON.stringify({status:"passed",url,checks:["real API save/read","stale preview conflict","lost response original UUID recovery","filter removal feedback","draft protection","focus return","light/dark desktop/mobile/320 reflow","loading/empty/read failure"],pageErrors},null,2));
    console.log("T5 browser/PostgreSQL gate passed: "+output);
  } finally {
    if(browser)await browser.close();
    if(server)await new Promise(resolve=>server.close(resolve));
    if(vite)await vite.close();
    await pool.end();
  }
}
main().catch(error=>{console.error(error.stack||error.message);process.exitCode=1;});
