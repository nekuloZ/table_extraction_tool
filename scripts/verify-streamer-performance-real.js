const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const puppeteer=require("puppeteer-core");
const OUTPUT=path.resolve(__dirname,"../output/streamer-performance-real");
async function main() {
  const {url}=JSON.parse(fs.readFileSync(path.join(OUTPUT,"preview.json"),"utf8"));
  const {snapshotService}=require("./preview-streamer-performance-real");
  const snapshot=JSON.parse(fs.readFileSync(path.join(OUTPUT,"snapshot.json"),"utf8"));
  const service=snapshotService(snapshot);
  const responses={};
  for(const source of ["live","qianchuan"]) {
    const data=await service.getPerformance({source,productId:1,startDate:"2026-09-05",endDate:"2026-09-11"});
    assert.ok(data.streamers.length>0);
    for(const row of data.streamers)for(const period of ["current","baseline"]) {
      const value=row[period]; if(!value)continue;
      const ids=value.statisticEvidenceIds.map(id=>Number(id.split(":")[1]));
      const sheets=snapshot.sources[source].sourceSheets.filter(s=>ids.includes(Number(s.id)));
      assert.equal(sheets.length,ids.length);
      // Independent check of additive raw source totals, not aggregate helper against itself.
      const key=source==="live"?"liveRevenue":"qianchuanSpend";
      if(value.metrics[key].completeness==="complete") {
        const raw=sheets.reduce((sum,s)=>sum+Number(s.finalMetrics[key]?.value??s.finalMetrics[key]),0);
        assert.ok(Math.abs(raw-value.metrics[key].value)<0.00011);
      }
      const accounts=data.accountBreakdowns[row.streamerId].filter(a=>a[period]);
      assert.equal(accounts.reduce((n,a)=>n+a[period].statisticEvidenceIds.length,0),ids.length);
      for(const account of accounts)assert.deepEqual(Object.keys(account[period].metrics),Object.keys(value.metrics));
      for(const account of accounts) {
        const canonical=snapshot.sources[source].accounts.find(a=>a.accountId===account.accountId);
        if(canonical)assert.equal(account.accountName,canonical.accountName);
      }
    }
    responses[source]=data;
  }
  const browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--no-sandbox"]});
  const page=await browser.newPage(); const errors=[];
  const settle=()=>page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
  page.on("pageerror",error=>errors.push(error.message));
  try {
    for(const source of ["live","qianchuan"]) {
      await page.setViewport({width:1440,height:1000});
      await page.goto(url.replace("source=live","source="+source),{waitUntil:"networkidle0"});
      await page.waitForSelector('.performance-host');
      assert.ok(await page.$eval("#performance-team",el=>el.textContent.includes("环比")));
      await page.screenshot({path:path.join(OUTPUT,source+"-team-drawer-update.png"),fullPage:true});
      const originalOptions=await page.$eval('select[aria-label="账号"]',el=>[...el.options].map(o=>o.value));
      assert.deepEqual(originalOptions,["",...responses[source].accountOptions.map(a=>String(a.id))]);
      for(const account of responses[source].accountOptions) {
        const responsePromise=page.waitForResponse(r=>r.url().includes("/performance?") &&
          new URL(r.url()).searchParams.get("accountId")===String(account.id));
        await page.select('select[aria-label="账号"]',String(account.id));
        const selected=(await (await responsePromise).json()).data;
        const expected=await service.getPerformance({source,productId:1,startDate:"2026-09-05",endDate:"2026-09-11",accountId:account.id});
        assert.deepEqual(selected,expected);
        await page.waitForFunction(()=>document.querySelector("#performance-team")?.getAttribute("aria-busy")==="false");
        assert.equal(await page.$eval("#performance-team h2",el=>el.textContent),"主播核心表现");
        assert.deepEqual(await page.$eval('select[aria-label="账号"]',el=>[...el.options].map(o=>o.value)),originalOptions);
        assert.ok(Object.values(selected.evidenceById).every(e=>e.accountId===account.id));
        const host=selected.streamers.find(r=>r.current);
        if(host) {
          await page.click('button[aria-label="查看 '+host.name+' 的主播表现"]');
          await page.waitForSelector(".performance-funnel-period");
          const {performanceMetricView}=await import(require("node:url").pathToFileURL(path.resolve(__dirname,"../frontend/dashboard/src/streamer-comparison/performanceModel.js")).href);
          const key=source==="live"?"exposureCount":"qianchuanExposureCount";
          for(const [index,period] of ["current","baseline"].entries()) {
            const text=await page.$$eval(".performance-funnel-period",(els,index,key)=>
              els[index].querySelector('[data-funnel-stage="'+key+'"] .performance-funnel-stage > .performance-value').textContent,index,key);
            assert.ok(text.includes(performanceMetricView(host[period],key).text));
          }
          assert.equal(await page.$$eval(".performance-accounts",els=>els.length),0);
          await page.click(".performance-detail .performance-sources summary");
          assert.ok(await page.$eval(".performance-detail .performance-sources",el=>el.open));
          const names=await page.$$eval(".performance-detail .performance-sources tbody tr",rows=>rows.map(row=>row.cells[1].textContent));
          assert.ok(names.length>0 && names.every(name=>name.includes(account.name)));
          await page.keyboard.press("Escape");
          await page.waitForSelector("#streamer-performance-drawer",{hidden:true});
          assert.equal(await page.evaluate(()=>document.activeElement.classList.contains("performance-host")),true,"drawer returns focus to host");
        }
      }
      const resetPromise=page.waitForResponse(r=>r.url().includes("/performance?")&&!new URL(r.url()).searchParams.has("accountId"));
      await page.select('select[aria-label="账号"]',"");
      await resetPromise;
      await page.waitForFunction(()=>document.querySelector("#performance-team")?.getAttribute("aria-busy")==="false");
      const target=responses[source].streamers.find(r=>r.name==="邓旋颖") || responses[source].streamers.find(r=>r.current&&r.baseline);
      await page.click('button[aria-label="查看 '+target.name+' 的主播表现"]');
      await page.waitForSelector(".performance-period-table");
      await settle();
      assert.equal(await page.$$eval(".performance-accounts",els=>els.length),0);
      assert.equal(await page.evaluate(()=>document.body.innerText.includes("按账号核对")),false);
      assert.equal(await page.$$eval(".performance-period-table tbody tr",els=>els.length),
        Object.keys(target.current.metrics).length+2,"all metrics must be directly available");
      assert.equal(await page.$$eval(".performance-funnel-period",els=>els.length),2);
      const {performanceMetricView,performanceFunnelPaths}=await import(require("node:url").pathToFileURL(path.resolve(__dirname,"../frontend/dashboard/src/streamer-comparison/performanceModel.js")).href);
      for(const [periodIndex,periodKey] of ["current","baseline"].entries()){
        for(const path of performanceFunnelPaths(source))for(const stage of path.stages){
          const expected=performanceMetricView(target[periodKey],stage.key,"缺"+(periodKey==="current"?"本期":"上期")+"数据");
          const displayed=await page.$$eval(".performance-funnel-period",(periods,index,key)=>{
            const element=periods[index].querySelector('[data-funnel-stage="'+key+'"] .performance-funnel-stage > .performance-value');
            return element.textContent;
          },periodIndex,stage.key);
          assert.ok(displayed.includes(expected.text),stage.key+" "+displayed);
          if(stage.rate){
            const rateText=await page.$$eval(".performance-funnel-period",(periods,index,key)=>
              periods[index].querySelector('[data-funnel-stage="'+key+'"] .performance-funnel-rate .performance-value').textContent,periodIndex,stage.key);
            assert.ok(rateText.includes(performanceMetricView(target[periodKey],stage.rate).text),stage.rate);
          }
        }
      }
      assert.equal(await page.$$eval(".performance-detail",els=>els.length),1);
      await page.screenshot({path:path.join(OUTPUT,source+"-drawer-top.png"),fullPage:false});
      await page.$eval(".performance-period-table",el=>el.scrollIntoView());
      await page.screenshot({path:path.join(OUTPUT,source+"-desktop.png"),fullPage:true});
      assert.equal(await page.$eval(".performance-detail .performance-sources",el=>el.open),false);
      await page.click(".performance-detail .performance-sources summary");
      assert.equal(await page.$eval(".performance-detail .performance-sources",el=>el.open),true);
      const links=await page.$$eval('.performance-detail a[target="_blank"]',els=>els.map(a=>a.getAttribute("href")));
      assert.ok(links.length>0);
      assert.ok(links.every(link=>link.startsWith(source==="live"?"/live-data":"/qianchuan-data")));
      for(const width of [1440,1008,390,320]) {
        await page.setViewport({width,height:844});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page overflow at "+width);
        assert.ok(await page.$eval("#streamer-performance-drawer",el=>{
          const r=el.getBoundingClientRect();return r.left>=-1 && r.right<=innerWidth+1 && r.height<=innerHeight+1;
        }),"drawer contained at "+width);
        const scroller=await page.$(".performance-sources [data-table-scroll-area]");
        await page.evaluate(el=>{el.scrollLeft=el.scrollWidth;},scroller);
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
        assert.ok(await page.$eval(".performance-detail .performance-sources",el=>
          [...el.querySelectorAll('a[target="_blank"]')].some(a=>a.getBoundingClientRect().width>0)));
        await page.screenshot({path:path.join(OUTPUT,source+"-"+width+".png"),fullPage:false});
        await page.evaluate(el=>{el.scrollLeft=0;},scroller);
        if(width===1008){
          await page.evaluate(()=>document.documentElement.classList.add("dark"));
          await page.screenshot({path:path.join(OUTPUT,source+"-1008-dark.png"),fullPage:false});
          await page.evaluate(()=>document.documentElement.classList.remove("dark"));
        }
      }
      await page.click(".performance-detail .performance-sources summary");
      assert.equal(await page.$eval(".performance-detail .performance-sources",el=>el.open),false);
      await page.keyboard.press("Escape");
      await page.waitForSelector("#streamer-performance-drawer",{hidden:true});
      await page.setViewport({width:390,height:844});
      await page.screenshot({path:path.join(OUTPUT,source+"-team-mobile.png"),fullPage:true});
    }
    assert.deepEqual(errors,[]);
    const report={passed:true,capturedAt:snapshot.capturedAt,checks:["top account auto-query across both sources/all actual accounts; both-period funnel/team/evidence scope; stable options; reset all","real source additive totals","server account field parity unchanged","redundant account table removed","all detail metrics","both-period funnel stages and rates","collapsible account-labelled sources and new-tab links","desktop1440/1008","mobile390/320","source table horizontal scroll","dark1008"],sources:Object.fromEntries(Object.entries(responses).map(([key,data])=>[key,{streamers:data.streamers.length,coverage:data.periodCoverage,fields:Object.keys(data.streamers.find(r=>r.current).current.metrics).length}]))};
    fs.writeFileSync(path.join(OUTPUT,"verification.json"),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
