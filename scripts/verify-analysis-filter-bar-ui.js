const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");

// Called by the full App preview with its GET-only proxy; no fixture business writes.
module.exports=async function verifyAnalysisFilters(page,previewUrl,root){
  const output=path.join(root,"output/analysis-filter-bar");fs.mkdirSync(output,{recursive:true});
  const origin=new URL(previewUrl).origin;
  const click=async text=>{
    const handle=await page.evaluateHandle(label=>[...document.querySelectorAll('.analysis-filter-bar button')].find(e=>e.textContent.trim()===label),text);
    assert.ok(handle.asElement(),"button "+text);await handle.asElement().click();await handle.dispose();
  };
  const waitQuery=(key,value)=>page.waitForFunction((k,v)=>new URL(location.href).searchParams.get(k)===v,{},key,value);
  const report=[];
  for(const route of ["live-comparison","streamer-comparison"]){
    for(const width of [1440,390,320]){
      await page.setViewport({width,height:900});
      await page.goto(origin+"/"+route+"?source=live&productId=1&dateRangeType=custom&startDate=2026-09-05&endDate=2026-09-11",{waitUntil:"networkidle2"});
      await page.waitForSelector(".analysis-product option[value='2']");
      assert.equal((await page.$$(".analysis-filter-bar")).length,1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+" viewport "+width);
      await page.$eval(".analysis-filter-bar",e=>e.scrollIntoView({block:"start"}));
      await page.screenshot({path:path.join(output,route+"-"+width+".png")});
      await click("自定义");
      await page.waitForSelector('.date-range-popover[role="dialog"]');
      assert.deepEqual(await page.$$eval(".date-range-mode-options button",nodes=>nodes.map(e=>e.textContent)),["自然日","自然周","自然月","起止日期"]);
      assert.ok(await page.$eval('.date-range-popover[role="dialog"]',e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight;}),"date popup bounds");
      await page.keyboard.press("Escape");
      if(width===1440){
        if(route==="streamer-comparison"){
          await page.waitForFunction(()=>!document.querySelector('select[aria-label="账号"]').disabled);
          const account=await page.$eval('select[aria-label="账号"]',e=>[...e.options].find(o=>o.value)?.value);
          assert.ok(account,"real scoped account available");
          await page.select('select[aria-label="账号"]',account);await waitQuery("accountId",account);
          await click("近30天");await waitQuery("dateRangeType","last30");
          assert.equal(new URL(page.url()).searchParams.has("accountId"),false,"performance new dates clear account restriction");
          assert.equal((await page.$$(".global-identity-picker")).length,0,"performance remains single-account");
        }else{
          const picker=await page.evaluateHandle(()=>[...document.querySelectorAll(".analysis-filter-row fieldset")].find(e=>e.querySelector("legend")?.textContent==="账号").querySelector("summary"));
          await picker.asElement().click();await picker.dispose();
          await page.waitForSelector('.global-identity-picker[open] input[type="checkbox"]');
          await page.click('.global-identity-picker[open] input[type="checkbox"]');
          await page.waitForFunction(()=>new URL(location.href).searchParams.has("accountIds"));
          await page.click('.global-identity-picker[open] summary');
          await click("近30天");await waitQuery("dateRangeType","last30");
          const time=await page.evaluateHandle(()=>[...document.querySelectorAll(".analysis-filter-row > label")].find(e=>e.textContent.startsWith("每日时段")).querySelector("select"));
          await time.asElement().select("custom");await time.dispose();
          await page.waitForSelector('.global-filter-details input[aria-label="每日开始"]');
          assert.ok(await page.$('input[aria-label="每日结束"]'));
        }
        await page.select(".analysis-product select","2");await waitQuery("productId","2");
        await click("千川数据");await waitQuery("source","qianchuan");
        assert.ok(await page.$eval('.analysis-source-options button:last-child',e=>e.getAttribute("aria-pressed")==="true"));
        assert.ok(await page.$eval('.analysis-filter-bar',e=>!e.textContent.includes("点击查询")));
      }
      report.push({route,width,passed:true});
    }
  }
  fs.writeFileSync(path.join(output,"verification.json"),JSON.stringify({passed:true,checks:["shared controls","real scoped account options","auto apply source/product/date/account","performance account reset","live time window","natural date modes","desktop/mobile popup bounds"],report},null,2));
  console.log("PASS shared filter bar "+output);
};
