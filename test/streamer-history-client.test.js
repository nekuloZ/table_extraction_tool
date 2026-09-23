const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {normalizeStreamerTransitionCommand,planStreamerHistoryCorrection}=require('../src/domain/streamer-lifecycle');
const load=file=>import(pathToFileURL(path.resolve(__dirname,'../frontend/dashboard/src/streamers/lib/'+file+'.js')).href);
const requestId='ce7976de-0804-482c-91cb-51ed6c9b7ab3';
const detail=()=>({streamer:{id:7,revision:3,isActive:true,cooperationStatus:'part_time',name:'当前姓名',notes:'当前备注',productIds:[1]},
  currentCooperationId:10,historyIssues:[],lifecycleOperations:[],
  cooperationPeriods:[{id:10,streamerId:7,startDate:'2026-09-01',endDate:null,state:'open',legacyUnverified:false,endType:null}],
  stagePeriods:[{id:20,streamerId:7,cooperationId:10,stage:'trialing',startDate:'2026-09-01',endDate:'2026-09-10',state:'closed',legacyUnverified:false},
    {id:21,streamerId:7,cooperationId:10,stage:'part_time',startDate:'2026-09-11',endDate:null,state:'open',legacyUnverified:false}]});

test('history conflict review fixes values and revision together after explicit per-field choices',async()=>{
  const {createHistoryCorrectionBase,historyCorrectionChanges,prepareHistoryCorrectionReview,resolveHistoryCorrectionReview,buildHistoryCorrectionCommand}=await load('history-correction');
  const base=createHistoryCorrectionBase(detail(),10),edit=structuredClone(base);
  edit.stages[0].endDate='2026-09-09';edit.stages[1].startDate='2026-09-10';
  const latest=detail();latest.streamer.revision=4;latest.stagePeriods[0].stage='full_time';
  const review=prepareHistoryCorrectionReview(base,edit,latest);
  assert.equal(base.expectedRevision,3);assert.equal(review.base.expectedRevision,4);
  assert.equal(review.changes.length,2);
  assert.throws(()=>resolveHistoryCorrectionReview(review,{}),/逐项/);
  const resolved=resolveHistoryCorrectionReview(review,Object.fromEntries(review.changes.map(row=>[row.key,'mine'])));
  assert.equal(resolved.stages[0].stage,'full_time','unmodified stale value is never reapplied');
  const command=buildHistoryCorrectionCommand(review.base,resolved,'核对相邻日期');
  assert.equal(command.expectedRevision,4);
  assert.equal(command.stageChanges[0].changes.stage,undefined);
  assert.equal(command.stageChanges.length,2);
  const accepted=resolveHistoryCorrectionReview(review,Object.fromEntries(review.changes.map(row=>[row.key,'latest'])));
  assert.equal(historyCorrectionChanges(review.base,accepted).length,0);
  assert.equal(edit.stages[0].stage,'trialing','original draft remains detached');
  latest.stagePeriods=latest.stagePeriods.filter(row=>row.id!==20);
  assert.throws(()=>prepareHistoryCorrectionReview(base,edit,latest),/不存在/);
});
const command=()=>({streamerId:7,action:'correct_history',expectedRevision:3,reason:'更正误填阶段',cooperationId:10,
  stageChanges:[{stagePeriodId:21,changes:{stage:'full_time'}}]});
const domain=(snapshot,body)=>{
  const {streamerId,...fields}=body;
  return planStreamerHistoryCorrection({...snapshot,streamer:{...snapshot.streamer,is_active:snapshot.streamer.isActive,
    cooperation_status:snapshot.streamer.cooperationStatus,started_on:'2026-09-01',trial_started_on:'2026-09-01'}},
    normalizeStreamerTransitionCommand(streamerId,{...fields,requestId}));
};
const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};

test('history client omits absent parent patch and is stable through normalization and real domain input',async()=>{
  const {lifecyclePayload}=await load('lifecycle-client');
  const expected=command(),body=lifecyclePayload(expected);
  assert.deepEqual(body,expected);assert.equal(Object.hasOwn(body,'cooperationChanges'),false);
  assert.deepEqual(lifecyclePayload(body),body);
  const result=domain(detail(),body);
  assert.equal(result.cooperation,null);assert.equal(result.stages.length,1);assert.equal(result.projection.cooperationStatus,'full_time');
  assert.equal(result.after.stagePeriods[1].id,21);
});

