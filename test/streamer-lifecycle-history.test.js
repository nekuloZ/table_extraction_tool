const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeStreamerTransitionCommand,planStreamerHistoryCorrection}=require('../src/domain/streamer-lifecycle');
const uuid='ce7976de-0804-482c-91cb-51ed6c9b7ab3';
const snapshot=()=>({streamer:{id:7,is_active:true,cooperation_status:'part_time',started_on:'2026-09-01',
  trial_started_on:'2026-09-01',name:'当前姓名',notes:'最新备注'},
  cooperationPeriods:[{id:10,streamerId:7,startDate:'2026-09-01',endDate:null,state:'open',legacyUnverified:false,endType:null}],
  stagePeriods:[{id:20,streamerId:7,cooperationId:10,stage:'trialing',startDate:'2026-09-01',endDate:'2026-09-10',state:'closed',legacyUnverified:false},
    {id:21,streamerId:7,cooperationId:10,stage:'part_time',startDate:'2026-09-11',endDate:null,state:'open',legacyUnverified:false}]});
const request=extra=>({action:'correct_history',expectedRevision:3,requestId:uuid,reason:' 核对后更正 ',cooperationId:10,
  stageChanges:[{stagePeriodId:21,changes:{stage:'full_time'}}],...extra});
const plan=(data,extra)=>planStreamerHistoryCorrection(data,normalizeStreamerTransitionCommand(7,request(extra)));
const reject=(data,extra,code,reason)=>assert.throws(()=>plan(data,extra),error=>error.code===code && (!reason||error.details.reason===reason));

test('history normalizes explicit targets and ordered patches without changing caller input',()=>{
  const input=request({requestId:uuid.toUpperCase(),cooperationId:'10',stageChanges:[
    {stagePeriodId:'21',changes:{startDate:'2026-09-12'}},{stagePeriodId:20,changes:{endDate:'2026-09-11'}}]});
  const original=structuredClone(input),result=normalizeStreamerTransitionCommand('7',input);
  assert.deepEqual(input,original);assert.equal(result.requestId,uuid);assert.equal(result.reason,'核对后更正');
  assert.equal(result.cooperationId,10);assert.deepEqual(result.stageChanges.map(x=>x.stagePeriodId),[20,21]);
  assert.deepEqual(result.cooperationChanges,{});
});
for(const [name,extra] of [
  ['basic profile',{name:'旧名字'}],['products',{productIds:[1]}],['projection',{isActive:false}],
  ['missing reason',{reason:''}],['missing revision',{expectedRevision:null}],['missing request',{requestId:''}],
  ['missing target',{cooperationId:null}],['no patches',{stageChanges:[]}],['empty parent',{cooperationChanges:{}}],
  ['null parent',{cooperationChanges:null}],['nonarray stages',{stageChanges:{}}],
  ['duplicate stage',{stageChanges:[{stagePeriodId:21,changes:{stage:'full_time'}},{stagePeriodId:21,changes:{stage:'trialing'}}]}],
  ['foreign identity field',{cooperationChanges:{streamerId:9}}],['nested reassignment',{stageChanges:[{stagePeriodId:21,changes:{cooperationId:9}}]}],
  ['empty stage',{stageChanges:[{stagePeriodId:21,changes:{}}]}],['no stage target',{stageChanges:[{changes:{stage:'trialing'}}]}],
  ['invalid date',{cooperationChanges:{startDate:'2026-02-30'}}],['erase start',{cooperationChanges:{startDate:null}}],
  ['weaken verification',{cooperationChanges:{legacyUnverified:true}}],['invalid state',{cooperationChanges:{state:'archived'}}],
  ['invalid end type',{cooperationChanges:{endType:'fired'}}],['erase stage',{stageChanges:[{stagePeriodId:21,changes:{stage:null}}]}],
])test(`history rejects input ${name}`,()=>assert.throws(()=>normalizeStreamerTransitionCommand(7,request(extra)),{code:'STREAMER_INPUT_INVALID'}));

