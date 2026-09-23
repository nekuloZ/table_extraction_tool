const test = require('node:test');
const assert = require('node:assert/strict');
const { lifecycleDate, validateStreamerPeriods } = require('../src/domain/streamer-lifecycle');

const cooperation = (overrides = {}) => ({id:1, streamerId:7, state:'open',
  startDate:'2026-09-01', endDate:null, ...overrides});
const stage = (overrides = {}) => ({...cooperation(), cooperationId:1, stage:'trialing', ...overrides});
const snapshot = () => ({streamerId:7, cooperationPeriods:[cooperation()], stagePeriods:[stage()]});
const reject = (input, code, reason) => assert.throws(() => validateStreamerPeriods(input), error =>
  error.code === code && (!reason || error.details.reason === reason));

test('lifecycle dates preserve exact business dates including leap days and supported year bounds', () => {
  for (const value of ['0001-01-01','2024-02-29','2026-09-23','9999-12-31']) {
    assert.equal(lifecycleDate(value), value);
  }
});
for (const value of ['2026-02-29','2026-04-31','0000-01-01','2026-9-01',
  ' 2026-09-01','2026-09-01T00:00:00Z','2026-13-01','infinity',null,new Date('2026-09-01')]) {
  test(`lifecycle rejects invalid or noncanonical date ${String(value)}`, () => {
    assert.throws(() => lifecycleDate(value), {code:'STREAMER_INPUT_INVALID'});
  });
}
test('inclusive periods allow next-day stage transition and preserve inputs', () => {
  const input = snapshot();
  input.stagePeriods = [stage({state:'closed', endDate:'2026-09-10'}),
    stage({id:2, stage:'part_time', startDate:'2026-09-11'})];
  const before = structuredClone(input);
  const result = validateStreamerPeriods(input);
  assert.deepEqual(result.historyIssues, []);
  assert.deepEqual(input, before);
  assert.notEqual(result.stagePeriods[0], input.stagePeriods[0]);
});
test('a one-day cooperation and next-year cooperation are valid', () => {
  const input = snapshot();
  input.cooperationPeriods = [cooperation({state:'closed', startDate:'2025-12-31', endDate:'2025-12-31'}),
    cooperation({id:2, startDate:'2026-01-01'})];
  input.stagePeriods = [stage({state:'closed', startDate:'2025-12-31', endDate:'2025-12-31'}),
    stage({id:2, cooperationId:2, startDate:'2026-01-01'})];
  assert.deepEqual(validateStreamerPeriods(input).historyIssues, []);
});
test('same-day stage and cooperation boundaries overlap, not adjacency', () => {
  const input = snapshot();
  input.stagePeriods = [stage({state:'closed', endDate:'2026-09-10'}),stage({id:2,startDate:'2026-09-10'})];
  reject(input,'STREAMER_PERIOD_CONFLICT','overlap');
  input.cooperationPeriods = [cooperation({state:'closed',endDate:'2026-09-10'}),
    cooperation({id:2,startDate:'2026-09-10'})];
  reject(input,'STREAMER_PERIOD_CONFLICT','overlap');
});
test('unknown closed legacy history is pending, not an infinite occupied interval', () => {
  const input = snapshot();
  input.cooperationPeriods.unshift(cooperation({id:2, state:'closed', startDate:null, legacyUnverified:true}));
  input.stagePeriods.unshift(stage({id:2, cooperationId:2, state:'closed', startDate:null,
    stage:null, legacyUnverified:true}));
  const before = structuredClone(input);
  const result = validateStreamerPeriods(input);
  assert.equal(result.historyIssues.length, 2);
  assert.equal(result.cooperationPeriods[0].startDate, null);
  assert.deepEqual(input,before);
  input.cooperationPeriods[0].startDate = '2026-08-01';
  input.stagePeriods[0].startDate = '2026-08-01';
  assert.equal(validateStreamerPeriods(input).historyIssues.length, 2);
});
test('unknown open legacy history still reserves the one-open slot', () => {
  const input = snapshot();
  input.cooperationPeriods.push(cooperation({id:2,startDate:null,legacyUnverified:true}));
  reject(input,'STREAMER_PERIOD_CONFLICT','multiple_open_periods');
});
for (const [name, mutate, code, reason] of [
  ['foreign streamer', x => x.stagePeriods[0].streamerId=8,'STREAMER_PERIOD_CONFLICT','foreign_streamer'],
  ['foreign cooperation', x => x.stagePeriods[0].cooperationId=8,'STREAMER_PERIOD_CONFLICT','foreign_cooperation'],
  ['duplicate cooperation', x => x.cooperationPeriods.push(cooperation()),'STREAMER_INPUT_INVALID'],
  ['duplicate stage', x => x.stagePeriods.push(stage()),'STREAMER_INPUT_INVALID'],
  ['unknown stage', x => x.stagePeriods[0].stage='converted','STREAMER_INPUT_INVALID'],
  ['missing verified start', x => x.cooperationPeriods[0].startDate=null,'STREAMER_HISTORY_INCOMPLETE','missing_dates'],
  ['missing verified end', x => x.cooperationPeriods[0].state='closed','STREAMER_HISTORY_INCOMPLETE','missing_dates'],
  ['reversed date', x => Object.assign(x.cooperationPeriods[0],{state:'closed',endDate:'2026-08-31'}),'STREAMER_PERIOD_CONFLICT','invalid_range'],
  ['open with end', x => x.cooperationPeriods[0].endDate='2026-09-03','STREAMER_PERIOD_CONFLICT','invalid_range'],
  ['stage before parent', x => x.stagePeriods[0].startDate='2026-08-31','STREAMER_PERIOD_CONFLICT','outside_cooperation'],
  ['closed parent open stage', x => Object.assign(x.cooperationPeriods[0],{state:'closed',endDate:'2026-09-03'}),'STREAMER_PERIOD_CONFLICT','outside_cooperation'],
  ['stage after parent', x => {Object.assign(x.cooperationPeriods[0],{state:'closed',endDate:'2026-09-03'});Object.assign(x.stagePeriods[0],{state:'closed',endDate:'2026-09-04'});},'STREAMER_PERIOD_CONFLICT','outside_cooperation'],
  ['unknown parent bounds', x => Object.assign(x.cooperationPeriods[0],{startDate:null,legacyUnverified:true}),'STREAMER_HISTORY_INCOMPLETE','unknown_parent_bounds'],
  ['missing stages', x => x.stagePeriods=[],'STREAMER_HISTORY_INCOMPLETE','missing_current_stage'],
  ['missing current stage', x => Object.assign(x.stagePeriods[0],{state:'closed',endDate:'2026-09-03'}),'STREAMER_HISTORY_INCOMPLETE','missing_current_stage'],
  ['nonboolean legacy flag', x => x.cooperationPeriods[0].legacyUnverified='true','STREAMER_INPUT_INVALID'],
  ['multiple open stages', x => x.stagePeriods.push(stage({id:2,startDate:null,legacyUnverified:true})),'STREAMER_PERIOD_CONFLICT','multiple_open_periods'],
]) {
  test(`lifecycle rejects ${name}`, () => {const input=snapshot(); mutate(input); reject(input,code,reason);});
}
test('empty new identity snapshot is valid but malformed input and unsafe IDs are rejected', () => {
  assert.deepEqual(validateStreamerPeriods({streamerId:7,cooperationPeriods:[],stagePeriods:[]}).historyIssues,[]);
  for (const input of [undefined,{}, {...snapshot(),streamerId:0},{...snapshot(),streamerId:true},
    {...snapshot(),streamerId:Number.MAX_SAFE_INTEGER+1},{...snapshot(),stagePeriods:null}]) {
    reject(input,'STREAMER_INPUT_INVALID');
  }
});