test('base is a frozen detached snapshot; changed fields only, explicit adjacent corrections stay together',async()=>{
  const {createHistoryCorrectionBase,buildHistoryCorrectionCommand}=await load('history-correction');
  const source=detail(),before=structuredClone(source),base=createHistoryCorrectionBase(source,10);
  assert.ok(Object.isFrozen(base));assert.ok(Object.isFrozen(base.cooperation));assert.ok(Object.isFrozen(base.stages));
  assert.ok(base.stages.every(Object.isFrozen));
  const edited=structuredClone(base);edited.stages[1].stage='full_time';
  source.streamer.revision=99;source.stagePeriods[1].stage='trialing';
  const body=buildHistoryCorrectionCommand(base,edited,' 更正误填阶段 ');
  assert.deepEqual(body,command());assert.equal(base.expectedRevision,3);assert.equal(base.stages[1].stage,'part_time');
  assert.equal(Object.hasOwn(body,'name'),false);assert.equal(Object.hasOwn(body,'productIds'),false);
  const boundary=structuredClone(base);boundary.stages[0].endDate='2026-09-11';boundary.stages[1].startDate='2026-09-12';
  const patch=buildHistoryCorrectionCommand(base,boundary,'调整边界');
  assert.deepEqual(patch.stageChanges,[{stagePeriodId:20,changes:{endDate:'2026-09-11'}},{stagePeriodId:21,changes:{startDate:'2026-09-12'}}]);
  assert.equal(domain(before,patch).stages.length,2);
  boundary.stages[0].endDate='2026-09-10';
  assert.throws(()=>domain(before,buildHistoryCorrectionCommand(base,boundary,'缺口')),error=>error.code==='STREAMER_PERIOD_CONFLICT');
  assert.throws(()=>buildHistoryCorrectionCommand(base,structuredClone(base),'无修改'),/修改/);
});

test('partial legacy corrections keep unknown dates and verification flags, never infer from profile',async()=>{
  const {createHistoryCorrectionBase,buildHistoryCorrectionCommand}=await load('history-correction');
  const source=detail();
  source.cooperationPeriods[0]={...source.cooperationPeriods[0],startDate:null,legacyUnverified:true};
  source.stagePeriods=[{...source.stagePeriods[1],startDate:null,stage:null,legacyUnverified:true}];
  const base=createHistoryCorrectionBase(source,10),edit=structuredClone(base);
  edit.cooperation.startDate='2026-09-01';
  const body=buildHistoryCorrectionCommand(base,edit,'只核实合作开始日');
  assert.deepEqual(body.cooperationChanges,{startDate:'2026-09-01'});assert.deepEqual(body.stageChanges,[]);
  const result=domain(source,body);
  assert.equal(result.after.stagePeriods[0].startDate,null);assert.equal(result.after.stagePeriods[0].stage,null);
  assert.equal(result.after.cooperationPeriods[0].legacyUnverified,true);
  edit.stages[0].startDate='2026-09-01';edit.stages[0].stage='part_time';
  edit.stages[0].legacyUnverified=false;edit.cooperation.legacyUnverified=false;
  assert.equal(domain(source,buildHistoryCorrectionCommand(base,edit,'逐项已核实')).after.stagePeriods[0].legacyUnverified,false);
});

test('invalid or foreign base/draft cannot be silently rebound or overwrite a newer revision',async()=>{
  const {createHistoryCorrectionBase,buildHistoryCorrectionCommand}=await load('history-correction');
  for(const mutate of [
    x=>x.streamer.revision=0,x=>x.cooperationPeriods=[],x=>x.stagePeriods=[],
    x=>x.stagePeriods[1].streamerId=8,x=>x.stagePeriods.push({...x.stagePeriods[1]}),
    x=>x.cooperationPeriods[0].streamerId=8,
    x=>x.stagePeriods[1].startDate='2026-02-30',
  ]){const source=detail();mutate(source);assert.throws(()=>createHistoryCorrectionBase(source,10));}
  assert.throws(()=>createHistoryCorrectionBase(detail(),99));
  const base=createHistoryCorrectionBase(detail(),10);
  for(const mutate of [
    x=>x.streamerId=8,x=>x.expectedRevision=4,x=>x.cooperationId=99,
    x=>x.stages[1].stagePeriodId=99,x=>x.stages.pop(),x=>x.stages.push({...x.stages[1]}),
    x=>x.cooperation.name='旧名字',x=>x.stages[1].cooperationId=99,
  ]){const edit=structuredClone(base);edit.stages[1].stage='full_time';mutate(edit);assert.throws(()=>buildHistoryCorrectionCommand(base,edit,'不得换目标'));}
});