test('same-day stage correction retains period IDs and only recomputes latest projection',()=>{
  const data=snapshot(),original=structuredClone(data),result=plan(data);
  assert.deepEqual(data,original);assert.equal(result.cooperation,null);assert.equal(result.stages.length,1);
  assert.equal(result.stages[0].id,21);assert.equal(result.projection.cooperationStatus,'full_time');
  assert.equal(result.projection.startedOn,'2026-09-01');assert.equal(result.projection.trialStartedOn,'2026-09-01');
  assert.equal(Object.hasOwn(result.projection,'name'),false);assert.equal(result.after.streamer.name,'当前姓名');
});
test('adjacent stage boundary edits are atomic explicit patches, not inferred neighbor changes',()=>{
  const data=snapshot();
  reject(data,{stageChanges:[{stagePeriodId:21,changes:{startDate:'2026-09-10'}}]},'STREAMER_PERIOD_CONFLICT','overlap');
  reject(data,{stageChanges:[{stagePeriodId:21,changes:{startDate:'2026-09-12'}}]},'STREAMER_PERIOD_CONFLICT','stage_gap');
  const result=plan(data,{stageChanges:[{stagePeriodId:20,changes:{endDate:'2026-09-11'}},{stagePeriodId:21,changes:{startDate:'2026-09-12'}}]});
  assert.equal(result.stages.length,2);assert.equal(result.after.stagePeriods[1].startDate,'2026-09-12');
});
test('parent start correction requires matching first stage, not auto-expansion',()=>{
  reject(snapshot(),{cooperationChanges:{startDate:'2026-08-31'},stageChanges:[]},'STREAMER_PERIOD_CONFLICT','stage_coverage');
  const result=plan(snapshot(),{cooperationChanges:{startDate:'2026-08-31'},stageChanges:[{stagePeriodId:20,changes:{startDate:'2026-08-31'}}]});
  assert.equal(result.projection.startedOn,'2026-08-31');assert.equal(result.projection.trialStartedOn,'2026-08-31');
});
test('correcting trial label does not preserve a fabricated trial date',()=>{
  const result=plan(snapshot(),{stageChanges:[{stagePeriodId:20,changes:{stage:'part_time'}}]});
  assert.equal(result.projection.trialStartedOn,null);assert.equal(result.projection.cooperationStatus,'part_time');
});
for(const [name,mutate,extra,code,reason] of [
  ['foreign profile',x=>x.streamer.id=8,{},'STREAMER_PERIOD_CONFLICT','foreign_streamer'],
  ['foreign parent',()=>{},{cooperationId:99},'STREAMER_PERIOD_CONFLICT','foreign_cooperation'],
  ['foreign stage',()=>{},{stageChanges:[{stagePeriodId:99,changes:{stage:'trialing'}}]},'STREAMER_PERIOD_CONFLICT','foreign_stage'],
  ['no actual changes',()=>{},{stageChanges:[{stagePeriodId:21,changes:{stage:'part_time'}}]},'STREAMER_INPUT_INVALID','unchanged_history'],
  ['open end type',()=>{},{cooperationChanges:{endType:'cooperation_ended'}},'STREAMER_PERIOD_CONFLICT','invalid_end_type'],
  ['close without stages',()=>{},{cooperationChanges:{state:'closed',endDate:'2026-09-20',endType:'cooperation_ended'},stageChanges:[]},'STREAMER_PERIOD_CONFLICT','outside_cooperation'],
  ['stage outside parent',()=>{},{stageChanges:[{stagePeriodId:20,changes:{startDate:'2026-08-31'}}]},'STREAMER_PERIOD_CONFLICT','outside_cooperation'],
])test(`history refuses ${name}`,()=>{const data=snapshot();mutate(data);reject(data,extra,code,reason);});

const close=()=>{const data=snapshot();data.streamer.is_active=false;
  Object.assign(data.cooperationPeriods[0],{state:'closed',endDate:'2026-09-20',endType:'cooperation_ended'});
  Object.assign(data.stagePeriods[1],{state:'closed',endDate:'2026-09-20'});return data;};
