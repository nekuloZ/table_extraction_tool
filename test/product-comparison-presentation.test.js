const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const load=file=>import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/comparison",file)).href);
const metrics=value=>({liveRevenue:{value,kind:"money"}});

test("same-product picker allows cross-account selection without changing server totals or evidence",async()=>{
  const {filterChainAccounts}=await load("chainsModel.js");
  const {restoreComparisonViewState}=await load("comparisonViewState.js");
  const {flattenComparisonChains,transitionChainSelection,resolveEffectiveChainSelection}=await load("workspaceModel.js");
  const a={accountId:42,dates:[{chains:[{chainId:"a",segments:[{inScope:false},{inScope:true}]}]}]};
  const b={accountId:43,dates:[{chains:[{chainId:"b"}]}]};
  const data={source:"live",productId:1,summary:{rangeTotal:{metrics:metrics(300)}},accounts:[a,b]};
  const all=filterChainAccounts(data,null);
  assert.equal(all,data);
  const chains=flattenComparisonChains(all);
  const first=transitionChainSelection(resolveEffectiveChainSelection(chains,[],""),"a");
  const second=transitionChainSelection(resolveEffectiveChainSelection(chains,first.selectedChainIds,first.focusChainId),"b");
  assert.deepEqual(second.selectedChainIds,["a","b"]);
  const narrowed=filterChainAccounts(data,["43"]);
  assert.equal(narrowed.summary,data.summary);
  assert.equal(narrowed.accounts[0],b);
  assert.deepEqual(restoreComparisonViewState(second,narrowed).selectedChainIds,["b"]);
  assert.deepEqual(filterChainAccounts(data,[]).accounts,[]);
  assert.equal(data.accounts.length,2);
  assert.equal(a.dates[0].chains[0].segments[0].inScope,false);
});

test("cross-account selection is removed when new product or source uses different chain IDs",async()=>{
  const {restoreComparisonViewState}=await load("comparisonViewState.js");
  const selected={selectedChainIds:["live:p1:a","live:p1:b"],focusChainId:"live:p1:b"};
  for(const id of ["live:p2:a","qianchuan:p1:a"]){
    const result=restoreComparisonViewState(selected,{accounts:[{accountId:42,dates:[{chains:[{chainId:id}]}]}]});
    assert.deepEqual(result.selectedChainIds,[]);
  }
});

test("normalization preserves product, group, null duration and in-scope evidence",async()=>{
  const {normalizeComparisonChains}=await load("chainsModel.js");
  const data=normalizeComparisonChains({source:"live",productId:"all",products:[{id:1,name:"品一"}],
    summary:{rangeTotal:{metrics:metrics(200),durationMinutes:null},productTotals:[{productId:1,accountCount:1,metrics:metrics(200),durationMinutes:null}],
      accountTotals:[{groupKey:"1:account:42",productId:1,accountId:42,chainIds:["chain"],metrics:metrics(200)}]},
    accounts:[{accountId:42,dates:[{businessDate:"2026-09-10",chains:[{chainId:"chain",segments:[{sourceSheetId:1,inScope:false},{sourceSheetId:2,groupKey:"1:account:42",inScope:true}]}]}]}],
    comparison:{rangeTotal:{metrics:{liveRevenue:{currentValue:200,baselineValue:null,delta:null}}},
      productTotals:[{productId:1,compositionChanged:true,currentAccountCount:1,baselineAccountCount:null}]},
  });
  assert.equal(data.summary.rangeTotal.durationMinutes,null);
  assert.equal(data.summary.accountTotals[0].chainCount,1);
  assert.equal(data.summary.accountTotals[0].groupKey,"1:account:42");
  assert.deepEqual(data.accounts[0].dates[0].chains[0].segments.map(s=>s.inScope),[false,true]);
  assert.equal(data.comparison.rangeTotal.metrics.liveRevenue.delta,null);
  assert.equal(data.comparison.productTotals[0].baselineAccountCount,null);
});

test("range presentation reuses server totals and retains baseline-only products",async()=>{
  const {productComparisonRows,rangePresentationData}=await load("chainsModel.js");
  const data={products:[{id:1,name:"品一"},{id:2,name:"品二"}],
    summary:{rangeTotal:{metrics:metrics(100)},productTotals:[{productId:2,metrics:metrics(100)}],accountTotals:[]},
    baseline:{summary:{productTotals:[{productId:1,metrics:metrics(50)}]}},comparison:null};
  const rows=productComparisonRows(data);
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.productId===1).current,null);
  assert.equal(rows.find(r=>r.productId===2).baseline,null);
  assert.equal(rangePresentationData(data).summary.roomTotal.metrics,data.summary.rangeTotal.metrics);
  assert.equal(data.summary.roomTotal,undefined);
});

test("period presentation selects same-account product group without cross-product fallback",async()=>{
  const {createComparisonPresentation}=await load("comparisonPresentationState.js");
  const data={source:"live",startDate:"2026-09-10",endDate:"2026-09-10",
    summary:{accountTotals:[{accountId:42,groupKey:"1:account:42",metrics:metrics(100)},{accountId:42,groupKey:"2:account:42",metrics:metrics(300)}]},
    comparison:{accountTotals:[{accountId:42,groupKey:"1:account:42",availability:"available"},{accountId:42,groupKey:"2:account:42",availability:"missing_baseline"}]}};
  const result=createComparisonPresentation(data,{accountId:42,groupKey:"2:account:42"});
  assert.equal(result.accountPeriod.primary.left.metric.value,300);
  assert.equal(result.account.scope.showChange,false);
  assert.equal(createComparisonPresentation(data,{groupKey:"3:account:42"}).account.account,null);
});