test('patch validation refuses empty or malformed patches and canonicalizes ordering',async()=>{
  const {lifecyclePayload}=await load('lifecycle-client');
  for(const patch of [
    {cooperationId:0},{cooperationChanges:{}},{cooperationChanges:null},{stageChanges:[]},
    {stageChanges:{}},{stageChanges:[{stagePeriodId:21,changes:{}}]},
    {stageChanges:[{stagePeriodId:21,changes:{stage:'full_time'}},{stagePeriodId:21,changes:{stage:'trialing'}}]},
    {stageChanges:[{stagePeriodId:21,changes:{streamerId:8}}]},
    {stageChanges:[{stagePeriodId:21,changes:{stage:null}}]},
    {stageChanges:[{stagePeriodId:21,changes:{legacyUnverified:true}}]},
    {cooperationChanges:{startDate:null}},{cooperationChanges:{startDate:'0000-01-01'}},
    {cooperationChanges:{endDate:'2026-02-30'}},{cooperationChanges:{state:'archived'}},
    {cooperationChanges:{endType:'fired'}},
  ])assert.throws(()=>lifecyclePayload({...command(),...patch}));
  const unordered={...command(),stageChanges:[{stagePeriodId:'21',changes:{state:'open',endDate:null}},
    {stagePeriodId:20,changes:{endDate:'2026-09-11'}}]};
  const body=lifecyclePayload(unordered);
  assert.deepEqual(body.stageChanges.map(x=>x.stagePeriodId),[20,21]);
  assert.deepEqual(lifecyclePayload(body),body);
  assert.deepEqual(Object.keys(body.stageChanges[1].changes),['endDate','state']);
});

test('explicit history reopen keeps the episode ID and uses null only for fields the user clears',async()=>{
  const {createHistoryCorrectionBase,buildHistoryCorrectionCommand}=await load('history-correction');
  const source=detail();source.streamer.isActive=false;source.currentCooperationId=null;
  Object.assign(source.cooperationPeriods[0],{state:'closed',endDate:'2026-09-20',endType:'cooperation_ended'});
  Object.assign(source.stagePeriods[1],{state:'closed',endDate:'2026-09-20'});
  const base=createHistoryCorrectionBase(source,10),edit=structuredClone(base);
  Object.assign(edit.cooperation,{state:'open',endDate:null,endType:null});
  Object.assign(edit.stages[1],{state:'open',endDate:null});
  const body=buildHistoryCorrectionCommand(base,edit,'更正误结束');
  assert.deepEqual(body.cooperationChanges,{endDate:null,endType:null,state:'open'});
  assert.deepEqual(body.stageChanges,[{stagePeriodId:21,changes:{endDate:null,state:'open'}}]);
  const result=domain(source,body);
  assert.equal(result.after.cooperationPeriods[0].id,10);assert.equal(result.projection.isActive,true);
  assert.equal(result.after.stagePeriods[0].endDate,'2026-09-10');
});

