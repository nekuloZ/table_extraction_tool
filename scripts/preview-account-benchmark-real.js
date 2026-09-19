// Explicit --capture reads one approved production scope; serving only replays its local snapshot.
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const express=require("express");
const {normalizeBenchmarkScope}=require("../src/domain/account-benchmark");
const ROOT=path.join(__dirname,".."), MULTI=process.argv.includes("--multi"), OUTPUT=path.join(ROOT,"output",MULTI?"account-benchmark-multi-real":"account-benchmark-real");
const SNAPSHOT=path.join(OUTPUT,"snapshot.json"), PRODUCTION="http://159.75.92.235:27890";

function capture() {
  const {buildSync}=require(require.resolve("esbuild",{paths:[path.join(ROOT,"frontend/dashboard")]}));
  const bundle=buildSync({entryPoints:[path.join(__dirname,"fixtures",MULTI?"account-benchmark-multi-reader.js":"account-benchmark-real-reader.js")],
    bundle:true,platform:"node",format:"cjs",packages:"external",write:false});
  const key=process.env.DEPLOY_KEY||path.join(process.env.USERPROFILE,".ssh/openclaw.pem");
  const container=process.env.BENCHMARK_APP_CONTAINER||"e9f712e-app-1";
  if(!/^[a-zA-Z0-9_-]+$/.test(container)) throw Error("Invalid container name");
  const result=spawnSync("ssh",["-o","BatchMode=yes","-o","ConnectTimeout=8","-i",key,
    "ubuntu@159.75.92.235","sudo docker exec -i "+container+" node"],
    {input:bundle.outputFiles[0].text,encoding:"utf8",timeout:90000,maxBuffer:24*1024*1024,windowsHide:true});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error((result.stderr||"Read-only capture failed").trim());
  const snapshot=JSON.parse(result.stdout);
  if(!snapshot.audit?.defaultTransactionReadOnly||!snapshot.audit?.stableOverviewRecheck) throw Error("Audit evidence missing");
  fs.mkdirSync(OUTPUT,{recursive:true});
  fs.writeFileSync(SNAPSHOT,JSON.stringify(snapshot,null,2)+"\n");
  console.log(JSON.stringify({capturedAt:snapshot.capturedAt,own:snapshot.overview.own.name,
    ownSources:snapshot.overview.own.period.coverage.includedSources,peer:snapshot.overview.competitors[0].name,
    peerSources:snapshot.overview.competitors[0].period.coverage.includedSources,independentSql:"matched"}));
  return snapshot;
}

