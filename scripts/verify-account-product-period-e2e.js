const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {main}=require("./verify-account-product-scope-postgres");
const {verify}=require("./verify-account-product-realtime-ui");

// Independent expected values are fixture constants, not totals computed by the production aggregator.
async function exerciseAccountEditor({pool,products,productIds,live:page,base,output,checks}) {
 await pool.query("INSERT INTO schedule_streamers(id,name,room_ids) VALUES(90009,'第二主播',ARRAY[1])");
 await pool.query("UPDATE live_data_sheets SET actual_streamer_id=90009,actual_streamer_name_snapshot='第二主播' WHERE id=5");
 // Fixture-only: include both verified time bars and pending-time evidence for visual acceptance.
 await pool.query("UPDATE live_data_sheets SET has_actual_input=TRUE WHERE id IN (1,2,3,4,5)");
 const original={};
 for(const table of ["live_data_sheets","qianchuan_data_sheets"])
  original[table]=(await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM "+table+" s")).rows[0].rows;
 const has=t=>page.waitForFunction(text=>document.body.innerText.includes(text),{},t);
 const click=async text=>{
  await page.waitForFunction(t=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()===t&&!b.disabled),{},text);
  await page.evaluate(t=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===t&&!b.disabled).click(),text);
 };
 await page.goto(base+"/schedule");await page.bringToFront();await click("账号管理");
 await page.waitForSelector("#account-product-toggle-90042:not([disabled])");
 await page.click("#account-product-toggle-90042");
 for(const productId of [productIds[0],productIds[1]]) {
  await page.click(".ap-history-actions summary");
  await click("修正历史归属");
  await page.select(".ap-edit-form select",String(productId));
  await page.$$eval('.ap-edit-form input[type="date"]',els=>els.forEach(el=>{
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"2026-09-10");
   el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
  }));
  await click("预览修改");await has("修改后");await click("确认保存");
  await page.waitForSelector(".ap-edit-form",{hidden:true});
  const periods=(await products.getPeriods(90042)).periods;
  assert.ok(periods.some(p=>p.startDate==="2026-09-10"&&p.productId===Number(productId)));
 }
 await page.screenshot({path:path.join(output,"account-editor-saved-desktop.png"),fullPage:true});
 await page.keyboard.press("Escape");
 checks.push("production App /schedule account drawer previews and saves both product changes through real API");

 const scope="dateRangeType=custom&startDate=2026-09-10&endDate=2026-09-10&productId="+productIds[1];
 for(const source of ["live","qianchuan"]){
  const responses=[];
  const collect=async response=>{if(response.url().includes("/api/live-comparison/chains")&&response.ok())responses.push((await response.json()).data);};
  page.on("response",collect);
  await page.goto(base+"/live-comparison?"+scope+"&source="+source);
  await page.waitForSelector(".product-account-section");
  assert.deepEqual(await page.$$eval(".product-comparison > *",els=>els.slice(0,3).map(el=>el.className)),["comparison-analysis-surface","comparison-panel","product-chain-workspace"]);
  const current=responses.at(-1);
  assert.ok(current);
  const key=source==="live"?"liveRevenue":"qianchuanGmv";
  assert.equal(current.summary.rangeTotal.metrics[key].value,source==="live"?1869:57);
  assert.equal(current.baseline.summary.rangeTotal.metrics[key].value,source==="live"?800:40);
  await page.waitForFunction(()=>!document.body.innerText.includes("数据同步待确认"));
  const summaryBefore=await page.$eval('[aria-label="汇总与变化"]',el=>el.innerText);
  const labels=await page.$$eval('.product-chain-workspace .comparison-chain-map-row-label span',els=>[...new Set(els.map(el=>el.innerText))]);
  assert.equal(labels.length,2,"two distinct accounts' chains visible before expanding any account detail; cross-day rows remain evidence");
  assert.ok(labels.some(text=>text.includes("样本甲"))&&labels.some(text=>text.includes("样本乙")));
  assert.ok(await page.$('.product-chain-workspace .comparison-chain-map-block'),"verified sample times render proportional bars");
  for(const name of ["样本甲","样本乙"])
   await page.$$eval('.product-chain-workspace .comparison-chain-map-row', (rows,name)=>rows.find(row=>row.querySelector('.comparison-chain-map-row-label').innerText.includes(name)).querySelector('[role="option"]').click(),name);
  await page.waitForFunction(()=>document.querySelectorAll('.product-chain-workspace [role="option"][aria-selected="true"]').length===2);
  await has("场次对比 ·");
  const comparison=await page.$$eval('.comparison-matrix-panel',panels=>panels.find(panel=>panel.querySelector('h2').innerText.startsWith("场次对比")).innerText);
  assert.ok(comparison.includes("样本甲")&&comparison.includes("样本乙"));
  if(source==="live") { assert.ok(comparison.includes("999")); assert.ok(comparison.includes("500")); }
  assert.equal(await page.$eval('[aria-label="汇总与变化"]',el=>el.innerText),summaryBefore);
  await has("查看审计与数据单");
  await click("刷新");
  await page.waitForFunction(()=>!document.body.innerText.includes("正在刷新")&&!document.body.innerText.includes("数据同步待确认"));
  assert.equal(await page.$$eval('.product-chain-workspace [role="option"][aria-selected="true"]',els=>els.length),2);
  await page.$eval('.product-chain-workspace',el=>el.scrollIntoView({block:"start"}));
  await page.screenshot({path:path.join(output,source+"-cross-account-desktop.png"),fullPage:true});
  await page.setViewport({width:390,height:844});
  await page.evaluate(()=>document.documentElement.classList.add("dark"));
  await page.waitForFunction(()=>document.getElementById("workbench-sidebar").getBoundingClientRect().right<=0);
  await page.$eval('.product-chain-workspace',el=>el.scrollIntoView({block:"start"}));
  await page.screenshot({path:path.join(output,source+"-cross-account-mobile.png"),fullPage:true});
  await page.$$eval('.product-chain-accounts label',labels=>labels.find(label=>label.innerText.includes("90042")).querySelector('input').click());
  await page.waitForFunction(()=>document.querySelectorAll('.product-chain-workspace [role="option"][aria-selected="true"]').length===1);
  assert.equal(await page.$eval('[aria-label="汇总与变化"]',el=>el.innerText),summaryBefore);
  await page.setViewport({width:1440,height:1000});
  await page.evaluate(()=>document.documentElement.classList.remove("dark"));
  checks.push(source+": direct two-account chains, cross-account matrix, evidence, refresh retention and picker pruning; totals unchanged; desktop/mobile");
  await page.screenshot({path:path.join(output,source+"-comparison.png"),fullPage:true});
  page.off("response",collect);
  for(const mode of ["inter","self"]){
   const results=[];
   const listener=async response=>{if(response.url().includes("/api/streamer-comparison/overview")&&response.ok())results.push((await response.json()).data);};
   page.on("response",listener);
   // Legacy account URL must not silently narrow the product-wide comparison.
   await page.goto(base+"/streamer-comparison?"+scope+"&accountId=90042&source="+source+"&mode="+mode+"&streamerIds="+(mode==="self"?"90008":"90008,90009"));
   await page.waitForSelector('section[aria-label="分析维度"]');
   const data=results.at(-1);
   const host=data.selectedProfiles.find(p=>p.streamerId===90008);
   assert.ok(host);
   assert.equal(host.metrics[key].value,source==="live"?1369:57);
   if(mode==="self")assert.equal(host.baselineMetrics[key].value,source==="live"?800:40);
   assert.equal(await page.$("#streamer-comparison-account"),null);
   const requestCount=results.length;
   await page.$$eval('[role="tab"]',els=>els.find(el=>el.textContent.trim()==="按账号").click());
   await page.waitForFunction(()=>[...document.querySelectorAll('section table')].some(el=>el.innerText.includes("样本甲")&&el.innerText.includes("样本乙")));
   assert.equal(results.length,requestCount,"account dimension must not refetch or narrow scope");
   checks.push(source+"/"+mode+": legacy account URL ignored; account dimension includes both accounts");
   await page.screenshot({path:path.join(output,source+"-"+mode+".png"),fullPage:true});
   page.off("response",listener);
  }
 }
 await page.goto(base+"/live-comparison?dateRangeType=custom&startDate=2026-09-09&endDate=2026-09-10&productId=all&source=live");
 const p1='.product-chain-workspace[data-product-id="'+productIds[0]+'"]';
 const p2='.product-chain-workspace[data-product-id="'+productIds[1]+'"]';
 await page.waitForSelector(p1+' [role="option"]');
 await page.waitForSelector(p2+' [role="option"]');
 await page.$eval(p1+' [role="option"]',el=>el.click());
 await page.$eval(p2+' [role="option"]',el=>el.click());
 assert.equal(await page.$$eval(p1+' [aria-selected="true"]',els=>els.length),1);
 assert.equal(await page.$$eval(p2+' [aria-selected="true"]',els=>els.length),1);
 const titles=await page.$$eval('.product-chain-workspace',els=>els.map(el=>el.querySelector('h2').innerText));
 assert.ok(titles.some(t=>t.includes("吹风机"))&&titles.some(t=>t.includes("水泵")));
 const single=selector=>page.$eval(selector+' .comparison-matrix-panel',el=>el.innerText);
 assert.ok((await single(p1)).includes("¥100"),"prior-product context must retain its own amount");
 assert.ok((await single(p2)).includes("¥999"),"current product excludes prior-product predecessor amount");
 const duplicateIds=await page.$$eval('[id]',els=>{const ids=els.map(el=>el.id);return ids.filter((id,i)=>ids.indexOf(id)!==i);});
 assert.deepEqual(duplicateIds,[],"simultaneous product workspaces must have unique accessible IDs");
 await page.screenshot({path:path.join(output,"all-products-separated.png"),fullPage:true});
 checks.push("all products expose independent chain workspaces; product-projected amounts 100/999 remain separate and accessible IDs unique");
 for(const table of Object.keys(original))
  assert.deepEqual((await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM "+table+" s")).rows[0].rows,original[table]);
 checks.push("full App live/qianchuan and inter/self responses match independent fixture constants; original sheets and evidence unchanged");
}
main({afterVerify:context=>verify(context,{fullApp:true,exerciseAccountEditor})})
 .catch(error=>{console.error(error.stack);process.exitCode=1;});
