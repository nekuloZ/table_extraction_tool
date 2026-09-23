const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeStreamerTransitionCommand,planStreamerTransition}=require('../src/domain/streamer-lifecycle');
const input=(changes={})=>({action:'change_stage',expectedRevision:2,
  requestId:'ABCDEF01-1234-5678-9012-123456789ABC',reason:' 转兼职 ',
  cooperationId:10,stage:'part_time',effectiveDate:'2026-09-10',...changes});
const snapshot=()=>({streamer:{id:7,is_active:true,cooperation_status:'trialing'},
  cooperationPeriods:[{id:10,streamerId:7,state:'open',startDate:'2026-09-01',endDate:null}],
  stagePeriods:[{id:20,cooperationId:10,streamerId:7,state:'open',stage:'trialing',startDate:'2026-09-01',endDate:null}]});
const resume=(changes={})=>({action:'resume_cooperation',expectedRevision:2,requestId:input().requestId,
  reason:'再次合作',stage:'full_time',startDate:'2026-09-20',productIds:[2,1],...changes});
function closed() {
  const result=snapshot();result.streamer.is_active=false;
  for(const row of [...result.cooperationPeriods,...result.stagePeriods])Object.assign(row,{state:'closed',endDate:'2026-09-10'});
  return result;
}
const run=(state,command)=>planStreamerTransition(state,normalizeStreamerTransitionCommand(7,command));
test('transition canonicalizes IDs, UUID and reason without changing input',()=>{
  const value=input({cooperationId:'10',expectedRevision:'2'});const before=structuredClone(value);
  assert.deepEqual(normalizeStreamerTransitionCommand('7',value),{...value,streamerId:7,cooperationId:10,
    expectedRevision:2,reason:'转兼职',requestId:value.requestId.toLowerCase()});
  assert.deepEqual(value,before);
  assert.deepEqual(normalizeStreamerTransitionCommand(7,resume()).productIds,[1,2]);
});
test('stage change closes previous day and never mutates the original snapshot',()=>{
  const state=snapshot();const before=structuredClone(state);
  assert.deepEqual(run(state,input()),{cooperationId:10,previousStageId:20,previousEndDate:'2026-09-09',
    startDate:'2026-09-10',cooperationStartDate:'2026-09-01',stage:'part_time'});
  assert.deepEqual(state,before);
});
test('previous day handles leap day and year boundary as business dates',()=>{
  const state=snapshot();state.cooperationPeriods[0].startDate='2023-01-01';state.stagePeriods[0].startDate='2023-01-01';
  assert.equal(run(state,input({effectiveDate:'2024-03-01'})).previousEndDate,'2024-02-29');
  assert.equal(run(state,input({effectiveDate:'2024-01-01'})).previousEndDate,'2023-12-31');
});
for(const [label,overrides] of [['same day',{effectiveDate:'2026-09-01'}],['earlier day',{effectiveDate:'2026-08-31'}],
  ['same stage',{stage:'trialing'}],['foreign cooperation',{cooperationId:99}]]) {
  test(`stage rejects ${label}`,()=>assert.throws(()=>run(snapshot(),input(overrides)),{code:'STREAMER_PERIOD_CONFLICT'}));
}
test('unknown active legacy history cannot be silently closed or assigned a start date',()=>{
  const state=snapshot();for(const row of [...state.cooperationPeriods,...state.stagePeriods])Object.assign(row,{legacyUnverified:true,startDate:null});
  assert.throws(()=>run(state,input()),{code:'STREAMER_HISTORY_INCOMPLETE'});
  assert.equal(state.cooperationPeriods[0].startDate,null);
});
test('change on archived cooperation is rejected',()=>assert.throws(()=>run(closed(),input()),{code:'STREAMER_PERIOD_CONFLICT'}));
test('resume starts a new period and preserves all old closed dates',()=>{
  const state=closed(),before=structuredClone(state);
  assert.deepEqual(run(state,resume()),{startDate:'2026-09-20',stage:'full_time',productIds:[1,2]});
  assert.deepEqual(state,before);
});
test('unknown closed legacy dates remain unknown while explicit resume can proceed',()=>{
  const state=closed();for(const row of [...state.cooperationPeriods,...state.stagePeriods])Object.assign(row,{legacyUnverified:true,startDate:null,endDate:null});
  state.stagePeriods[0].stage=null;
  const before=structuredClone(state);assert.equal(run(state,resume()).startDate,'2026-09-20');assert.deepEqual(state,before);
});
test('resume rejects same last day, earlier dates, and another open cooperation',()=>{
  for(const startDate of ['2026-09-10','2026-09-09'])assert.throws(()=>run(closed(),resume({startDate})),{code:'STREAMER_PERIOD_CONFLICT'});
  assert.throws(()=>run(snapshot(),resume()),{code:'STREAMER_PERIOD_CONFLICT'});
  const state=snapshot();state.streamer.is_active=false;
  assert.throws(()=>run(state,resume()),{code:'STREAMER_PERIOD_CONFLICT'});
});
test('resume does not invent missing cooperation history',()=>{
  const state={streamer:{id:7,is_active:false},cooperationPeriods:[],stagePeriods:[]};
  assert.throws(()=>run(state,resume()),{code:'STREAMER_HISTORY_INCOMPLETE'});
});
for(const [label,override] of [['missing reason',{reason:''}],['missing revision',{expectedRevision:undefined}],
  ['invalid revision',{expectedRevision:0}],['missing UUID',{requestId:undefined}],
  ['unsupported action',{action:'unknown_action'}],['legacy stage',{stage:'trial_converted_full_time'}],
  ['extra profile field',{name:'覆盖别人名字'}],['actor',{actor:{id:1}}],
  ['invalid date',{effectiveDate:'2026-02-29'}],['missing target',{cooperationId:undefined}]]) {
  test(`command rejects ${label}`,()=>assert.throws(()=>normalizeStreamerTransitionCommand(7,input(override)),{code:'STREAMER_INPUT_INVALID'}));
}
test('resume requires explicit unique valid products and ignores no extra lifecycle fields',()=>{
  for(const command of [resume({productIds:[]}),resume({productIds:[1,'1']}),resume({cooperationId:10})]) {
    assert.throws(()=>normalizeStreamerTransitionCommand(7,command),{code:'STREAMER_INPUT_INVALID'});
  }
});

