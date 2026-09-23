const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeStreamerTransitionCommand:normalize,normalizeStreamerEndPreview:preview,
  planStreamerTransition:plan,inspectStreamerEndEvidence:inspect}=require('../src/domain/streamer-lifecycle');
const input=(extra={})=>({action:'end_cooperation',cooperationId:10,endDate:'2026-09-10',
  endType:'cooperation_ended',expectedRevision:1,requestId:'ABCDEF01-1234-5678-9012-123456789ABC',reason:' 结束合作 ',...extra});
const state=()=>({streamer:{id:7,is_active:true,cooperation_status:'trialing'},
  cooperationPeriods:[{id:10,streamerId:7,state:'open',startDate:'2026-09-01',endDate:null}],
  stagePeriods:[{id:20,cooperationId:10,streamerId:7,state:'open',stage:'trialing',startDate:'2026-09-01',endDate:null}]});
const run=(snapshot,extra={})=>plan(snapshot,normalize(7,input(extra)));
const evidence=(snapshot,records)=>inspect(snapshot,{cooperationId:10,endDate:'2026-09-10'},records);

test('end canonicalizes IDs and request without accepting a new stage or overwriting input',()=>{
  const value=input({expectedRevision:'1',cooperationId:'10'}),before=structuredClone(value);
  assert.deepEqual(normalize('7',value),{...value,streamerId:7,expectedRevision:1,cooperationId:10,
    requestId:value.requestId.toLowerCase(),reason:'结束合作'});
  assert.deepEqual(value,before);
});
for(const [label,extra] of [['date missing',{endDate:undefined}],['invalid date',{endDate:'2026-02-29'}],
  ['end type missing',{endType:undefined}],['unknown end type',{endType:'delete'}],['reason missing',{reason:''}],
  ['cooperation missing',{cooperationId:undefined}],['revision missing',{expectedRevision:undefined}],
  ['UUID missing',{requestId:undefined}],['stage change',{stage:'full_time'}],['fake actor',{actor:{id:1}}]]) {
  test(`end rejects ${label}`,()=>assert.throws(()=>normalize(7,input(extra)),{code:'STREAMER_INPUT_INVALID'}));
}
test('end may include the first day; closes current stage without modifying dates itself',()=>{
  const snapshot=state(),before=structuredClone(snapshot);
  assert.deepEqual(run(snapshot,{endDate:'2026-09-01'}),{cooperationId:10,previousStageId:20,
    endDate:'2026-09-01',endType:'cooperation_ended',stage:'trialing'});
  assert.deepEqual(snapshot,before);
});
test('end cannot precede the current stage or target another cooperation',()=>{
  const snapshot=state();snapshot.stagePeriods[0].startDate='2026-09-05';
  assert.throws(()=>run(snapshot,{endDate:'2026-09-04'}),{code:'STREAMER_PERIOD_CONFLICT'});
  assert.throws(()=>run(snapshot,{cooperationId:11}),{code:'STREAMER_PERIOD_CONFLICT'});
});
test('trial rejection is a separate end type limited to current trial stage',()=>{
  assert.equal(run(state(),{endType:'trial_abandoned'}).endType,'trial_abandoned');
  const snapshot=state();snapshot.stagePeriods[0].stage='part_time';
  assert.throws(()=>run(snapshot,{endType:'trial_abandoned'}),{code:'STREAMER_PERIOD_CONFLICT'});
});
test('archived or unverified current cooperation cannot be silently ended',()=>{
  const snapshot=state();snapshot.streamer.is_active=false;
  assert.throws(()=>run(snapshot),{code:'STREAMER_PERIOD_CONFLICT'});
  snapshot.streamer.is_active=true;snapshot.cooperationPeriods[0].legacyUnverified=true;
  snapshot.cooperationPeriods[0].startDate=null;snapshot.stagePeriods[0].legacyUnverified=true;
  assert.throws(()=>run(snapshot),{code:'STREAMER_HISTORY_INCOMPLETE'});
});
test('preview accepts only target and date, and reuses current-period validation',()=>{
  const value=preview('7',{cooperationId:'10',endDate:'2026-09-10'});
  assert.equal(plan(state(),value).endDate,'2026-09-10');
  for(const extra of [{endDate:'2026-02-29'},{cooperationId:0},{expectedRevision:1},{endType:'trial_abandoned'}]) {
    assert.throws(()=>preview(7,{cooperationId:10,endDate:'2026-09-10',...extra}),{code:'STREAMER_INPUT_INVALID'});
  }
});
test('actual start date, not end date, determines conflict; same source is not duplicated',()=>{
  const records=[{liveSheetId:1,startDate:'2026-09-10',endDate:'2026-09-11'},
    {liveSheetId:2,startDate:'2026-09-11'},{liveSheetId:2,startDate:'2026-09-11'}];
  const before=structuredClone(records),result=evidence(state(),records);
  assert.deepEqual(result.conflicts.map(r=>r.liveSheetId),[2]);assert.deepEqual(result.historyIssues,[]);
  assert.deepEqual(records,before);
});
test('missing actual date is a source issue, never invented as zero or no-history success',()=>{
  const result=evidence(state(),[{liveSheetId:1,startDate:null}]);
  assert.deepEqual(result.conflicts,[]);assert.equal(result.historyIssues[0].reason,'missing_actual_start');
});
test('verified later cooperation owns its records; gaps remain conflicts',()=>{
  const snapshot=state();for(const row of [...snapshot.cooperationPeriods,...snapshot.stagePeriods])Object.assign(row,{state:'closed',endDate:'2026-09-10'});
  snapshot.cooperationPeriods.push({id:11,streamerId:7,state:'open',startDate:'2026-09-20',endDate:null});
  snapshot.stagePeriods.push({id:21,cooperationId:11,streamerId:7,state:'open',stage:'full_time',startDate:'2026-09-20',endDate:null});
  assert.deepEqual(evidence(snapshot,[{liveSheetId:1,startDate:'2026-09-19'},{liveSheetId:2,startDate:'2026-09-20'}]).conflicts.map(r=>r.liveSheetId),[1]);
});
test('unknown old closed history cannot hide a conflict in the known current open cooperation',()=>{
  const snapshot=state();snapshot.cooperationPeriods.unshift({id:9,streamerId:7,state:'closed',legacyUnverified:true,startDate:null,endDate:null});
  snapshot.stagePeriods.unshift({id:19,cooperationId:9,streamerId:7,state:'closed',legacyUnverified:true,stage:null,startDate:null,endDate:null});
  assert.equal(evidence(snapshot,[{liveSheetId:1,startDate:'2026-09-11'}]).conflicts.length,1);
});
test('unverified target assignment remains pending and cannot masquerade as definite conflict',()=>{
  const snapshot=state();for(const row of [...snapshot.cooperationPeriods,...snapshot.stagePeriods])Object.assign(row,{state:'closed',legacyUnverified:true,startDate:null,endDate:null});
  const result=evidence(snapshot,[{liveSheetId:1,startDate:'2026-09-11'}]);
  assert.equal(result.conflicts.length,0);assert.equal(result.historyIssues[0].reason,'unverified_cooperation_assignment');
});
