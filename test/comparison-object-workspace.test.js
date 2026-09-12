const test=require("node:test"),assert=require("node:assert/strict"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const load=name=>import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/comparison",name)));
const metric=value=>({value});
function data() {return {source:"live",startDate:"2026-09-09",endDate:"2026-09-11",summary:{accountTotals:[
  {groupKey:"2:account:1",productId:2,accountId:1,accountName:"同名",sourceSheetIds:[1],metrics:{netRevenue:metric(0)}},
  {groupKey:"2:account:2",productId:2,accountId:2,accountName:"同名",sourceSheetIds:[2],metrics:{netRevenue:metric(100)}},
  {groupKey:"2:account:3",productId:2,accountId:3,metrics:{}},
  {groupKey:"1:account:4",productId:1,accountId:4,metrics:{netRevenue:metric(900)}}]},
  analysis:{streamerTotals:[{groupKey:"2:streamer:8",productId:2,streamerId:8,hostName:"主播",metrics:{netRevenue:metric(100)}},{groupKey:"2:streamer:unresolved",productId:2,streamerId:null,metrics:{netRevenue:metric(99)}}],
    dailyAccountTotals:[{groupKey:"2:account:1:2026-09-09",productId:2,metrics:{netRevenue:metric(0)}},{groupKey:"2:account:1:2026-09-11",productId:2,metrics:{netRevenue:metric(50)}}],dailyStreamerTotals:[]},
  accounts:[{dates:[{chains:[{chainId:"c",segments:[{sourceSheetId:1,inScope:true,businessDate:"2026-09-09",startMinute:600},{sourceSheetId:9,inScope:false,businessDate:"2026-09-09",startMinute:500}]}]}]}]};}

test("comparison objects sort net revenue, preserve zeros, exclude missing and unresolved without crossing product",async()=>{
  const {comparisonObjects}=await load("objectComparisonModel.js"),input=data(),before=JSON.stringify(input);
  assert.deepEqual(comparisonObjects(input,2,"account").map(r=>r.objectId),[2,1]);
  assert.deepEqual(comparisonObjects(input,2,"streamer").map(r=>r.objectId),[8]);
  assert.equal(JSON.stringify(input),before);
});
test("one to four objects and invalid-selection removal never replace objects",async()=>{
  const {updateObjectSelection:toggle,validObjectSelection}=await load("objectComparisonModel.js");
  let selected=[];for(const key of ["a","b","c","d"])selected=toggle(selected,key).selected;
  assert.equal(selected.length,4);assert.equal(toggle(selected,"e").selected.length,4);assert.match(toggle(selected,"e").notice,/最多/);
  assert.deepEqual(toggle(selected,"b").selected,["a","c","d"]);
  assert.deepEqual(validObjectSelection(selected,[{groupKey:"c"},{groupKey:"x"}]),["c"]);
});
test("daily trend uses requested days, missing gaps stay null and zero stays zero",async()=>{
  const {buildObjectTrend}=await load("objectComparisonModel.js");
  const result=buildObjectTrend(data(),2,"account",["2:account:1"],"netRevenue");
  assert.deepEqual(result.map(p=>p.v0),[0,null,50]);
  assert.deepEqual(result.map(p=>p.date),["2026-09-09","2026-09-10","2026-09-11"]);
});
test("evidence narrows by selected sources/date, keeps chain context and does not alter totals",async()=>{
  const {objectEvidence}=await load("objectComparisonModel.js"),input=data(),before=JSON.stringify(input);
  const result=objectEvidence(input,[input.summary.accountTotals[0]],"2026-09-09");
  assert.equal(result.length,1);assert.equal(result[0].sheet.sourceSheetId,1);assert.equal(result[0].chain.segments.length,2);
  assert.equal(objectEvidence(input,[input.summary.accountTotals[0]],"2026-09-10").length,0);
  assert.equal(JSON.stringify(input),before);
});
test("new metric groups retain all official fields for each isolated source",async()=>{
  const {objectMetricGroups}=await load("objectComparisonModel.js"),{metricFieldsForSource}=await load("comparisonMetricSchema.js");
  for(const source of ["live","qianchuan"]) {
    const fields=new Set(objectMetricGroups(source).flatMap(g=>g.fields));
    for(const key of metricFieldsForSource(source))assert.ok(fields.has(key),`${source}:${key}`);
  }
});

test("trend dropdown covers each source metric once and changing metric preserves daily gaps",async()=>{
  const {objectMetricGroups,buildObjectTrend}=await load("objectComparisonModel.js");
  const {metricFieldsForSource}=await load("comparisonMetricSchema.js");
  for(const source of ["live","qianchuan"]) {
    const fields=objectMetricGroups(source).filter(group=>group.id!=="core").flatMap(group=>group.fields);
    assert.equal(fields.length,new Set(fields).size);
    for(const key of metricFieldsForSource(source)) assert.ok(fields.includes(key));
  }
  const input=data(),before=JSON.stringify(input);
  input.analysis.dailyAccountTotals[0].metrics.exposureCount=metric(100);
  input.analysis.dailyAccountTotals[1].metrics.exposureCount=metric(200);
  const selected=["2:account:1"];
  assert.deepEqual(buildObjectTrend(input,2,"account",selected,"exposureCount").map(row=>row.v0),[100,null,200]);
  assert.deepEqual(buildObjectTrend(input,2,"account",selected,"netRevenue").map(row=>row.v0),[0,null,50]);
  assert.deepEqual(input.summary,JSON.parse(before).summary);
});

test("details display all selected dates immediately, exclude predecessor evidence, and retain ordering",async()=>{
  const {objectEvidence}=await load("objectComparisonModel.js"),input=data();
  const chain=input.accounts[0].dates[0].chains[0];
  chain.segments.push({sourceSheetId:2,inScope:true,businessDate:"2026-09-11",startMinute:600});
  const rows=objectEvidence(input,input.summary.accountTotals.slice(0,2));
  assert.deepEqual(rows.map(row=>row.sheet.sourceSheetId),[1,2]);
  assert.deepEqual(rows.map(row=>row.sheet.businessDate),["2026-09-09","2026-09-11"]);
  assert.equal(rows[0].chain.segments.length,3);
});

test("trend exposes a metric select, no date cards, and default-expanded collapsible auditable details",()=>{
  const fs=require("node:fs");
  const component=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/comparison/components/ObjectComparisonWorkspace.jsx"),"utf8");
  assert.match(component,/<select aria-label="图表指标" value=\{metric\} onChange=\{event=>setMetric\(event.target.value\)\}/);
  assert.match(component,/multiDay\?<section className="object-trend"/);
  assert.doesNotMatch(component,/object-days|setDay|查看每日明细/);
  assert.match(component,/objectEvidence\(data,selected\)/);
  assert.match(component,/<details className="object-evidence" aria-label="来源明细" open><summary>/);
  assert.match(component,/initialSourceSheetId=\{audit.sheet.sourceSheetId\}/);
  assert.match(component,/<SourceEvidenceTable source=\{data.source\} evidence=\{evidence\}/);
});

test("full evidence fields preserve source isolation, order and exact sheet destinations",async()=>{
  const {evidenceMetricFields,evidenceSheetDestination}=await load("objectComparisonModel.js");
  const {METRICS}=await import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/comparison/comparisonMetricSchema.js")));
  for(const source of ["live","qianchuan"]) {
    const fields=evidenceMetricFields(source);
    assert.equal(new Set(fields).size,fields.length);
    for(const key of METRICS[source].flatMap(group=>group.fields)) assert.ok(fields.includes(key));
    assert.ok(fields.indexOf(source==="live"?"exposureCount":"qianchuanExposureCount")<fields.indexOf(source==="live"?"netRevenue":"qianchuanNetRevenue"));
  }
  const sheet={sourceSheetId:1314,topologyLiveSheetId:88,businessDate:"2026-09-11",roomName:"水泵 1组"};
  const live=new URL(evidenceSheetDestination("live",sheet),"http://localhost");
  assert.equal(live.pathname,"/live-data");assert.equal(live.searchParams.get("liveSheetId"),"1314");
  const qianchuan=new URL(evidenceSheetDestination("qianchuan",sheet),"http://localhost");
  assert.equal(qianchuan.pathname,"/qianchuan-data");assert.equal(qianchuan.searchParams.get("liveSheetId"),"88");
  assert.equal(qianchuan.searchParams.get("sheetId"),"1314");assert.equal(qianchuan.searchParams.get("room"),"水泵 1组");
  assert.equal(evidenceSheetDestination("live",{sourceSheetId:null}),null);
  const fs=require("node:fs");
  const component=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/comparison/components/SourceEvidenceTable.jsx"),"utf8");
  assert.match(component,/<DataTable/);assert.match(component,/onSort=\{/);
  assert.match(component,/target="_blank" rel="noopener noreferrer"/);
  assert.match(component,/onAudit\(row\)/);
});

test("evidence defaults show ten operational metrics without removing or reordering other fields; only session info is pinned",async()=>{
  const {evidenceDefaultMetrics,evidenceMetricFields}=await load("objectComparisonModel.js");
  for(const source of ["live","qianchuan"]) {
    const defaults=evidenceDefaultMetrics(source),fields=evidenceMetricFields(source);
    assert.equal(defaults.length,10);assert.equal(new Set(defaults).size,10);
    assert.ok(defaults.every(key=>fields.includes(key)));
    assert.ok(fields.length>defaults.length);
    const visible=fields.filter(key=>defaults.includes(key));
    assert.ok(visible.indexOf(source==="live"?"netRevenue":"qianchuanNetRevenue")<visible.indexOf("qianchuanSpend"));
  }
  const fs=require("node:fs");
  const component=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/comparison/components/SourceEvidenceTable.jsx"),"utf8");
  assert.match(component,/key:"sessionInfo",label:"场次信息",width:230,fixed:true,fixedLocked:true/);
  assert.equal((component.match(/fixed:true/g)||[]).length,1);
  assert.match(component,/defaultHidden:!evidenceDefaultMetrics\(source\).includes\(key\)/);
  assert.match(component,/tableId=\{`comparison-source-evidence-session-\$\{source\}`\}/);
});
