// Local acceptance of an explicitly approved production snapshot; no DB/SSH connection here.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const puppeteer=require("puppeteer-core");
const ROOT=path.join(__dirname,".."),OUTPUT=path.join(ROOT,"output/account-benchmark-real");
const snapshot=JSON.parse(fs.readFileSync(path.join(OUTPUT,"snapshot.json"),"utf8"));
const preview=JSON.parse(fs.readFileSync(path.join(OUTPUT,"preview.json"),"utf8"));
const route=new URL(preview.url);
assert.equal(route.hostname,"127.0.0.1");
assert.equal(route.protocol,"http:");
const rows=[snapshot.overview.own,...snapshot.overview.competitors];
const checks=[];
function checked(label,check) {check();checks.push(label);}
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7,a+" != "+b);
const round=value=>Math.round(value*10000)/10000;
const display=(metric,key)=>{
  let value=metric.value;
  if(value===null) return "—";
  if(key==="durationSeconds") value/=3600;
  return (["rounded","unknown"].includes(metric.precision)?"约 ":"")+
    value.toLocaleString("zh-CN",{maximumFractionDigits:2})+
    (key==="durationSeconds"?" 小时":key==="viewConversionRate"?"%":"");
};
async function main() {
  checked("approved scope and successful independent SQL capture",()=>{
    assert.deepEqual(snapshot.scope,{productId:"1",ownAccountId:"7",competitorTargetIds:"7",startDate:"2026-09-09",endDate:"2026-09-15"});
    assert.equal(snapshot.audit.defaultTransactionReadOnly,true);
    assert.equal(snapshot.audit.stableOverviewRecheck,true);
  });
  for(const [index,key] of ["own","peer"].entries()) {
    const sql=snapshot.audit.independentSql[key],row=rows[index];
    checked(key+" five core metrics agree with independent SQL by day and period",()=>{
      for(const day of [...row.daily,{...row.period,date:null}]) {
        const sources=day.date?sql.filter(r=>r.date===day.date):sql;
        const total=field=>sources.reduce((sum,r)=>sum+r[field],0);
        for(const [metric,field] of [["durationSeconds","seconds"],["viewers","viewers"],["buyers","buyers"]]) {
          near(day.metrics[metric].value,total(field));
        }
        near(day.metrics.buyersPerHour.value,round(total("buyers")/(total("seconds")/3600)));
        near(day.metrics.viewConversionRate.value,round(total("buyers")/total("viewers")*100));
      }
    });
  }
  const executablePath=process.env.PROFILE_TEST_BROWSER||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const browser=await puppeteer.launch({executablePath,headless:true,args:["--disable-background-networking"]});
  try {
    const page=await browser.newPage(),pageErrors=[],unexpected=[];
    page.on("pageerror",error=>pageErrors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request",req=>{
      const url=new URL(req.url());
      const local=url.origin===route.origin;
      const avatar=rows.some(row=>row.avatarUrl&&url.href===new URL(row.avatarUrl,"http://159.75.92.235:27890").href);
      if((local||avatar||url.protocol==="data:")&&req.method()==="GET") return req.continue();
      unexpected.push({origin:url.origin,path:url.pathname,method:req.method()});req.abort();
    });
    for(const [name,width] of [["desktop",1440],["mobile",390]]) {
      await page.setViewport({width,height:1000});
      await page.goto(route.href,{waitUntil:"networkidle0"});
      await page.waitForSelector('[data-testid="benchmark-result"]');
      const banner=await page.$eval('#benchmark-preview-banner',el=>({text:el.textContent,top:el.getBoundingClientRect().top}));
      checked(name+" snapshot banner and no body horizontal overflow",()=>{
        assert.match(banner.text,/刷新不重采 · 未部署/);assert.equal(banner.top,0);
      });
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      const actualRows=await page.$$eval('section[aria-labelledby="benchmark-table-heading"] tr[data-row-key]',els=>els.map(el=>({
        key:el.dataset.rowKey,text:el.textContent,metrics:[...el.querySelectorAll('.benchmark-metric > span')].map(span=>span.textContent)})));
      checked(name+" stable IDs, own pinned, coverage and five rendered metrics",()=>{
        assert.deepEqual(actualRows.map(r=>r.key),["own:7","peer:7"]);
        rows.forEach((row,index)=>{
          assert.ok(actualRows[index].text.includes(row.name));
          assert.ok(actualRows[index].text.includes(row.period.coverage.includedSources+" "+(index?"场采集":"张数据单")));
          assert.deepEqual(actualRows[index].metrics,Object.entries(row.period.metrics).map(([key,metric])=>display(metric,key)));
        });
        assert.match(actualRows[1].text,/精度不足/);
      });
      const avatar=await page.$eval('[data-row-key="peer:7"] .benchmark-avatar img',el=>({loaded:el.complete&&el.naturalWidth>0,hidden:el.style.display==="none"}));
      checked(name+" saved R2 avatar loads",()=>assert.deepEqual(avatar,{loaded:true,hidden:false}));
      await page.click('.benchmark-daily summary');
      for(const metric of Object.keys(rows[0].period.metrics)) {
        await page.select('[aria-label="趋势指标"]',metric);
        const daily=await page.$$eval('.benchmark-daily tbody tr',els=>els.map(el=>[...el.querySelectorAll('th,td')].map(c=>c.textContent)));
        checked(name+" daily table "+metric,()=>{
          assert.deepEqual(daily,snapshot.overview.scope.dates.map(date=>[date,...rows.map(row=>display(row.daily.find(d=>d.date===date).metrics[metric],metric))]));
        });
      }
      await page.select('[aria-label="趋势指标"]',"viewers");
      await page.click('.benchmark-daily summary');
      // Full-page screenshots while scrolled relocate fixed elements in the image.
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(OUTPUT,name+"-page.png"),fullPage:true});
      for(const [index,key] of ["own:7","peer:7"].entries()) {
        await page.locator('[data-row-key="'+key+'"] .benchmark-account-link').click();
        await page.waitForSelector('#account-benchmark-drawer');
        // Presence alone does not mean the slide-in transition has finished.
        await page.waitForFunction(()=>{
          const rect=document.querySelector('#account-benchmark-drawer')?.getBoundingClientRect();
          return rect&&Math.abs(rect.right-innerWidth)<1&&rect.left>=-1;
        },{timeout:3000});
        checked(name+" "+key+" drawer fully enters the viewport",()=>{});
        const evidence=await page.$$eval('#account-benchmark-drawer tr[data-row-key]',els=>els.map(el=>el.dataset.rowKey));
        checked(name+" "+key+" same-snapshot evidence IDs",()=>assert.deepEqual(evidence,
          rows[index].evidence.map(row=>row.source+":"+row.sourceId)));
        if(index===0) {
          const links=await page.$$eval('#account-benchmark-drawer .benchmark-source-link',els=>els.map(el=>({href:el.getAttribute('href'),target:el.target})));
          checked(name+" complete-sheet links open new tabs",()=>{
            assert.equal(links.length,24);for(const link of links){assert.equal(link.target,"_blank");assert.match(link.href,/^\/live-data\?/);}
          });
        }
        await page.screenshot({path:path.join(OUTPUT,name+"-"+(index?"peer":"own")+"-drawer.png")});
        await page.keyboard.press("Escape");
        await page.waitForSelector('#account-benchmark-drawer',{hidden:true});
        await page.waitForFunction(()=>document.activeElement?.matches('.benchmark-account-link'),{timeout:3000});
      }
      const before=await page.$eval('[data-testid="benchmark-result"]',el=>el.textContent);
      await page.click('.benchmark-page-header button');
      await page.waitForFunction(()=>!document.querySelector('.benchmark-page-header button').disabled);
      checked(name+" refresh replays unchanged local snapshot",()=>assert.ok(before));
      assert.equal(await page.$eval('[data-testid="benchmark-result"]',el=>el.textContent),before);
    }
    checked("no uncaught page errors or unexpected request destinations",()=>{
      assert.deepEqual(pageErrors,[]);assert.deepEqual(unexpected,[]);
    });
    const result={capturedAt:snapshot.capturedAt,verifiedAt:new Date().toISOString(),scope:snapshot.scope,checks,
      evidence:"previous approved production readonly SQL capture -> frozen response adapter -> current compiled UI",
      limits:["not deployed","not a continuously connected production preview","new multi-account production scope not captured",
        "multi-account SQL tested separately in isolated PostgreSQL","whole-site visual gate remains open"]};
    fs.writeFileSync(path.join(OUTPUT,"acceptance.json"),JSON.stringify(result,null,2)+"\n");
    console.log(JSON.stringify({checks:checks.length,passed:true,output:OUTPUT}));
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
