// Real fixed-scope snapshot -> compiled UI acceptance. No DB or SSH access.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const puppeteer=require("puppeteer-core");
const OUTPUT=path.join(__dirname,"../output/account-benchmark-multi-real");
const snapshot=JSON.parse(fs.readFileSync(path.join(OUTPUT,"snapshot.json"),"utf8"));
const route=new URL(JSON.parse(fs.readFileSync(path.join(OUTPUT,"preview.json"),"utf8")).url);
assert.equal(route.hostname,"127.0.0.1");assert.equal(route.protocol,"http:");
const checks=[];
function check(label,fn){fn();checks.push(label);}
function display(metric,key) {
  const raw=metric.value??metric.partialValue;
  if(raw===null)return "—";
  const value=key==="durationSeconds"?raw/3600:raw;
  return (["rounded","unknown"].includes(metric.precision)?"约 ":"")+value.toLocaleString("zh-CN",{maximumFractionDigits:2})+
    (key==="durationSeconds"?" 小时":key==="viewConversionRate"?"%":"");
}
function dailyDisplay(metric,key){
  const partial=metric.value===null&&Number.isFinite(metric.partialValue);
  const reason=metric.calculationState?.reasonCode;
  const notes={no_confirmed_sources:"不可比",incomplete_scope:"来源待核对",zero_denominator:"分母为零",missing_dependencies:"缺字段"};
  if(reason&&!partial)assert.ok(Object.hasOwn(notes,reason),"Unaudited real-data reason: "+reason);
  return display(metric,key)+(partial?"局部样本":reason?notes[reason]:"");
}
async function main(){
  check("approved production scope and independent SQL evidence",()=>{
    assert.equal(snapshot.scope.ownAccountIds,"6,7,8");assert.equal(snapshot.scope.productId,"1");
    assert.equal(snapshot.scope.competitorTargetIds,"7");assert.equal(snapshot.scope.startDate,"2026-09-09");assert.equal(snapshot.scope.endDate,"2026-09-15");
    assert.equal(snapshot.variants.length,24);assert.equal(snapshot.audit.checked.length,96);
    assert.equal(snapshot.audit.defaultTransactionReadOnly,true);assert.equal(snapshot.audit.stableOverviewRecheck,true);
  });
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true,args:["--disable-background-networking"]});
  const errors=[],unexpected=[];
  try{
    const page=await browser.newPage();
    page.on("pageerror",error=>errors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request",req=>{
      const url=new URL(req.url());
      const avatar=snapshot.overview.competitors.some(row=>row.avatarUrl&&url.href===new URL(row.avatarUrl,"http://159.75.92.235:27890").href);
      if(req.method()==="GET"&&(url.origin===route.origin||avatar||url.protocol==="data:")) return req.continue();
      unexpected.push({origin:url.origin,path:url.pathname,method:req.method()});req.abort();
    });
    const wait=()=>page.waitForSelector('[data-testid="benchmark-result"]');
    const clickText=async(selector,text)=>{
      const button=await page.evaluateHandle((selector,text)=>[...document.querySelectorAll(selector)].find(el=>el.textContent.trim()===text),selector,text);
      assert.ok(button.asElement(),"Missing button "+text);await button.asElement().click();await button.dispose();
    };
    async function verifyRows(label,mode,selected=[6,7,8],baseline=8){
      await wait();
      const expected=snapshot.variants.find(v=>v.scope.viewMode===mode&&v.scope.baselineAccountId===baseline&&v.scope.ownAccountIds.join(",")===selected.join(","));
      const rows=[...(mode==="combined"?[expected.ownSummary]:expected.ownAccounts),...expected.competitors];
      const actual=await page.$$eval('section[aria-labelledby="benchmark-table-heading"] tr[data-row-key]',els=>els.map(el=>({key:el.dataset.rowKey,text:el.textContent,values:[...el.querySelectorAll('.benchmark-metric > span')].map(c=>c.textContent)})));
      check(label+" rendered identities and five metrics",()=>{
        assert.deepEqual(actual.map(r=>r.key),[...(mode==="combined"?["own:summary"]:selected.map(id=>"own:"+id)),"peer:7"]);
        rows.forEach((row,index)=>{
          assert.ok(actual[index].text.includes(row.name));
          assert.deepEqual(actual[index].values,Object.entries(row.period.metrics).map(([key,m])=>display(m,key)));
        });
      });
      await page.locator('.benchmark-daily summary').click();
      for(const metric of Object.keys(rows[0].period.metrics)){
        await page.select('[aria-label="趋势指标"]',metric);
        const actualDaily=await page.$$eval('.benchmark-daily tbody tr',els=>els.map(el=>[...el.querySelectorAll('th,td')].map(c=>c.textContent)));
        check(label+" daily "+metric,()=>assert.deepEqual(actualDaily,expected.scope.dates.map(date=>[date,...rows.map(row=>dailyDisplay(row.daily.find(d=>d.date===date).metrics[metric],metric))])));
      }
      await page.locator('.benchmark-daily summary').click();
      await page.select('[aria-label="趋势指标"]',"viewers");
    }
    for(const [name,width] of [["desktop",1440],["mobile",390]]){
      await page.setViewport({width,height:1000});await page.goto(route.href,{waitUntil:"networkidle0"});await wait();
      await page.locator('.benchmark-own-picker summary').click();
      const options=await page.$$eval('.benchmark-own-picker input[type="checkbox"]',els=>els.map(el=>({label:el.getAttribute('aria-label'),checked:el.checked})));
      check(name+" three real own choices selected",()=>{
        assert.deepEqual(options.map(r=>r.label),["自家账号：水泵大号","自家账号：水泵小号","自家账号：水泵小小号"]);assert.ok(options.every(r=>r.checked));
      });
      await page.locator('.benchmark-own-picker summary').click();
      await page.select('[aria-label="差值基准"]',"8");await verifyRows(name+" separate","separate");
      check(name+" selected baseline marked",()=>{});
      assert.match(await page.$eval('[data-row-key="own:8"]',el=>el.textContent),/自家基准/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(OUTPUT,name+"-separate.png"),fullPage:true});
      await clickText('.benchmark-view-controls button',"合并看");await verifyRows(name+" combined","combined");
      const combinedUrl=page.url();
      check(name+" mode preserves selected IDs and baseline",()=>{
        const params=new URL(combinedUrl).searchParams;assert.equal(params.get("ownAccountIds"),"6,7,8");assert.equal(params.get("baselineAccountId"),"8");
      });
      await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(OUTPUT,name+"-combined.png"),fullPage:true});
      await page.locator('[data-row-key="own:summary"] .benchmark-account-link').click();
      await page.waitForSelector('#account-benchmark-drawer');
      await page.waitForFunction(()=>{const r=document.querySelector('#account-benchmark-drawer')?.getBoundingClientRect();return r&&Math.abs(r.right-innerWidth)<1&&r.left>=-1;},{timeout:3000});
      const drawer=await page.$eval('#account-benchmark-drawer',el=>({text:el.textContent,ids:[...el.querySelectorAll('tr[data-row-key]')].map(r=>r.dataset.rowKey),links:[...el.querySelectorAll('.benchmark-source-link')].map(a=>({target:a.target,href:a.getAttribute('href')}))}));
      check(name+" summary evidence IDs and owning identities",()=>{
        assert.deepEqual(drawer.ids,snapshot.overview.ownSummary.evidence.map(r=>r.source+":"+r.sourceId));
        for(const row of snapshot.overview.ownAccounts)assert.ok(drawer.text.includes(row.name));
        assert.equal(drawer.links.length,45);assert.ok(drawer.links.every(a=>a.target==="_blank"&&/^\/live-data\?/.test(a.href)));
      });
      await page.screenshot({path:path.join(OUTPUT,name+"-combined-drawer.png")});
      await page.keyboard.press("Escape");await page.waitForSelector('#account-benchmark-drawer',{hidden:true});
      await page.waitForFunction(()=>document.activeElement?.matches('.benchmark-account-link'),{timeout:3000});
      await clickText('.benchmark-view-controls button',"分开看");await wait();assert.equal(await page.$eval('[aria-label="差值基准"]',el=>el.value),"8");
      await page.locator('.benchmark-own-picker summary').click();
      await page.locator('[aria-label="自家账号：水泵小小号"]').click();await page.locator('.benchmark-own-picker summary').click();
      await verifyRows(name+" remove baseline","separate",[6,7],6);
      await page.locator('.benchmark-own-picker summary').click();await clickText('.benchmark-own-picker button',"全选当前经营品");await page.locator('.benchmark-own-picker summary').click();
      await verifyRows(name+" select all","separate",[6,7,8],6);
      await page.reload({waitUntil:"networkidle0"});await wait();
      check(name+" refresh preserves scope and fixed snapshot",()=>assert.match(page.url(),/ownAccountIds=6%2C7%2C8/));
    }
    check("no uncaught page errors or unexpected destinations",()=>{assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);});
    fs.writeFileSync(path.join(OUTPUT,"acceptance.json"),JSON.stringify({capturedAt:snapshot.capturedAt,verifiedAt:new Date().toISOString(),scope:snapshot.scope,checks,
      evidence:"current readonly API and independent production SQL -> captured variants -> compiled UI",
      limits:["not deployed","fixed captured scope only, refresh does not recapture","full-sheet destinations not individually inspected","whole-site visual gate remains open"]},null,2)+"\n");
    console.log(JSON.stringify({passed:true,checks:checks.length,output:OUTPUT}));
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
