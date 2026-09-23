const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.resolve(__dirname, '../frontend/dashboard/src/streamers/lib/lifecycle-client.js')).href);
const requestId = '12345678-1234-4123-8123-123456789012';
const input = { streamerId: 7, action: 'end_cooperation', expectedRevision: 3, reason: ' 核实结束 ', cooperationId: 10, endDate: '2026-09-24', endType: 'cooperation_ended' };
const detail = { streamer: { id: 7, revision: 8, name: '当前档案' }, currentCooperationId: null, cooperationPeriods: [], stagePeriods: [], historyIssues: [], lifecycleOperations: [] };

test('lifecycle payload requires explicit dates/reason/period and separates resume from undo', async () => {
  const { lifecyclePayload } = await load();
  assert.equal(lifecyclePayload(input).reason, '核实结束');
  for (const patch of [{ reason: '' }, { endDate: '2026-02-30' }, { cooperationId: null }, { expectedRevision: 0 }, { endType: '' }, { action: 'change_stage' }])
    assert.throws(() => lifecyclePayload({ ...input, ...patch }));
  assert.deepEqual(lifecyclePayload({ ...input, action: 'resume_cooperation', stage: 'part_time', startDate: '2026-09-25', productIds: [2,1,2] }),
    { streamerId: 7, action: 'resume_cooperation', expectedRevision: 3, reason: '核实结束', stage: 'part_time', startDate: '2026-09-25', productIds: [1,2] });
  assert.deepEqual(lifecyclePayload({ ...input, action: 'undo_archive', targetOperationId: requestId }),
    { streamerId: 7, action: 'undo_archive', expectedRevision: 3, reason: '核实结束', targetOperationId: requestId });
});

test('real client target path and HTTP fields use fixed command, latest detail not replay receipt', async () => {
  const { createLifecycleWriter } = await load();
  const calls=[]; let lose=true;
  const writer=createLifecycleWriter({ post:async(...args)=>{calls.push(args); if(lose){lose=false;throw Error('lost');}
    return {data:{streamer:{id:7,revision:4},operation:{operationId:requestId,resultRevision:4,replayed:true}}};},
    get:async path=>{assert.equal(path,'/api/schedules/streamers/7');return {data:detail};} },
    {newId:()=>requestId,expectedEmployeeId:'8'});
  await assert.rejects(writer.submit(input),/lost/);
  await assert.rejects(writer.submit({...input,streamerId:8}),/原生命周期/);
  assert.equal((await writer.submit(input)).streamer.revision,8);
  assert.deepEqual(calls[0],calls[1]); assert.equal(calls[0][0],'/api/schedules/streamers/7/lifecycle');
  assert.deepEqual(calls[0][1],{action:'end_cooperation',expectedRevision:3,reason:'核实结束',cooperationId:10,endDate:'2026-09-24',endType:'cooperation_ended',requestId});
  assert.deepEqual(calls[0][2],{expectedEmployeeId:'8'});
});

test('preview checks exact period/date/version and preserves factual conflicts', async () => {
  const { previewLifecycleEnd }=await load();
  const preview={cooperationId:10,endDate:'2026-09-24',revision:3,conflicts:[{liveSheetId:42,startDate:'2026-09-25'}],historyIssues:[],affectedEntries:[{id:6}]};
  const api={get:async path=>{assert.equal(path,'/api/schedules/streamers/7/archive-preview?cooperationId=10&endDate=2026-09-24');return {data:preview};}};
  assert.deepEqual(await previewLifecycleEnd(api,input),preview);
  for(const patch of [{revision:4},{endDate:'2026-09-25'},{cooperationId:11},{conflicts:null}])
    await assert.rejects(previewLifecycleEnd({get:async()=>({data:{...preview,...patch}})},input),/预览/);
});

test('missing detail or wrong identity retains confirmed receipt and retries GET only', async () => {
  const { createLifecycleWriter,readLifecycleDetail }=await load();
  for(const invalid of [{}, {...detail,streamer:{id:8,revision:3}}, {...detail,historyIssues:null}])
    await assert.rejects(readLifecycleDetail({get:async()=>({data:invalid})},7),/历程/);
  let posts=0,reads=0;
  const writer=createLifecycleWriter({post:async()=>{posts++;return {data:{streamer:{id:7},operation:{operationId:requestId,resultRevision:4,replayed:false}}};},
    get:async()=>({data:++reads===1?{}:detail})},{newId:()=>requestId});
  await assert.rejects(writer.submit(input),/历程/);assert.equal(writer.pending().confirmed,true);
  await writer.submit(input);assert.equal(posts,1);
});

test('stage change uses explicit current period and dates without carrying basic profile fields', async () => {
  const { lifecyclePayload, stageChangeContext, stageChangeError } = await load();
  const current = { ...detail, streamer:{id:7,revision:3,isActive:true},
    currentCooperationId:10,
    cooperationPeriods:[{id:10,streamerId:7,state:'open',startDate:'2026-09-01'}],
    stagePeriods:[{id:11,streamerId:7,cooperationId:10,state:'open',stage:'part_time',startDate:'2026-09-02'}] };
  const context=stageChangeContext(current);
  assert.deepEqual(context,{cooperationId:10,stage:'part_time',startDate:'2026-09-02'});
  const change={...input,action:'change_stage',stage:'full_time',effectiveDate:'2026-09-03',name:'must not send',productIds:[9]};
  const body=lifecyclePayload(change);
  assert.deepEqual(body,{streamerId:7,action:'change_stage',expectedRevision:3,reason:'核实结束',cooperationId:10,stage:'full_time',effectiveDate:'2026-09-03'});
  const { normalizeStreamerTransitionCommand }=require('../src/domain/streamer-lifecycle');
  const {streamerId,...request}=body;
  const normalized=normalizeStreamerTransitionCommand(streamerId,{...request,requestId});
  assert.equal(normalized.effectiveDate,'2026-09-03');
  assert.equal(stageChangeError(change,context),'');
  assert.match(stageChangeError({...change,stage:'part_time'},context),/不同/);
  assert.match(stageChangeError({...change,effectiveDate:'2026-09-02'},context),/历史更正/);
  assert.match(stageChangeError({...change,effectiveDate:'2026-09-01'},context),/历史更正/);
  assert.match(stageChangeError({...change,effectiveDate:'2026-02-30'},context),/日期/);
  for(const patch of [{stage:''},{stage:'trial_abandoned'},{effectiveDate:''},{cooperationId:0}])
    assert.throws(()=>lifecyclePayload({...change,...patch}));
  for(const patch of [{streamer:{id:7,isActive:false}},{stagePeriods:[]},
    {stagePeriods:[{...current.stagePeriods[0],legacyUnverified:true}]},
    {cooperationPeriods:[{...current.cooperationPeriods[0],legacyUnverified:true}]},
    {stagePeriods:[{...current.stagePeriods[0],startDate:null}]},
    {stagePeriods:[{...current.stagePeriods[0],streamerId:8}]},
    {stagePeriods:[...current.stagePeriods,current.stagePeriods[0]]}])
    assert.throws(()=>stageChangeContext({...current,...patch}),/合作历程/);
});