const {planStreamerUndoArchive}=require('../src/domain/streamer-lifecycle');
const endOperationId='aaaaaaaa-1234-5678-9012-123456789abc';
const undoInput=(extra={})=>({action:'undo_archive',targetOperationId:endOperationId,
  expectedRevision:3,requestId:input().requestId,reason:'误归档撤销',...extra});
function undoFixture({rejected=false}={}) {
  const before=snapshot();Object.assign(before.streamer,{revision:1,started_on:'2026-09-01',
    trial_started_on:'2026-09-01',name:'原名字',notes:'原备注'});
  before.cooperationPeriods[0].endType=null;
  const after=structuredClone(before);Object.assign(after.streamer,{revision:2,is_active:false,
    cooperation_status:rejected?'trial_abandoned':'trialing'});
  for(const row of [...after.cooperationPeriods,...after.stagePeriods])Object.assign(row,{state:'closed',endDate:'2026-09-10'});
  after.cooperationPeriods[0].endType=rejected?'trial_abandoned':'cooperation_ended';
  const operation={operationId:endOperationId,streamerId:7,action:'end_cooperation',beforeRevision:1,afterRevision:2,
    requestPayload:{streamerId:7,action:'end_cooperation',cooperationId:10,endDate:'2026-09-10',
      endType:after.cooperationPeriods[0].endType,expectedRevision:1,requestId:endOperationId,reason:'结束'},before,after};
  const current=structuredClone(after);Object.assign(current.streamer,{revision:3,name:'后来名字',notes:'后来备注'});
  return {current,operation};
}
const undoPlan=fixture=>planStreamerUndoArchive(fixture.current,normalizeStreamerTransitionCommand(7,undoInput()),fixture.operation);
test('undo canonicalizes target UUID and requires explicit reason/version/target only',()=>{
  assert.equal(normalizeStreamerTransitionCommand('7',undoInput({targetOperationId:endOperationId.toUpperCase()})).targetOperationId,endOperationId);
  for(const extra of [{targetOperationId:undefined},{targetOperationId:'bad'},{reason:''},{expectedRevision:0},
    {stage:'full_time'},{isActive:true},{name:'不应回写'},{productIds:[1]}]) {
    assert.throws(()=>normalizeStreamerTransitionCommand(7,undoInput(extra)),{code:'STREAMER_INPUT_INVALID'});
  }
});
test('undo restores only end fields of the same IDs and leaves input/basic profile unchanged',()=>{
  const fixture=undoFixture(),copy=structuredClone(fixture);
  assert.deepEqual(undoPlan(fixture),{cooperationId:10,stagePeriodId:20,cooperationState:'open',
    cooperationEndDate:null,endType:null,stageState:'open',stageEndDate:null,cooperationStatus:'trialing'});
  assert.deepEqual(fixture,copy);
  assert.equal(undoPlan(undoFixture({rejected:true})).cooperationStatus,'trialing');
});
for(const [name,change] of [
  ['no audit',f=>{f.operation=null;}],
  ['wrong target',f=>{f.operation.operationId='bbbbbbbb-1234-5678-9012-123456789abc';}],
  ['other streamer',f=>{f.operation.streamerId=8;}],
  ['later lifecycle',f=>{f.operation.action='correct_history';}],
  ['already active',f=>{f.current.streamer.is_active=true;}],
  ['missing before',f=>{f.operation.before=null;}],
  ['missing after',f=>{f.operation.after=null;}],
  ['missing original end type',f=>{delete f.operation.before.cooperationPeriods[0].endType;}],
  ['missing projection date',f=>{delete f.operation.before.streamer.started_on;}],
  ['wrong revision evidence',f=>{f.operation.beforeRevision=0;}],
  ['current period altered',f=>{f.current.stagePeriods[0].endDate='2026-09-09';}],
  ['current stage altered',f=>{f.current.stagePeriods[0].stage='part_time';}],
  ['current projection altered',f=>{f.current.streamer.started_on='2026-08-01';}],
  ['archive after snapshot inconsistent',f=>{f.operation.after.cooperationPeriods[0].endType='trial_abandoned';}],
  ['foreign source period',f=>{f.operation.before.stagePeriods[0].streamerId=8;}],
  ['unverified original period',f=>{f.operation.before.stagePeriods[0].legacyUnverified=true;}]
]) {
  test(`undo refuses ${name} without guessing`,()=>{const fixture=undoFixture();change(fixture);
    assert.throws(()=>undoPlan(fixture),{code:'STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'});});
}
