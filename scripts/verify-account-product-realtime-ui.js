const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {pathToFileURL}=require("node:url");
const express=require("express"),puppeteer=require("puppeteer-core");
const nodeHttp=require("node:http");
const {main}=require("./verify-account-product-scope-postgres");
const {createSchedulesRouter}=require("../src/routes/schedules");
const {createScheduleService}=require("../src/services/schedule-service");
const {createScheduleRepository}=require("../src/db/repositories/schedule-repository");
const {createAccountProductPeriodService}=require("../src/services/account-product-period-service");
const {createAccountProductPeriodRepository}=require("../src/db/repositories/account-product-period-repository");
const {createLiveComparisonRouter}=require("../src/routes/live-comparison");
const {createStreamerComparisonRouter}=require("../src/routes/streamer-comparison");
const {createStreamerComparisonService}=require("../src/services/streamer-comparison-service");
const {createCollaborationEventHub}=require("../src/realtime/collaboration-events");
const {createCollaborationNotifier}=require("../src/collaboration/notifier");
const ROOT=path.resolve(__dirname,"..");
async function verify({pool,service,productIds}, {fullApp=false, exerciseAccountEditor=null}={}) {
 const output=path.join(ROOT,"output/account-product-"+(fullApp?"t10-":"t9-")+Date.now());
 fs.mkdirSync(output,{recursive:true});
 const hub=createCollaborationEventHub(),events=[],requests=[],checks=[],errors=[],connectionCounts=[];
 let browser,server,vite,suppress=false,failReads=false,holdNext=false;
 try{
  await pool.query("UPDATE account_product_periods SET product_id=$1 WHERE account_id=90042 AND start_date='2026-09-10'",[productIds[1]]);
  const original=(await pool.query("SELECT id,final_metrics FROM live_data_sheets ORDER BY id")).rows;
  const products=createAccountProductPeriodService({pool,repository:createAccountProductPeriodRepository(pool)});
  const app=express();app.use(express.json());
  const collaboration=createCollaborationNotifier({eventHub:{publish:event=>{events.push(event);return suppress?0:hub.publish(event);}},logger:{info(){},error(){}}});
  app.get("/api/events",(req,res)=>hub.connect(req,res));
  app.use("/api/schedules",createSchedulesRouter({service:createScheduleService({repository:createScheduleRepository(pool)}),accountProductPeriodService:products,collaboration}));
  app.use(["/api/live-comparison","/api/streamer-comparison"],async(req,res,next)=>{
   requests.push(req.originalUrl);
   if(holdNext){
    holdNext=false;
    const send=res.json.bind(res);
    res.json=body=>{setTimeout(()=>{if(!res.writableEnded)send(body);},900);return res;};
   }
   if(failReads)return res.status(503).json({error:"T9 intentional read failure"});
   next();
  });
  app.use("/api/live-comparison",createLiveComparisonRouter({chainsService:service}));
  app.use("/api/streamer-comparison",createStreamerComparisonRouter({service:createStreamerComparisonService({chainsService:service})}));
  app.use("/api",(_req,res)=>res.status(404).json({error:"gate route not configured"}));
  app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
  process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
  process.chdir(path.join(ROOT,"frontend/dashboard"));
  const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
  server=nodeHttp.createServer(app);
  vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),server:{middlewareMode:true,hmr:{server},fs:{allow:[ROOT]}},appType:"custom"});
  for(const [route,file] of [["live","product-comparison-ui.jsx"],["streamer","streamer-product-ui.jsx"]])
   app.get("/t9-"+route,async(req,res,next)=>{try{
    const entry=path.join(ROOT,"scripts/fixtures",file).replaceAll("\\","/");
    res.type("html").send(await vite.transformIndexHtml(req.url,'<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/'+entry+'"></script></body></html>'));
   }catch(e){next(e);}});
  if(fullApp) app.get(["/schedule","/live-comparison","/streamer-comparison"],async(req,res,next)=>{
   try{res.type("html").send(await vite.transformIndexHtml(req.url,fs.readFileSync(path.join(ROOT,"frontend/dashboard/index.html"),"utf8")));}catch(e){next(e);}
  });
  app.use(vite.middlewares);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  const http=async(route,body,method="POST")=>{
   const res=await fetch(base+route,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
   assert.ok(res.ok,await res.clone().text());return (await res.json()).data;
  };
  const save=async productId=>{
   const state=await products.getPeriods(90042);
   return http("/api/schedules/accounts/90042/product-periods/apply",{operationId:randomUUID(),expectedRevision:state.revision,operation:{type:"replace",startDate:"2026-09-10",endDate:"2026-09-10",productId:Number(productId)}});
  };
  const executablePath=["C:/Program Files/Google/Chrome/Application/chrome.exe","C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(fs.existsSync);
  browser=await puppeteer.launch({executablePath,headless:true,args:["--no-sandbox"]});
  const live=await browser.newPage(),streamer=await browser.newPage();
  await live.setViewport({width:1440,height:1000});
  for(const page of [live,streamer]) {page.setDefaultTimeout(15000);page.on("pageerror",e=>errors.push(e.message));}
  const has=(page,text)=>page.waitForFunction(t=>document.body.innerText.includes(t),{},text);
  const stable=page=>page.waitForFunction(()=>!document.body.innerText.includes("正在读取")&&!document.body.innerText.includes("正在刷新")&&!document.body.innerText.includes("正在更新对比")&&!document.body.innerText.includes("正在核对已确认"));
  if(exerciseAccountEditor) await exerciseAccountEditor({pool,products,productIds,live,streamer,base,output,checks});
  if(fullApp && process.env.ACCOUNT_PRODUCT_ACCEPTANCE === "1"){
   await browser.close();browser=null;
   console.log(JSON.stringify({acceptanceReady:true,base,productIds,output,expiresInHours:2}));
   // Keep only this isolated fixture server alive for manual acceptance, then use normal cleanup.
   await new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);process.removeListener("SIGINT",finish);process.removeListener("SIGTERM",finish);resolve();};
    const timer=setTimeout(finish,2*60*60*1000);
    process.once("SIGINT",finish);process.once("SIGTERM",finish);
   });
   return;
  }
  if(fullApp){
   connectionCounts.push({phase:"after repeated full-page navigation",clients:hub.getClientCount()});
   assert.equal(hub.getClientCount(),1,"only current document retains its shared SSE connection");
  }
  const livePath=fullApp?"/live-comparison":"/t9-live";
  const streamerPath=fullApp?"/streamer-comparison":"/t9-streamer";
  const route=livePath+"?date=2026-09-10&productId="+productIds[1];
  await live.goto(base+route);await live.bringToFront();await live.waitForSelector(".product-account-section");await stable(live);
  await live.waitForSelector(".product-account-section tr[data-row-key]");
  await live.$eval('.product-account-section tr[data-row-key$=":90042"]',row=>row.click());
  await live.waitForSelector(".product-account-detail .comparison-period-summary");
  await live.waitForSelector('[role="listbox"] [role="option"]');await live.$eval('[role="listbox"] [role="option"]',el=>el.click());
  await has(live,"单场数据");
  const selected=await live.$$eval('[role="option"][aria-selected="true"]',els=>els.length);
  assert.ok(selected>0);
  await http("/api/schedules/operating-products/"+productIds[1],{name:"水泵同步样本"},"PATCH");
  await has(live,"水泵同步样本");await stable(live);
  assert.ok(await live.$eval(".product-account-section",el=>el.getBoundingClientRect().height)>0);
  assert.equal(await live.$$eval('[role="option"][aria-selected="true"]',els=>els.length),selected);
  checks.push("real rename SSE preserves expanded product and selected chain");

  const self=streamerPath+"?dateRangeType=custom&startDate=2026-09-10&endDate=2026-09-10&productId="+productIds[1]+"&accountId=90042&mode=self&streamerIds=90008";
  await streamer.goto(base+self);await streamer.bringToFront();await has(streamer,"当前：已确认");await streamer.waitForSelector('section[aria-label="分析维度"]');await stable(streamer);
  if(fullApp){
   connectionCounts.push({phase:"two analysis tabs",clients:hub.getClientCount()});
   assert.equal(hub.getClientCount(),2,"each active document owns exactly one SSE connection");
   checks.push("full-page navigation releases old connections; two active App tabs use two SSE transports");
  }
  await streamer.select("#streamer-comparison-product",String(productIds[0]));await stable(streamer);
  const draft=await streamer.$eval("#streamer-comparison-product",el=>el.value),appliedUrl=streamer.url();
  const beforeRequests=requests.length;
  await save(productIds[0]);
  await streamer.waitForFunction(()=>document.body.innerText.includes("当前：已确认"));
  await new Promise(r=>setTimeout(r,700));await stable(streamer);
  assert.equal(await streamer.$eval("#streamer-comparison-product",el=>el.value),draft);
  assert.equal(streamer.url(),appliedUrl);
  assert.ok(requests.slice(beforeRequests).some(r=>r.includes("/availability")&&r.includes("productId="+productIds[0])));
  assert.ok(requests.slice(beforeRequests).some(r=>r.includes("/overview")&&r.includes("productId="+productIds[1])));
  await streamer.select("#streamer-comparison-product",String(productIds[1]));await stable(streamer);
  // Moving account 90042 must not erase the same-product session on account 90043.
  await has(streamer,"当前：已确认 1 场");
  checks.push("real apply refreshes applied result and draft availability separately, clears old cached scope");

  await live.bringToFront();await has(live,"原选择已不在当前范围");
  assert.equal(new URL(live.url()).searchParams.get("productId"),String(productIds[1]));
  checks.push("removed group is explicitly invalidated without jumping to another product");

  await save(productIds[1]);await stable(live);
  failReads=true;await http("/api/schedules/operating-products/"+productIds[1],{name:"刷新失败样本"},"PATCH");
  await has(live,"数据可能已过期");await live.screenshot({path:path.join(output,"live-stale-desktop.png"),fullPage:true});
  assert.ok(await live.$(".product-comparison"),"old successful content retained");
  failReads=false;await live.evaluate(()=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="刷新").click());await has(live,"刷新失败样本");await stable(live);
  checks.push("failed read preserves old result with stale warning; manual refresh recovers");

  suppress=true;await http("/api/schedules/operating-products/"+productIds[1],{name:"重连恢复样本"},"PATCH");
  hub.close();suppress=false;
  await has(live,"重连恢复样本");await stable(live);
  checks.push("missed event recovered through real EventSource reconnect ready");

  // Force an older, already computed source response to arrive after the new scope.
  holdNext=true;
  await live.evaluate(()=>[...document.querySelectorAll(".comparison-source-tabs button")].find(b=>b.textContent.trim()==="千川数据").click());
  const deadline=Date.now()+5000;
  while(holdNext && Date.now()<deadline) await new Promise(r=>setTimeout(r,20));
  assert.equal(holdNext,false,"source switch issued a request within deadline");
  await live.evaluate(()=>[...document.querySelectorAll(".comparison-source-tabs button")].find(b=>b.textContent.trim()==="直播数据").click());
  await new Promise(r=>setTimeout(r,1200));await stable(live);
  assert.equal(await live.$eval('.comparison-source-tabs [aria-selected="true"]',e=>e.textContent.trim()),"直播数据");
  assert.ok(await live.$(".product-comparison"));
  assert.ok(!(await live.$eval(".product-comparison",e=>e.innerText)).includes("千川 ROI"));
  checks.push("delayed old-source response cannot overwrite the newer live scope");

  await streamer.bringToFront();await has(streamer,"当前：已确认");await stable(streamer);
  await streamer.setViewport({width:390,height:844});
  await streamer.evaluate(()=>document.documentElement.classList.add("dark"));
  if(fullApp) await streamer.waitForFunction(()=>document.getElementById("workbench-sidebar").getBoundingClientRect().right<=0);
  await stable(streamer);
  await streamer.waitForFunction(()=>!document.body.innerText.includes("数据同步待确认"));
  await streamer.screenshot({path:path.join(output,"streamer-recovered-mobile.png"),fullPage:true});
  await streamer.$eval('section[aria-label="分析维度"]',el=>el.scrollIntoView({block:"start"}));
  await streamer.screenshot({path:path.join(output,"streamer-recovered-mobile-results.png"),fullPage:true});
  await streamer.reload();await has(streamer,"当前：已确认");
  assert.deepEqual((await pool.query("SELECT id,final_metrics FROM live_data_sheets ORDER BY id")).rows,original);
  assert.deepEqual(errors,[]);
  checks.push("visibility/re-entry restores state; original data sheet metrics unchanged");
  fs.writeFileSync(path.join(output,"result.json"),JSON.stringify({passed:true,checks,events,requests,errors,connectionCounts},null,2));
  console.log(JSON.stringify({passed:true,output,checks}));
 }catch(error){
  fs.writeFileSync(path.join(output,"failure.json"),JSON.stringify({error:error.message,requests,events,pageErrors:errors,sseClients:hub.getClientCount()},null,2));
  if(process.env.SSE_RELEASE_DIAGNOSTIC && browser){
   const before={clients:hub.getClientCount(),requests:[...requests]};
   hub.close();
   await new Promise(resolve=>setTimeout(resolve,1800));
   const pages=await Promise.all((await browser.pages()).map(async page=>({url:page.url(),products:await page.$$eval(".product-account-section",els=>els.length)})));
   fs.writeFileSync(path.join(output,"connection-release.json"),JSON.stringify({before,after:{clients:hub.getClientCount(),requests,pages}},null,2));
  }
  if(browser)for(const [i,page] of (await browser.pages()).entries()){await page.screenshot({path:path.join(output,"failure-"+i+".png"),fullPage:true}).catch(()=>{});console.error(await page.evaluate(()=>document.body.innerText).catch(()=>"closed"));}
  throw error;
 }finally{if(browser)await browser.close();hub.close();if(vite)await vite.close();if(server)await new Promise(r=>server.close(r));}
}
module.exports={verify};
if(require.main===module) main({afterVerify:verify}).catch(e=>{console.error(e.stack);process.exitCode=1;});