test('history writer restores nested patches over real local HTTP, verifies employee and reads current state after receipt',async()=>{
  const express=require('express');
  const {createLifecycleWriter}=await load('lifecycle-client');
  const {createRequestStore}=await load('create-request-storage');
  const {createEmployeeFetch}=await import(pathToFileURL(path.resolve(__dirname,'../frontend/dashboard/src/auth/employeeFetch.js')).href);
  const app=express();app.use(express.json());
  let state=detail(),owner='8',posts=0,writes=0,reads=0,lose=true,failRead=false;
  const receipts=new Map(),requests=[],csrf='c'.repeat(43);
  app.get('/api/auth/me',(req,res)=>res.json({data:{user:{id:owner},expiresAt:Date.now()+600000,csrfToken:csrf}}));
  app.get('/api/schedules/streamers/:id',(req,res)=>{
    reads++;if(failRead){failRead=false;return res.status(503).json({error:'read interrupted'});}
    if(req.params.id!=='7')return res.status(404).json({error:'wrong target'});
    res.json({data:state});
  });
  app.post('/api/schedules/streamers/:id/lifecycle',(req,res)=>{
    posts++;requests.push(structuredClone(req.body));
    if(req.get('X-CSRF-Token')!==csrf||owner!=='8')return res.status(403).json({error:'forbidden'});
    try{
      const normalized=normalizeStreamerTransitionCommand(req.params.id,req.body);
      let entry=receipts.get(normalized.requestId);
      if(entry){
        assert.deepEqual(req.body,entry.body);
        return res.json({data:{...entry.receipt,operation:{...entry.receipt.operation,replayed:true}}});
      }
      if(normalized.expectedRevision!==state.streamer.revision)return res.status(409).json({error:'revision conflict',code:'REVISION_CONFLICT'});
      // Real domain plan before updating the controlled in-memory fixture, not a SQL acceptance.
      const plan=planStreamerHistoryCorrection({...state,streamer:{...state.streamer,is_active:state.streamer.isActive,
        cooperation_status:state.streamer.cooperationStatus,started_on:'2026-09-01',trial_started_on:'2026-09-01'}},normalized);
      state={...state,cooperationPeriods:plan.after.cooperationPeriods,stagePeriods:plan.after.stagePeriods,
        streamer:{...state.streamer,...(plan.projection?{isActive:plan.projection.isActive,cooperationStatus:plan.projection.cooperationStatus}:{}),
          revision:state.streamer.revision+1}};
      writes++;
      const receipt={streamer:{id:7,revision:state.streamer.revision},
        operation:{operationId:normalized.requestId,resultRevision:state.streamer.revision,replayed:false}};
      receipts.set(normalized.requestId,{body:structuredClone(req.body),receipt});
      if(lose){lose=false;return res.status(503).json({error:'commit response interrupted'});}
      return res.json({data:receipt});
    }catch(error){return res.status(error.status||500).json({error:error.message,code:error.code});}
  });
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    const employeeFetch=createEmployeeFetch({enabled:()=>true,origin:()=>origin,
      fetchImpl:(url,options)=>fetch(new URL(url,origin),options)});
    const request=async(url,options)=>{
      const response=await employeeFetch(url,options),data=await response.json();
      if(!response.ok)throw Object.assign(Error(data.error),{status:response.status,code:data.code});
      return data;
    };
    const api={get:url=>request(url),post:(url,body,options)=>request(url,{...options,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})};
    const storage=memory(),store=()=>createRequestStore(storage,'8','lifecycle');
    let ids=0;
    const options=()=>({requestStore:store(),expectedEmployeeId:'8',newId:()=>{ids++;return ids===1?requestId:require('node:crypto').randomUUID();},
      beforeComplete:async()=>{if(owner!=='8')throw Error('owner changed');}});
    const writer=()=>createLifecycleWriter(api,options());
    let client=writer();
    await assert.rejects(client.submit(command()),/commit response interrupted/);
    assert.equal(writes,1);assert.equal(posts,1);assert.equal(state.streamer.cooperationStatus,'full_time');
    assert.equal(Object.hasOwn(requests[0],'cooperationChanges'),false);
    const original=JSON.stringify(store().read().body);
    client.pending().body.stageChanges[0].changes.stage='trialing';
    client=writer();assert.equal(posts,1);assert.equal(reads,0);
    await assert.rejects(client.submit({...command(),stageChanges:[{stagePeriodId:20,changes:{stage:'full_time'}}]}),/原生命周期/);
    owner='9';await assert.rejects(client.submit(command()),/原创建请求不一致/);
    assert.equal(posts,1);assert.equal(JSON.stringify(store().read().body),original);
    assert.equal(createRequestStore(storage,'9','lifecycle').read(),null);
    owner='8';state.streamer={...state.streamer,name:'后来改的姓名',notes:'后来改的备注',productIds:[2],revision:9};
    failRead=true;await assert.rejects(client.submit(command()),/read interrupted/);
    assert.equal(writes,1);assert.equal(posts,2);assert.equal(client.pending().confirmed,true);
    assert.deepEqual(requests[0],requests[1]);
    client=writer();assert.equal(posts,2);
    owner='9';await assert.rejects(client.submit(command()),/owner changed/);
    assert.ok(store().read());assert.equal(posts,2);
    owner='8';const current=await client.submit(command());
    assert.equal(current.streamer.revision,9);assert.equal(current.streamer.name,'后来改的姓名');
    assert.deepEqual(current.streamer.productIds,[2]);assert.equal(posts,2);assert.equal(writes,1);assert.equal(ids,1);
    assert.equal(store().read(),null);

    const rejectBefore=structuredClone(state);
    await assert.rejects(writer().submit({...command(),expectedRevision:8}),/revision conflict/);
    assert.equal(store().read(),null);assert.deepEqual(state,rejectBefore);
    await assert.rejects(writer().submit({...command(),expectedRevision:9,stageChanges:[{stagePeriodId:99,changes:{stage:'part_time'}}]}),
      error=>error.code==='STREAMER_PERIOD_CONFLICT');
    assert.deepEqual(state,rejectBefore);assert.equal(writes,1);assert.equal(store().read(),null);
  }finally{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});

test('corrupt nested history backup stops recovery and retains evidence instead of auto-posting',async()=>{
  const {createLifecycleWriter,lifecyclePayload}=await load('lifecycle-client');
  const {createRequestStore}=await load('create-request-storage');
  for(const mutate of [
    x=>x.stageChanges[0].changes.cooperationId=99,
    x=>x.stageChanges.push({...x.stageChanges[0]}),
    x=>x.cooperationChanges={},
  ]){
    const store=createRequestStore(memory(),'8','lifecycle');
    const body={...lifecyclePayload(command()),requestId};mutate(body);store.begin(body);
    let posts=0;
    assert.throws(()=>createLifecycleWriter({post:async()=>{posts++;}},{requestStore:store}),/备份/);
    assert.equal(posts,0);assert.deepEqual(store.read().body,body);
  }
});