function previewApp(snapshot) {
  const app=express();
  app.use((req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(req.method!=="GET") return res.status(405).json({error:"只读预览，不支持写操作"});
    next();
  });
  for(const kind of ["options","overview"]) app.get("/api/account-benchmark/"+kind,(req,res)=>{
    const keys=kind==="overview"?Object.keys(snapshot.scope):["productId","startDate","endDate"];
    if(kind==="overview" && snapshot.variants) {
      try {
        const allowed=["productId","ownAccountId","ownAccountIds","viewMode","baselineAccountId","competitorTargetIds","startDate","endDate"];
        if(Object.entries(req.query).some(([key,value])=>!allowed.includes(key)||typeof value!=="string")) throw Error("Invalid query");
        const requested=normalizeBenchmarkScope(req.query);
        const variant=snapshot.variants.find(item=>JSON.stringify(item.scope)===JSON.stringify(requested));
        if(!variant) throw Error("Scope not captured");
        return res.json({data:variant});
      } catch { return res.status(422).json({error:"只读快照不含该筛选范围，刷新不会重新读取生产数据"}); }
    }
    if(kind==="overview" && ["ownAccountIds","viewMode","baselineAccountId"].some(key=>Object.hasOwn(req.query,key))) {
      try {
        const allowed=[...keys,"ownAccountIds","viewMode","baselineAccountId"];
        if(Object.entries(req.query).some(([key,value])=>!allowed.includes(key)||typeof value!=="string")) throw Error("Invalid query");
        const requested=normalizeBenchmarkScope(req.query),captured=normalizeBenchmarkScope(snapshot.scope);
        if(requested.productId!==captured.productId||requested.startDate!==captured.startDate||requested.endDate!==captured.endDate||
          JSON.stringify(requested.ownAccountIds)!==JSON.stringify(captured.ownAccountIds)||
          JSON.stringify(requested.competitorTargetIds)!==JSON.stringify(captured.competitorTargetIds)) throw Error("Scope not captured");
        // Old capture has exactly one own account. Its separate and combined values are identical.
        // Never manufacture another account or recalculate multi-account baselines from a frozen response.
        if(captured.ownAccountIds.length!==1) throw Error("Use a matching multi-account capture");
        const ownAccounts=snapshot.overview.ownAccounts||[snapshot.overview.own];
        const ownSummary=snapshot.overview.ownSummary||{...ownAccounts[0],accountId:undefined,isSummary:true,
          accountIds:captured.ownAccountIds,name:"自家汇总 · 1 个账号",
          evidence:ownAccounts[0].evidence?.map(source=>({...source,accountId:ownAccounts[0].accountId,accountName:ownAccounts[0].name}))};
        return res.json({data:{...snapshot.overview,scope:requested,ownAccounts,ownSummary,
          own:requested.viewMode==="combined"?ownSummary:ownAccounts[0]}});
      } catch { return res.status(422).json({error:"快照不含该账号范围，请恢复原筛选；多账号实测需另外读取授权样本"}); }
    }
    if(Object.keys(req.query).length!==keys.length||keys.some(key=>req.query[key]!==snapshot.scope[key])) {
      return res.status(422).json({error:"只读快照仅含原筛选范围，请恢复原筛选；刷新不会重采生产数据"});
    }
    res.json({data:snapshot[kind]});
  });
  app.get("/api/events",(req,res)=>res.status(204).end());
  // Explicit GET evidence links only; never add a general API proxy here.
  app.get("/live-data",(req,res)=>res.redirect(PRODUCTION+req.originalUrl));
  for(const peer of snapshot.overview.competitors) {
    if(!peer.avatarUrl) continue;
    const avatar=new URL(peer.avatarUrl,PRODUCTION);
    if(avatar.origin!==PRODUCTION||!avatar.pathname.startsWith("/api/competitors/collection/avatars/")) throw Error("Unexpected avatar route");
    app.get(avatar.pathname,(req,res)=>res.redirect(avatar.href));
  }
  app.use("/api",(req,res)=>res.status(405).json({error:"本地验收不提供其他业务 API"}));
  const dist=path.join(ROOT,"frontend/dashboard/dist");
  app.get(["/","/account-benchmark","/competitors"],(req,res)=>{
    if(!Object.keys(req.query).length) return res.redirect("/account-benchmark?"+new URLSearchParams({...snapshot.scope,dateRangeType:"custom"}));
    const date=new Date(snapshot.capturedAt).toISOString();
    const banner='<aside id="benchmark-preview-banner" style="padding:10px 16px;background:#fff3ce;color:#533b13;font:13px sans-serif">生产只读快照 · '+date+' · 固定样本范围 · 刷新不重采 · 未部署</aside>';
    res.type("html").send(fs.readFileSync(path.join(dist,"index.html"),"utf8").replace('<div id="root">',banner+'<div id="root">'));
  });
  app.use(express.static(dist));
  return app;
}
async function start(snapshot) {
  const port=process.env.BENCHMARK_PREVIEW_PORT?Number(process.env.BENCHMARK_PREVIEW_PORT):0;
  if(!Number.isInteger(port)||port<0||port>65535||(port>0&&port<1024)) throw Error("Invalid local preview port");
  const server=await new Promise((resolve,reject)=>{const s=previewApp(snapshot).listen(port,"127.0.0.1",()=>resolve(s));s.once("error",reject);});
  const url="http://127.0.0.1:"+server.address().port+"/account-benchmark?"+new URLSearchParams({...snapshot.scope,dateRangeType:"custom"});
  fs.mkdirSync(OUTPUT,{recursive:true});
  fs.writeFileSync(path.join(OUTPUT,"preview.json"),JSON.stringify({url,pid:process.pid,capturedAt:snapshot.capturedAt},null,2)+"\n");
  console.log("PREVIEW "+url);
}
if(require.main===module) {
  Promise.resolve().then(()=>{
    const snapshot=process.argv.includes("--capture")?capture():JSON.parse(fs.readFileSync(SNAPSHOT,"utf8"));
    if(!process.argv.includes("--capture-only")) return start(snapshot);
  }).catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={previewApp};