test('closed end correction requests actual-sheet check and keeps the archive status',()=>{
  const result=plan(close(),{cooperationChanges:{endDate:'2026-09-21'},stageChanges:[{stagePeriodId:21,changes:{endDate:'2026-09-21'}}]});
  assert.equal(result.checkEnd,true);assert.equal(result.projection.isActive,false);
});
test('explicit history reopen restores same episode without pretending to replay an archive audit',()=>{
  const result=plan(close(),{cooperationChanges:{state:'open',endDate:null,endType:null},
    stageChanges:[{stagePeriodId:21,changes:{state:'open',endDate:null}}]});
  assert.equal(result.projection.isActive,true);assert.equal(result.after.cooperationPeriods[0].id,10);
  assert.equal(result.checkEnd,false);
});
test('trial rejection cannot be attached to a nontrial last stage',()=>{
  reject(close(),{cooperationChanges:{endType:'trial_abandoned'},stageChanges:[]},'STREAMER_PERIOD_CONFLICT','not_trial_stage');
});
test('earlier history correction leaves later episodes and current projection untouched',()=>{
  const data=close();data.streamer={...data.streamer,is_active:true,started_on:'2026-10-01',trial_started_on:null};
  data.cooperationPeriods.push({...data.cooperationPeriods[0],id:11,state:'open',startDate:'2026-10-01',endDate:null,endType:null});
  data.stagePeriods.push({...data.stagePeriods[1],id:22,cooperationId:11,state:'open',startDate:'2026-10-01',endDate:null});
  const original=structuredClone(data),result=plan(data,{stageChanges:[{stagePeriodId:20,changes:{stage:'full_time'}}]});
  assert.equal(result.projection,null);assert.deepEqual(result.after.cooperationPeriods[1],original.cooperationPeriods[1]);
  assert.deepEqual(result.after.stagePeriods[2],original.stagePeriods[2]);assert.deepEqual(data,original);
  reject(data,{stageChanges:[{stagePeriodId:22,changes:{stage:'trialing'}}]},'STREAMER_PERIOD_CONFLICT','foreign_stage');
});
test('cannot reopen earlier episode even when the later episode is also closed',()=>{
  const data=close();data.cooperationPeriods.push({...data.cooperationPeriods[0],id:11,startDate:'2026-10-01',endDate:'2026-10-02'});
  data.stagePeriods.push({...data.stagePeriods[1],id:22,cooperationId:11,startDate:'2026-10-01',endDate:'2026-10-02'});
  reject(data,{cooperationChanges:{state:'open',endDate:null,endType:null},stageChanges:[{stagePeriodId:21,changes:{state:'open',endDate:null}}]},'STREAMER_PERIOD_CONFLICT');
});
test('explicit legacy date verification is possible without guessing or importing old profiles',()=>{
  const data=close();data.cooperationPeriods[0]={...data.cooperationPeriods[0],startDate:null,endDate:null,endType:null,legacyUnverified:true};
  data.stagePeriods=[{...data.stagePeriods[0],startDate:null,endDate:null,stage:null,legacyUnverified:true}];
  const partial=plan(data,{cooperationChanges:{startDate:'2026-09-01'},stageChanges:[]});
  assert.equal(partial.after.cooperationPeriods[0].legacyUnverified,true);assert.equal(partial.after.stagePeriods[0].stage,null);
  const verified=plan(data,{cooperationChanges:{startDate:'2026-09-01',endDate:'2026-09-20',endType:'cooperation_ended',legacyUnverified:false},
    stageChanges:[{stagePeriodId:20,changes:{startDate:'2026-09-01',endDate:'2026-09-20',stage:'part_time',legacyUnverified:false}}]});
  assert.equal(verified.checkEnd,true);assert.equal(verified.after.stagePeriods[0].legacyUnverified,false);
  reject(data,{cooperationChanges:{state:'open',endDate:null},stageChanges:[{stagePeriodId:20,changes:{state:'open',endDate:null}}]},
    'STREAMER_HISTORY_INCOMPLETE','unverified_state_change');
});
test('old cooperation cannot move beyond a later closed episode even without overlapping dates',()=>{
  const data=close();data.cooperationPeriods.push({...data.cooperationPeriods[0],id:11,startDate:'2026-10-01',endDate:'2026-10-02'});
  data.stagePeriods.push({...data.stagePeriods[1],id:22,cooperationId:11,startDate:'2026-10-01',endDate:'2026-10-02'});
  reject(data,{cooperationChanges:{startDate:'2026-11-01',endDate:'2026-11-20'},stageChanges:[
    {stagePeriodId:20,changes:{startDate:'2026-11-01',endDate:'2026-11-10'}},
    {stagePeriodId:21,changes:{startDate:'2026-11-11',endDate:'2026-11-20'}}]},'STREAMER_PERIOD_CONFLICT','cooperation_order');
});
