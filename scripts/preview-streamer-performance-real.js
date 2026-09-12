// User-authorized, bounded production GET capture; local analysis only. No write proxy.
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const express=require("express");
const {createStreamerComparisonService}=require("../src/services/streamer-comparison-service");
const ROOT=path.resolve(__dirname,"..");
const BASE="http://159.75.92.235:27890";
const FROM="2026-08-29",TO="2026-09-11",PRODUCT=1;
const OUTPUT=path.join(ROOT,"output/streamer-performance-real");
const SNAPSHOT=path.join(OUTPUT,"snapshot.json");
const segments=accounts=>accounts.flatMap(a=>a.dates.flatMap(d=>d.chains.flatMap(c=>c.segments)));

async function read(route) {
  const response=await fetch(BASE+route,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error("Read failed "+response.status+" "+route);
  const body=await response.json();
  if(!body.data)throw new Error("Missing data "+route);
  return body.data;
}
async function capture() {
  const snapshot={startedAt:new Date().toISOString(),from:FROM,to:TO,productId:PRODUCT,sources:{}};
  for(const source of ["live","qianchuan"]) {
    const route="/api/live-comparison/chains?"+new URLSearchParams({source,productId:PRODUCT,startDate:FROM,endDate:TO});
    const tree=await read(route);
    const relevant=segments(tree.accounts).filter(s=>s.inScope);
    const ids=[...new Set(relevant.map(s=>s.sourceSheetId).filter(id=>id!=null))];
    if(ids.length>200)throw new Error("Capture exceeds 200 source sheets");
    const rows=[];
    for(let offset=0;offset<ids.length;offset+=3) {
      const chunk=await Promise.all(ids.slice(offset,offset+3).map(async id=>{
        const sheet=await read("/api/"+(source==="live"?"live":"qianchuan")+"-data-sheets/"+id);
        const identity=relevant.find(s=>Number(s.sourceSheetId)===Number(id));
        if(Number(sheet.id)!==Number(id) || sheet.businessDate!==identity.businessDate ||
          sheet.status!==identity.status || sheet.startMinute!==identity.startMinute || sheet.endMinute!==identity.endMinute)
          throw new Error("Source changed during capture: "+source+":"+id);
        return {id:sheet.id,revision:sheet.revision,status:sheet.status,businessDate:sheet.businessDate,
          startMinute:sheet.startMinute,endMinute:sheet.endMinute,finalMetrics:sheet.finalMetrics || {}};
      }));
      rows.push(...chunk);
    }
    // Re-read topology to catch identity, membership and time changes during capture.
    const again=await read(route);
    const signature=accounts=>JSON.stringify(segments(accounts).map(s=>[
      s.sourceSheetId,s.topologyLiveSheetId,s.inScope,s.accountId,s.streamerId,s.businessDate,s.startMinute,s.endMinute,s.status]));
    if(signature(tree.accounts)!==signature(again.accounts))throw new Error("Topology changed during capture");
    // Keep only attribution/evidence fields needed by the existing aggregation service.
    const allowed=["source","sourceSheetId","topologyLiveSheetId","liveDataSheetId","businessDate","roomId","roomName",
      "accountId","accountName","accountDisplayName","comparisonAccountId","mappedLiveAccountId","accountIdentityStatus",
      "streamerId","hostName","startMinute","endMinute","timeEvidenceStatus","timeEvidenceSource","status",
      "coverageStatus","inScope","productId","productStatus","groupKey","occurrenceState"];
    const accounts=tree.accounts.map(a=>({accountId:a.accountId,accountName:a.accountName,dates:a.dates.map(d=>({
      ...d,chains:d.chains.map(c=>({segments:c.segments.map(s=>Object.fromEntries(allowed.map(k=>[k,s[k]])))}))
    }))}));
    snapshot.sources[source]={accounts,sourceSheets:rows};
    console.log(source+": "+rows.length+" actual sheets captured");
  }
  snapshot.capturedAt=new Date().toISOString();
  fs.mkdirSync(OUTPUT,{recursive:true});
  fs.writeFileSync(SNAPSHOT,JSON.stringify(snapshot),"utf8");
  return snapshot;
}
function snapshotService(snapshot) {
  return createStreamerComparisonService({chainsService:{
    loadScope:async()=>{throw new Error("Preview only supports performance");},
    loadScopes:async(params,ranges)=>{
      if(Number(params.productId)!==PRODUCT || ranges.some(r=>r.startDate<FROM||r.endDate>TO))
        throw Object.assign(new Error("只读快照覆盖 8月29日—9月11日（含上期）；请使用 9月5日—11日或其中单日。"),{status:400});
      const source=snapshot.sources[params.source];
      return ranges.map(range=>({
        data:{products:[{id:PRODUCT,name:"水泵"}],accounts:source.accounts.map(a=>({...a,
          dates:a.dates.map(d=>({...d,chains:d.chains.map(c=>({...c,segments:c.segments.map(s=>({...s,
            inScope:s.inScope && s.businessDate>=range.startDate && s.businessDate<=range.endDate
          }))}))}))
        }))},sourceSheets:source.sourceSheets
      }));
    }
  }});
}
async function main() {
  const snapshot=process.argv.includes("--capture")?await capture():JSON.parse(fs.readFileSync(SNAPSHOT,"utf8"));
  const service=snapshotService(snapshot);
  const app=express();
  app.get("/api/schedules/operating-products",(_,res)=>res.json({data:[{id:PRODUCT,name:"水泵"}]}));
  app.get("/api/streamer-comparison/performance",async(req,res)=>{
    try{res.json({data:await service.getPerformance(req.query)});}catch(error){res.status(error.status||500).json({error:error.message});}
  });
  app.use("/api",(_,res)=>res.status(405).json({error:"Read-only snapshot preview"}));
  app.get(["/live-data","/qianchuan-data"],(req,res)=>res.redirect(BASE+req.originalUrl));
  process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
  process.chdir(path.join(ROOT,"frontend/dashboard"));
  const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")).href);
  const vite=await createServer({root:path.join(ROOT,"frontend/dashboard"),configFile:path.join(ROOT,"frontend/dashboard/vite.config.js"),
    server:{middlewareMode:true,hmr:false,fs:{allow:[ROOT]}},appType:"custom"});
  app.get(["/","/streamer-comparison"],async(req,res,next)=>{
    try {
      const entry=path.join(ROOT,"scripts/fixtures/streamer-product-ui.jsx").replaceAll("\\","/");
      res.type("html").send(await vite.transformIndexHtml(req.url,'<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><aside style="padding:12px 16px;background:#f2f0ea;color:#4f4b43">线上真实数据 · 只读快照 '+snapshot.capturedAt+'<br>水泵：本期 9月5日—11日，上期 8月29日—9月4日。分次 GET 采集，非数据库事务快照；本地计算，未部署。刷新只重算此快照。</aside><div id="root"></div><script type="module" src="/@fs/'+entry+'"></script></body></html>'));
    }catch(error){next(error);}
  });
  app.use(vite.middlewares);
  const server=app.listen(0,"127.0.0.1",()=>{
    const url="http://127.0.0.1:"+server.address().port+"/streamer-comparison?source=live&productId=1&dateRangeType=custom&startDate=2026-09-05&endDate=2026-09-11";
    fs.writeFileSync(path.join(OUTPUT,"preview.json"),JSON.stringify({url,capturedAt:snapshot.capturedAt,pid:process.pid}),"utf8");
    console.log("PREVIEW "+url);
  });
  const close=()=>server.close(async()=>{await vite.close();process.exit(0);});
  process.on("SIGINT",close);process.on("SIGTERM",close);
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={snapshotService};
