const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { inspectStreamerLifecycleHistory } = require('../src/domain/streamer-lifecycle');
const { createScheduleStreamerRepository } = require('../src/db/repositories/schedule-streamer-repository');
const { createScheduleService } = require('../src/services/schedule-service');
const { createSchedulesRouter } = require('../src/routes/schedules');
const { createApp } = require('../src/app');

function snapshot() {
  return { streamer: { id: 7, name: '主播', revision: 2, is_active: false, cooperation_status: 'trialing', products: [] },
    cooperationPeriods: [{ id: 10, streamerId: 7, state: 'closed', startDate: '2026-09-01', endDate: '2026-09-10', legacyUnverified: false }],
    stagePeriods: [{ id: 20, streamerId: 7, cooperationId: 10, stage: 'trialing', state: 'closed', startDate: '2026-09-01', endDate: '2026-09-10', legacyUnverified: false }] };
}
test('detail history uses actual dates, flags later facts and never changes archived snapshot', () => {
  const state = snapshot(), original = structuredClone(state);
  const issues = inspectStreamerLifecycleHistory(state, [
    { liveSheetId: 1, startDate: '2026-09-10' }, { liveSheetId: 2, startDate: '2026-09-11' },
    { liveSheetId: 2, startDate: '2026-09-11' }, { liveSheetId: 3, startDate: null },
  ]);
  assert.equal(issues.filter(x => x.code === 'STREAMER_END_DATE_CONFLICT').length, 1);
  assert.equal(issues.find(x => x.code === 'STREAMER_END_DATE_CONFLICT').liveSheetId, 2);
  assert.ok(issues.some(x => x.liveSheetId === 3 && x.reason === 'missing_actual_start'));
  assert.deepEqual(state, original);
});
test('verified later cooperation owns its facts; missing and legacy history stay explicit', () => {
  const state = snapshot();
  state.cooperationPeriods.push({ id: 11, streamerId: 7, state: 'open', startDate: '2026-09-20', endDate: null, legacyUnverified: false });
  state.stagePeriods.push({ id: 21, streamerId: 7, cooperationId: 11, stage: 'part_time', state: 'open', startDate: '2026-09-20', endDate: null, legacyUnverified: false });
  assert.deepEqual(inspectStreamerLifecycleHistory(state, [{ liveSheetId: 4, startDate: '2026-09-21' }]), []);
  assert.ok(inspectStreamerLifecycleHistory({ ...state, cooperationPeriods: [], stagePeriods: [] }, []).some(x => x.reason === 'missing_cooperation_history'));
  const legacy = snapshot(); legacy.cooperationPeriods[0].legacyUnverified = true;
  const issues = inspectStreamerLifecycleHistory(legacy, [{ liveSheetId: 5, startDate: '2026-09-11' }]);
  assert.ok(issues.some(x => x.reason === 'unverified_cooperation_assignment'));
  assert.ok(!issues.some(x => x.code === 'STREAMER_END_DATE_CONFLICT'));
});
test('invalid/incomplete periods are visible for correction, not invented into valid history', () => {
  const state = snapshot(); state.stagePeriods = [];
  assert.ok(inspectStreamerLifecycleHistory(state, []).some(x => x.code === 'STREAMER_HISTORY_INCOMPLETE'));
});

function poolFixture(failure) {
  const sqls = [], state = snapshot();
  return { sqls, pool: { async connect() { return {
    async query(sql) {
      sqls.push(sql);
      if (failure && sql.includes(failure)) throw Object.assign(new Error('db unavailable'), { code: 'XX000' });
      if (sql.includes('FROM schedule_streamers streamer')) return { rows: [state.streamer] };
      if (sql.includes('FROM schedule_streamer_cooperation_periods')) return { rows: state.cooperationPeriods };
      if (sql.includes('FROM schedule_streamer_stage_periods')) return { rows: state.stagePeriods };
      if (sql.includes('FROM schedule_streamer_lifecycle_operations')) return { rows: [] };
      return { rows: [] };
    }, release() { sqls.push('RELEASE'); },
  }; } } };
}
test('detail uses one read-only consistent transaction, one fact query and no eligibility locks', async () => {
  const f = poolFixture(); const result = await createScheduleStreamerRepository(f.pool).getStreamerLifecycleDetail(7);
  assert.equal(result.streamer.id, 7);
  assert.equal(f.sqls.filter(sql => sql.includes('FROM live_data_sheets')).length, 1);
  assert.ok(f.sqls.includes('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'));
  assert.ok(!f.sqls.some(sql => /FOR UPDATE|FOR SHARE|pg_advisory|SELECT \*/i.test(sql)));
  assert.deepEqual(f.sqls.slice(-2), ['COMMIT', 'RELEASE']);
});
test('fact read error rolls back, never returns empty issues as success', async () => {
  const f = poolFixture('FROM live_data_sheets');
  await assert.rejects(createScheduleStreamerRepository(f.pool).getStreamerLifecycleDetail(7), { code: 'XX000' });
  assert.deepEqual(f.sqls.slice(-2), ['ROLLBACK', 'RELEASE']);
});
test('detail rejects invalid IDs before opening a connection', async () => {
  const f = poolFixture(), repo = createScheduleStreamerRepository(f.pool);
  for (const id of ['姓名', '7x', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(repo.getStreamerLifecycleDetail(id), { code: 'STREAMER_INPUT_INVALID' });
  assert.equal(f.sqls.length, 0);
});
test('HTTP detail serializes profile and exposes only allowed operation history fields', async () => {
  const calls = [], state = snapshot();
  const service = createScheduleService({ repository: { async getStreamerLifecycleDetail(id) {
    calls.push(id); return { ...state, historyIssues: [], lifecycleOperations: [{
      operationId: 'operation', action: 'end_cooperation', beforeRevision: '1', afterRevision: '2', reason: '结束', createdAt: '2026-09-10T00:00:00Z',
      actor: { type: 'employee', id: '8', name: '人事', token: 'private-secret' }, request_payload: { secret: 'private-secret' }, before_state: state,
    }] };
  } } });
  const app = createApp({ scheduleRouter: createSchedulesRouter({ service }) });
  const response = await request(app).get('/api/schedules/streamers/7').expect(200);
  assert.deepEqual(calls, ['7']);
  assert.equal(response.body.data.streamer.isActive, false);
  assert.equal(response.body.data.currentCooperationId, null);
  assert.deepEqual(response.body.data.lifecycleOperations[0].actor, { type: 'employee', id: '8', name: '人事' });
  assert.equal(response.body.data.lifecycleOperations[0].afterRevision, 2);
  assert.doesNotMatch(JSON.stringify(response.body), /private-secret|request_payload|before_state/);
});
