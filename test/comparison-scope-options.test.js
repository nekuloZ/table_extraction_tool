const test=require("node:test");
const assert=require("node:assert/strict");
const {fixture,row}=require("./account-product-scope-service.test");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const load=name=>import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/comparison",name)));
const query={source:"live",productId:2,startDate:"2026-09-10",endDate:"2026-09-10"};
const optionIds=result=>Object.fromEntries(Object.entries(result.filterOptions).map(([key,values])=>[key,values.map(v=>v.id)]));

test("options follow effective product periods and current dates, not baseline or global roster",async()=>{
  const {service}=fixture({live:[{...row(1,"2026-09-09",42),actual_streamer_id:9},row(2,"2026-09-10",43)]});
  const result=await service.getChains({...query,baselineStartDate:"2026-09-09",baselineEndDate:"2026-09-09"});
  assert.deepEqual(optionIds(result),{accounts:[43],streamers:[8]});
  const before=await service.getChains({...query,productId:1,startDate:"2026-09-09",endDate:"2026-09-09"});
  assert.deepEqual(optionIds(before),{accounts:[42],streamers:[9]});
  assert.deepEqual(optionIds(await service.getChains({...query,startDate:"2026-09-11",endDate:"2026-09-11"})),{accounts:[],streamers:[]});
});

test("identity selections do not erase other choices or add queries; normalized response retains scoped options",async()=>{
  const {service,calls}=fixture({live:[row(1,"2026-09-10",42),{...row(2,"2026-09-10",43),actual_streamer_id:9}]});
  const all=await service.getChains(query);const queryCount=calls.length;calls.length=0;
  const selected=await service.getChains({...query,accountIds:"42",streamerIds:"8"});
  assert.deepEqual(optionIds(selected),{accounts:[42,43],streamers:[8,9]});
  assert.deepEqual(selected.filterOptions,all.filterOptions);
  assert.equal(calls.length,queryCount);
  assert.equal(selected.summary.accountTotals.length,1);
  const {normalizeComparisonChains}=await load("chainsModel.js");
  assert.deepEqual(normalizeComparisonChains(selected,{requireAnalysis:true}).filterOptions,selected.filterOptions);
});

test("options use verified overlap, exclude missing-source and unknown IDs, retain zero and pending source rows",async()=>{
  const live=[{...row(1,"2026-09-10",42,1,0),start_minute:540,end_minute:600},
    {...row(2,"2026-09-10",43,1,0),status:"pending",start_minute:600,end_minute:660},
    {...row(3,"2026-09-10",44),actual_streamer_id:null,start_minute:700,end_minute:760}];
  const {service}=fixture({live,qianchuan:[{...live[0],id:101,live_data_sheet_id:1}]});
  assert.deepEqual(optionIds(await service.getChains({...query,timeStartMinute:600,timeEndMinute:660})),{accounts:[43],streamers:[8]});
  assert.deepEqual(optionIds(await service.getChains({...query,source:"qianchuan"})),{accounts:[42],streamers:[8]});
  const {service:unknown}=fixture({live:[{...row(1,"2026-09-10",null),actual_streamer_id:null}]});
  assert.deepEqual(optionIds(await unknown.getChains({...query,productId:"all"})),{accounts:[],streamers:[]});
});

test("catalog supplies current names only for scoped IDs; selected missing IDs remain explicitly removable",async()=>{
  const {namedScopeOptions,identityOptions}=await load("globalFilters.js");
  const options=namedScopeOptions([{id:7,name:"小号"}],[{id:7,displayName:"水泵小号"},{id:9,displayName:"其他品账号"}]);
  assert.deepEqual(identityOptions(options),[[7,"水泵小号"]]);
  assert.match(identityOptions(options,[9])[1][1],/不在当前品或时间范围，可取消/);
});
