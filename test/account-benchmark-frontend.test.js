const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const puppeteer = require("puppeteer-core");
const {buildSync} = require(require.resolve("esbuild",{paths:[path.join(__dirname,"../frontend/dashboard")]}));
const Module = require("node:module");
const {createApp} = require("../src/app");
const {createAccountBenchmarkRouter} = require("../src/routes/account-benchmark");
const {createAccountBenchmarkService} = require("../src/services/account-benchmark-service");
const fixture = require("./fixtures/account-benchmark/water-pump.json");
const sourceRoot=path.join(__dirname,"../frontend/dashboard/src");
const compiled=buildSync({entryPoints:[path.join(sourceRoot,"account-benchmark/accountBenchmarkModel.js")],
  bundle:true,platform:"node",format:"cjs",write:false});
const modelModule=new Module(__filename,module);
modelModule._compile(compiled.outputFiles[0].text,__filename);
const model=modelModule.exports;

test("benchmark URL validation uses complete natural ranges and stable separate IDs",()=>{
  const filters=model.benchmarkFilters(new URLSearchParams("productId=1&ownAccountId=7&competitorTargetIds=7,7,8"),"2026-09-16");
  assert.deepEqual(filters.range,{startDate:"2026-09-09",endDate:"2026-09-15"});
  assert.deepEqual(filters.competitorTargetIds,["7","8"]);
  assert.match(filters.overviewKey,/ownAccountIds=7/);
  assert.equal(model.rangeError({startDate:"2026-09-01",endDate:"2026-10-01"}),"");
  assert.ok(model.rangeError({startDate:"2026-09-01",endDate:"2026-10-02"}));
  for(const query of ["date=bad","dateRangeType=bad","productId=9007199254740993",
    "dateRangeType=custom&startDate=2026-02-30&endDate=2026-03-01"]) {
    assert.ok(model.benchmarkFilters(new URLSearchParams(query),"2026-09-16").error,query);
  }
});
test("metric formatting preserves missing, zero, partial and approximate evidence without frontend formulas",()=>{
  assert.equal(model.metricView({value:null},"buyers").text,"—");
  assert.equal(model.metricView({value:0,precision:"exact"},"buyers").text,"0");
  assert.equal(model.metricView({value:null,partialValue:12},"buyers").note,"局部样本");
  assert.equal(model.metricView({value:29800,precision:"rounded"},"viewers").text,"约 29,800");
  assert.equal(model.differenceView({value:null,reason:"source_precision"},"viewers"),"精度不足");
  assert.equal(model.differenceView({value:.12},"viewConversionRate"),"较自家 +0.12 个百分点");
  assert.equal(model.chartValue({value:null,partialValue:12},"viewers"),null);
  assert.equal(model.chartValue({value:0},"viewers"),0);
  assert.notEqual(model.accountColor("own:7"),model.accountColor("peer:7"));
});
test("latest request guard rejects older successes and errors, including unmount",()=>{
  const gate=model.createLatestRequest(), first=gate.next(), second=gate.next();
  assert.equal(gate.isCurrent(first),false);
  assert.equal(gate.isCurrent(second),true);
  gate.cancel();
  assert.equal(gate.isCurrent(second),false);
});
test("frontend registration and opt-in extensions preserve existing consumers",()=>{
  const read=file=>fs.readFileSync(path.join(sourceRoot,file),"utf8");
  assert.match(read("components/analysis/AnalysisFilterBar.jsx"),/hideSource=false/);
  assert.match(read("comparison/components/DataTable.jsx"),/typeof isRowPinned === "function"/);
  assert.match(read("comparison/components/DataTable.jsx"),/: sortRows\(filteredRows, columns, sortKey, sortDirection\)/);
  assert.match(read("router.jsx"),/path: "\/account-benchmark"/);
  assert.doesNotMatch(read("components/Sidebar.jsx"),/label: "账号对标"/);
  assert.match(read("views/CompetitorsView.jsx"),/label: "账号对标"/);
  assert.match(read("views/AccountBenchmarkView.jsx"),/<Navigate replace/);
  assert.match(read("account-benchmark/AccountBenchmarkDrawer.jsx"),/CompetitorTaskDrawer/);
  assert.match(read("account-benchmark/AccountBenchmarkDrawer.jsx"),/target="_blank" rel="noopener noreferrer"/);
  assert.match(read("account-benchmark/AccountBenchmarkTrend.jsx"),/connectNulls=\{false\}/);
  assert.doesNotMatch(read("views/AccountBenchmarkView.jsx"),/overflow-auto|100vh|fetch\(/);
});

function fixtureRepository({partial=()=>false}={}) {
  const peers=[
    {id:"7",name:"无线水泵工厂店",profile_name:"无线水泵工厂店",profile_uid:"fixture-peer",target_kind:"creator"},
    {id:"8",name:"回归对照样例",profile_name:"回归对照样例",profile_uid:"fixture-second",target_kind:"enterprise"},
    {id:"9",name:"待确认样例",profile_uid:null,target_kind:"creator"},
  ];
  return {
    async readOptions(scope) {
      return {products:[{id:"1",name:"水泵"},{id:"2",name:"另一经营品"}],
        ownAccounts:scope.productId===1?[{id:"7",name:"水泵小号"},{id:"8",name:"回归自家样例"},{id:"10",name:"无样本账号"}]:[],
        targets:[...peers.map(row=>({...row,analysis_segment:row.id==="7"?"无线水泵":null,
          has_samples:row.profile_uid?scope.startDate==="2026-09-09":null})),
          {id:"10",name:"暂无场次样例",profile_uid:"fixture-empty",has_samples:false}]};
    },
    async readOverview(scope) {
      return {
        product:{id:"1",name:"水泵"},ownAccounts:scope.ownAccountIds.map(id=>({id,name:{7:"水泵小号",8:"回归自家样例",10:"无样本账号"}[id]})),
        periods:[7,8].map(accountId=>({accountId,productId:1,startDate:"2026-06-01",endDate:null})),
        ownSheets:scope.ownAccountIds.filter(id=>id!==10).flatMap(accountId=>fixture.own.map(([id,business_date,start_minute,end_minute,v,b,g,r,s,vr,br])=>({
          id:accountId===7?id:id+100000,business_date,start_minute,end_minute,account_id:accountId,status:"completed",occurrence_state:"recorded",has_actual_input:true,
          final_metrics:{cumulativeViewers:{value:v,raw:vr},dealPeople:{value:partial()&&id===fixture.own[0][0]?null:b,raw:br},
            liveRevenue:{value:g},refundAmount:{value:r},qianchuanSpend:{value:s}},
        }))),
        targets:peers.filter(row=>scope.competitorTargetIds.includes(Number(row.id))),
        competitors:scope.competitorTargetIds.map(targetId=>{
          const profileUid=peers.find(row=>Number(row.id)===targetId).profile_uid;
          return {targetId,profileUid,sessions:!profileUid?[]:fixture.peer.map(([id,start,duration,v,b,raw])=>({
            id,profile_uid:profileUid,live_started_at:new Date(start),duration_seconds:duration,viewers:v,
            transaction_users:targetId===8?b*2:b,raw_row:{rowByHeader:{"观看人数":raw,"成交人数":String(targetId===8?b*2:b)}},
            scraped_at:new Date("2026-09-16T00:01:00Z"),
          }))};
        }),
      };
    },
  };
}

test("real browser: compiled page, scoped requests, pinned sorting, drawer, responsive themes", {timeout:90000}, async t=>{
  const executablePath=process.env.PROFILE_TEST_BROWSER||[
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe","/usr/bin/chromium"].find(fs.existsSync);
  assert.ok(executablePath,"A local Chromium browser is required");
  assert.ok(fs.existsSync(path.join(sourceRoot,"../dist/index.html")),"Build dashboard before browser gate");
  let failure=false, delayed=false, partial=false;
  const received=[],otherReads=[],writes=[];
  const app=express();
  app.use('/api',(req,res,next)=>{
    if(req.method!=="GET") {writes.push(req.method+" "+req.originalUrl);return res.status(405).end();}
    if(!req.originalUrl.startsWith('/api/account-benchmark/')&&req.originalUrl!=="/api/events") otherReads.push(req.originalUrl);
    next();
  });
  app.use("/api/account-benchmark",(req,res,next)=>{
    received.push(req.originalUrl);
    if(req.path==="/overview"&&failure) return res.status(503).json({error:"回归：读取失败"});
    if(req.path==="/overview"&&delayed&&req.query.ownAccountIds==="10") return setTimeout(next,350);
    next();
  });
  app.use("/api/account-benchmark",createAccountBenchmarkRouter({service:createAccountBenchmarkService({
    repository:fixtureRepository({partial:()=>partial}),now:()=>new Date("2026-09-16T00:02:00Z")})}));
  app.get("/api/events",(req,res)=>res.status(204).end());
  app.use("/api",(req,res)=>res.json({data:{sheets:[],messages:[]}}));
  app.use(createApp());
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const browser=await puppeteer.launch({executablePath,headless:true,args:["--no-sandbox","--disable-background-networking"]});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const base="http://127.0.0.1:"+server.address().port;
  const route=base+"/account-benchmark?productId=1&ownAccountId=7&competitorTargetIds=7,8&dateRangeType=custom&startDate=2026-09-09&endDate=2026-09-15";
  const waitData=()=>page.waitForSelector('[data-testid="benchmark-result"]');
  const clickText=(selector,text)=>page.evaluate((selector,text)=>{
    const el=[...document.querySelectorAll(selector)].find(el=>el.textContent.trim()===text);
    if(!el) throw Error("Missing element: "+text);el.click();
  },selector,text);
  const selectOwn=async ids=>{
    await page.click('.benchmark-own-picker summary');
    await clickText('.benchmark-own-picker button',"清空选择");
    for(const id of ids) await page.click('[aria-label="自家账号：'+{7:"水泵小号",8:"回归自家样例",10:"无样本账号"}[id]+'"]');
    await page.click('.benchmark-own-picker summary');
  };
  await page.setViewport({width:1440,height:1000});
  await page.goto(route,{waitUntil:"networkidle0"});
  await waitData();
  assert.equal(new URL(page.url()).pathname,"/competitors");
  assert.equal(new URL(page.url()).searchParams.get("tab"),"benchmark");
  assert.equal(new URL(page.url()).searchParams.get("ownAccountId"),"7");
  assert.deepEqual(otherReads.filter(url=>url.startsWith('/api/competitors')),[],"benchmark deep link must not eagerly mount collection or legacy analysis");
  assert.equal(await page.$$eval('main',els=>els.length),1,"one shared layout only");
  assert.equal(await page.$$eval('a[href="/account-benchmark"]',els=>els.length),0,"duplicate sidebar entry removed");
  assert.equal(await page.$eval("h1",el=>el.textContent),"账号对标");
  assert.equal(await page.$(".analysis-source-options"),null,"fixed sources have no Live/Qianchuan switch");
  await page.click('.benchmark-peer-filter:not(.benchmark-own-picker) summary');
  const menu=await page.$eval('.benchmark-peer-filter:not(.benchmark-own-picker) .benchmark-peer-menu',el=>el.textContent);
  assert.match(menu,/无线水泵/);assert.match(menu,/本期无样本/);assert.match(menu,/品类未设置/);assert.match(menu,/资料未确认/);
  assert.equal(await page.$$eval('.benchmark-peer-menu label',els=>els.find(el=>el.textContent.includes("暂无场次样例")).querySelector('input').disabled),false);
  await page.click('.benchmark-peer-filter:not(.benchmark-own-picker) summary');
  assert.match(await page.$eval('[data-row-key="own:7"]',el=>el.textContent),/302/);
  await clickText('th',"成交人数");
  let order=await page.$$eval('section[aria-labelledby="benchmark-table-heading"] tr[data-row-key]',els=>els.map(el=>el.dataset.rowKey));
  assert.deepEqual(order,["own:7","peer:8","peer:7"]);
  await clickText('th',"成交人数");
  order=await page.$$eval('section[aria-labelledby="benchmark-table-heading"] tr[data-row-key]',els=>els.map(el=>el.dataset.rowKey));
  assert.deepEqual(order,["own:7","peer:7","peer:8"]);

  const requestsBefore=received.length;
  await page.click('[data-row-key="own:7"] .benchmark-account-link');
  await page.waitForSelector("#account-benchmark-drawer");
  assert.equal(received.length,requestsBefore,"drawer uses same overview evidence, no refetch");
  const link=await page.$eval("#account-benchmark-drawer a",el=>({href:el.getAttribute("href"),target:el.target}));
  assert.match(link.href,/\/live-data\?/);assert.equal(link.target,"_blank");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#account-benchmark-drawer",{hidden:true});
  await page.waitForFunction(()=>document.activeElement?.matches('.benchmark-account-link')&&document.activeElement.textContent==="水泵小号",{timeout:3000});
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),"水泵小号");
  await clickText('section[aria-labelledby="benchmark-table-heading"] button',"列设置");
  assert.equal(await page.$eval('[aria-label="显示账号"]',el=>el.disabled),true);
  await page.click('[aria-label="显示观看人数"]');
  await page.click('[aria-label="向前移动成交人数"]');
  await page.click('[aria-label="关闭列设置"]');
  const headerLabels=()=>page.$$eval('section[aria-labelledby="benchmark-table-heading"] thead th',els=>els.map(el=>el.textContent.trim()));
  const customized=await headerLabels();
  assert.ok(!customized.includes("观看人数"));
  await page.reload({waitUntil:"networkidle0"});await waitData();
  assert.deepEqual(await headerLabels(),customized,"column visibility and order survive reload");
  await clickText('section[aria-labelledby="benchmark-table-heading"] button',"列设置");
  await clickText('[role="dialog"] button',"默认");
  await page.click('[aria-label="关闭列设置"]');
  partial=true;
  await clickText(".benchmark-page-header button","刷新");
  await page.waitForFunction(()=>document.querySelector('[data-row-key="own:7"]')?.textContent.includes("局部样本"));
  assert.match(await page.$eval('[data-row-key="peer:7"]',el=>el.textContent),/覆盖不足|不可比/);
  partial=false;
  await clickText(".benchmark-page-header button","刷新");
  await page.waitForFunction(()=>!document.querySelector('[data-row-key="own:7"]')?.textContent.includes("局部样本"));
  failure=true;
  await clickText(".benchmark-page-header button","刷新");
  await page.waitForFunction(()=>document.querySelector('[role="alert"]')?.textContent.includes("已过期"));
  assert.ok(await page.$('[data-row-key="own:7"]'));
  failure=false; delayed=true;
  await selectOwn([10]);
  assert.equal(await page.$('[data-row-key="own:7"]'),null,"different scope does not show stale baseline");
  await selectOwn([7]);
  await waitData();
  await new Promise(resolve=>setTimeout(resolve,450));
  assert.ok(await page.$('[data-row-key="own:7"]'),"delayed old response cannot replace current scope");
  delayed=false;

  await selectOwn([10]);
  await waitData();
  assert.match(await page.$eval('[data-row-key="own:10"]',el=>el.textContent),/0 张数据单/);
  assert.ok(await page.$('[data-row-key="peer:7"]'));
  await selectOwn([7]);await waitData();
  await page.click('[data-row-key="own:7"] .benchmark-account-link');
  await page.waitForSelector("#account-benchmark-drawer");
  await page.evaluate(()=>{
    const url=new URL(location.href);url.searchParams.delete("ownAccountId");url.searchParams.delete("baselineAccountId");url.searchParams.set("ownAccountIds","10");
    history.pushState(null,"",url);dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForSelector("#account-benchmark-drawer",{hidden:true});await waitData();
  assert.ok(await page.$('[data-row-key="own:10"]'),"scope navigation closes previous evidence");
  failure=true;
  await page.goto(route,{waitUntil:"networkidle0"});
  await page.waitForSelector('[role="alert"]');
  assert.equal(await page.$('[data-testid="benchmark-result"]'),null,"first load failure is not empty success");
  failure=false;

  const output=path.join(__dirname,"../.runtime/account-benchmark-frontend");
  fs.mkdirSync(output,{recursive:true});
  await page.goto(route.replace("7,8","7"),{waitUntil:"networkidle0"});
  await waitData();
  for(const width of [1440,390]) for(const theme of ["light","dark"]) {
    await page.setViewport({width,height:1000});
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle("dark",theme==="dark");},theme);
    await new Promise(resolve=>setTimeout(resolve,100));
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
    assert.equal(overflow,false,"document overflow "+width+" "+theme);
    const scrollable=await page.$('section[aria-labelledby="benchmark-table-heading"] [aria-label="数据对比表横向滚动区域"]');
    const fixedLeft=await page.$eval('[data-row-key="own:7"] td',el=>el.getBoundingClientRect().left);
    await scrollable.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    assert.ok(Math.abs(await page.$eval('[data-row-key="own:7"] td',el=>el.getBoundingClientRect().left)-fixedLeft)<1);
    await scrollable.evaluate(el=>{el.scrollLeft=0;});
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    assert.equal(await page.$eval('.benchmark-business',el=>el.getBoundingClientRect().bottom<=innerHeight+1),true,"page reaches its last section");
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:path.join(output,width+"-"+theme+".png"),fullPage:true});
    await page.click('.benchmark-peer-filter:not(.benchmark-own-picker) summary');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,"open peer menu fits viewport");
    await page.screenshot({path:path.join(output,width+"-"+theme+"-options.png"),fullPage:false});
    await page.click('.benchmark-peer-filter:not(.benchmark-own-picker) summary');
    await page.click('[data-row-key="own:7"] .benchmark-account-link');
    await page.waitForSelector("#account-benchmark-drawer");
    await page.waitForFunction(width=>{
      const box=document.querySelector("#account-benchmark-drawer").getBoundingClientRect();
      return box.left>=-1&&box.right<=width+1;
    },{},width);
    await page.focus('#account-benchmark-drawer button');
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest('#account-benchmark-drawer'))),true,"drawer traps keyboard focus");
    await page.screenshot({path:path.join(output,width+"-"+theme+"-drawer.png"),fullPage:false});
    await page.keyboard.press("Escape");
    await page.waitForSelector("#account-benchmark-drawer",{hidden:true});
  }
  await page.setViewport({width:390,height:844});
  await clickText(".analysis-date-presets button","自定义");
  for(const label of ["自然日","自然周","自然月","起止日期"]) {
    assert.ok(await page.evaluate(label=>[...document.querySelectorAll("button")].some(el=>el.textContent===label),label),label);
  }
  await page.keyboard.press("Escape");
  // Multi-account fixture values are synthetic; both modes still execute the real service/domain.
  for(const width of [1440,390]) for(const theme of ["light","dark"]) {
    await page.setViewport({width,height:1000});
    await selectOwn([7,8]);await waitData();
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle("dark",theme==="dark");},theme);
    assert.deepEqual(await page.$$eval('section[aria-labelledby="benchmark-table-heading"] tr[data-row-key]',els=>els.map(el=>el.dataset.rowKey)),["own:7","own:8","peer:7"]);
    await page.select('[aria-label="差值基准"]',"8");await waitData();
    assert.match(await page.$eval('[data-row-key="own:8"]',el=>el.textContent),/自家基准/);
    await page.locator('[data-row-key="own:8"] .benchmark-account-link').click();
    await page.waitForSelector('#account-benchmark-drawer');
    await page.waitForFunction(()=>{
      const drawer=document.querySelector('#account-benchmark-drawer');
      return drawer?.contains(document.activeElement)&&Math.abs(drawer.getBoundingClientRect().right-innerWidth)<1;
    },{timeout:3000});
    await page.keyboard.press('Escape');await page.waitForSelector('#account-benchmark-drawer',{hidden:true});
    await page.waitForFunction(()=>document.activeElement?.matches('.benchmark-account-link'),{timeout:3000});
    await clickText('.benchmark-view-controls button',"合并看");await waitData();
    assert.equal(await page.$('[data-row-key="own:7"]'),null);
    assert.match(await page.$eval('[data-row-key="own:summary"]',el=>el.textContent),/48 张数据单/);
    assert.match(await page.$eval('[data-row-key="own:summary"]',el=>el.textContent),/604/);
    assert.equal(await page.$$eval('.benchmark-legend button',els=>els.length),2);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:path.join(output,width+"-"+theme+"-combined.png"),fullPage:true});
    await page.locator('[data-row-key="own:summary"] .benchmark-account-link').click();await page.waitForSelector('#account-benchmark-drawer');
    await page.waitForFunction(()=>{
      const drawer=document.querySelector('#account-benchmark-drawer');
      return drawer?.contains(document.activeElement)&&Math.abs(drawer.getBoundingClientRect().right-innerWidth)<1;
    },{timeout:3000});
    assert.match(await page.$eval('#account-benchmark-drawer',el=>el.textContent),/自家账号/);
    assert.match(await page.$eval('#account-benchmark-drawer',el=>el.textContent),/回归自家样例/);
    await page.keyboard.press('Escape');await page.waitForSelector('#account-benchmark-drawer',{hidden:true});
    await page.waitForFunction(()=>document.activeElement?.matches('.benchmark-account-link'),{timeout:3000});
    await clickText('.benchmark-view-controls button',"分开看");await waitData();
    assert.equal(await page.$eval('[aria-label="差值基准"]',el=>el.value),"8");
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:path.join(output,width+"-"+theme+"-separate.png"),fullPage:true});
    await selectOwn([7]);await waitData();
    assert.match(await page.$eval('[data-row-key="own:7"]',el=>el.textContent),/自家基准/);
  }
  await page.click('.benchmark-own-picker summary');
  await clickText('.benchmark-own-picker button',"全选当前经营品");
  await page.click('.benchmark-own-picker summary');await waitData();
  await clickText('.benchmark-view-controls button',"合并看");await waitData();
  assert.match(await page.$eval('[data-row-key="own:summary"]',el=>el.textContent),/局部样本/);
  await page.select('.analysis-product select',"2");
  await page.waitForFunction(()=>!document.querySelector('[data-testid="benchmark-result"]'));
  assert.equal(new URL(page.url()).searchParams.has('ownAccountIds'),false);
  // A real compiled page exercises the integrated tab shell, history and legacy redirect.
  for(const width of [1440,390]) {
    await page.setViewport({width,height:1000});
    await page.goto(route,{waitUntil:"networkidle0"});await waitData();
    const canonical=page.url();
    const scopeBefore=new URL(canonical).searchParams;scopeBefore.delete('tab');
    assert.equal(await page.$eval('#competitor-benchmark-tab',el=>el.getAttribute('aria-selected')),"true");
    await page.locator('#competitor-analysis-tab').click();
    await page.waitForSelector('#competitor-analysis-panel:not([hidden])');
    assert.equal(await page.$('[data-testid="benchmark-result"]'),null);
    await page.locator('#competitor-collection-tab').click();
    await page.waitForSelector('#competitor-collection-panel:not([hidden])');
    await page.locator('#competitor-benchmark-tab').click();await waitData();
    const scopeAfter=new URL(page.url()).searchParams;scopeAfter.delete('tab');
    assert.equal(scopeAfter.toString(),scopeBefore.toString(),"tab changes retain benchmark filters");
    await page.goBack();await page.waitForSelector('#competitor-collection-panel:not([hidden])');
    await page.goForward();await waitData();
    await page.reload({waitUntil:"networkidle0"});await waitData();
    assert.equal(page.url(),canonical);
    await page.focus('#competitor-benchmark-tab');await page.keyboard.press('ArrowRight');
    await page.waitForSelector('#competitor-collection-panel:not([hidden])');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'competitor-collection-tab');
    await page.keyboard.press('ArrowLeft');await waitData();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'competitor-benchmark-tab');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:path.join(output,width+'-integrated-tabs.png'),fullPage:true});
  }
  await page.goto(base+'/competitors',{waitUntil:"networkidle0"});
  assert.equal(await page.$eval('#competitor-analysis-tab',el=>el.getAttribute('aria-selected')),'true');
  assert.deepEqual(writes,[],"navigation must never start collection or save data");
  assert.deepEqual(errors,[]);
  t.diagnostic("screenshots: "+output);
});
