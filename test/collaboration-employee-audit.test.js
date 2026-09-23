const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createAuditContext } = require('../src/collaboration/audit-context');
const { createCollaborationAuditRepository } = require('../src/db/repositories/collaboration-audit-repository');
const { createCollaborationNotifier } = require('../src/collaboration/notifier');
const { createApp } = require('../src/app');
const { createSchedulesRouter } = require('../src/routes/schedules');
const { createEmployeeAccess } = require('../src/middleware/employee-access');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');
const { csrfToken } = require('../src/auth/employee-http');

test('audit selects only verified local employee ID and display snapshot', () => {
  const context = createAuditContext({ ip: '203.0.113.42',
    employee: { id: '9223372036854775807', name: '已验证员工', validUntil: 123, openId: 'must-not-copy' },
    body: { employee: { id: '99', name: '冒名' } }, headers: { cookie: 'private-cookie' } }, 'test-secret');
  assert.equal(context.employeeUserId, '9223372036854775807');
  assert.equal(context.employeeName, '已验证员工');
  assert.deepEqual(Object.keys(context).sort(), ['employeeName', 'employeeUserId', 'ipFingerprint', 'ipMask']);
  assert.doesNotMatch(JSON.stringify(context), /must-not-copy|private-cookie|冒名|203\.0\.113\.42/);
});

test('unattributed requests never take employee identity from client fields', () => {
  for (const employee of [undefined, {}, { id: '0', name: 'bad' }, { id: '9223372036854775808', name: 'bad' },
    { id: 7, name: 'bad' }, { id: '7', name: null }]) {
    const context = createAuditContext({ employee, body: { employeeUserId: '7', employeeName: 'fake' },
      headers: { 'x-employee-id': '7', 'x-employee-name': 'fake', cookie: 'anything' } });
    assert.equal(context.employeeUserId, null);
    assert.equal(context.employeeName, null);
  }
  assert.equal(createAuditContext({ employee: { id: '7', name: 'x'.repeat(300) } }).employeeName.length, 200);
});

test('repository parameterizes employee snapshot and leaves unattributed rows empty', async () => {
  const queries = [];
  const repo = createCollaborationAuditRepository({ query: async (sql, params) => {
    queries.push({ sql, params }); return { rows: [{ id: 1 }] };
  } });
  const input = { resourceType: 'streamer', resourceId: 7, operation: 'create' };
  await repo.record({ ...input, auditContext: createAuditContext({ employee: { id: '8', name: "O'Brien" } }) });
  await repo.record(input);
  assert.match(queries[0].sql, /employee_user_id, employee_name/);
  assert.doesNotMatch(queries[0].sql, /O'Brien/);
  assert.deepEqual(queries[0].params.slice(-2), ['8', "O'Brien"]);
  assert.deepEqual(queries[1].params.slice(-2), [null, null]);
});

test('actual employee middleware and business notification retain verified identity, not body/header claims', async () => {
  const rows = [], events = [];
  const calls = [];
  let replayed = false;
  const receipt = { operation: { operationId: '11111111-1111-4111-8111-111111111111', resultRevision: 1 },
    streamer: { id: 77, name: '样本', revision: 1 }, cooperationPeriods: [], stagePeriods: [],
    historyIssues: [], affectedEntries: [] };
  const now = Date.now(), token = 'a'.repeat(43), origin = 'https://workbench.example';
  const auth = { readSession: async () => ({ user: { id: '8', name: '真实员工' }, expiresAt: now + 600000, validUntil: now + 300000 }),
    startAuthorization: async () => {}, finishAuthorization: async () => {}, logout: async () => {} };
  const collaboration = createCollaborationNotifier({
    auditRepository: createCollaborationAuditRepository({ query: async (sql, params) => { rows.push(params); return { rows: [{ id: 1 }] }; } }),
    eventHub: { publish: event => { events.push(event); return 1; } }, logger: { info() {}, error() {} },
  });
  const app = createApp({ employeeAccess: createEmployeeAccess({ service: auth, publicBaseUrl: origin, now: () => now }),
    employeeAuthRouter: createEmployeeAuthRouter({ service: auth, publicBaseUrl: origin }),
    // Only the service boundary is stubbed here; real atomic persistence/replay is
    // covered by verify-streamer-lifecycle-api-postgres, not this notification test.
    scheduleRouter: createSchedulesRouter({ service: { createStreamer: async (input, context) => {
      calls.push({ input, context });
      return { ...receipt, operation: { ...receipt.operation, replayed } };
    } }, collaboration }) });
  const destination = '/api/schedules/streamers';
  await request(app).post(destination).send({ employee: { id: '99' } }).expect(401);
  await request(app).post(destination).set('Cookie', 'wb_employee_session=' + token).send({ name: '样本' }).expect(403);
  assert.equal(calls.length, 0); assert.equal(rows.length, 0);
  const body = { name: '样本', requestId: receipt.operation.operationId, stage: 'trialing',
    startDate: '2026-09-01', productIds: [901], employee: { id: '99', name: '冒名' },
    collaborationAudit: { employeeUserId: '99' } };
  const send = () => request(app).post(destination).set('Cookie', 'wb_employee_session=' + token).set('Origin', origin)
    .set('X-CSRF-Token', csrfToken(token)).set('X-Employee-Id', '99')
    .send(body);
  const saved = await send().expect(201);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].input, body);
  assert.equal(calls[0].context.employee.id, '8');
  assert.equal(calls[0].context.employee.name, '真实员工');
  assert.deepEqual(saved.body.data, { ...receipt, operation: { ...receipt.operation, replayed: false } });
  assert.equal(rows.length, 1); assert.equal(events.length, 1);
  assert.deepEqual(rows[0].slice(-2), ['8', '真实员工']);
  assert.doesNotMatch(JSON.stringify(events), /真实员工|employee|冒名|wb_employee_session/);
  const beforeRows = structuredClone(rows), beforeEvents = structuredClone(events);
  replayed = true;
  const retried = await send().expect(201);
  assert.equal(retried.body.data.operation.replayed, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].context.employee.id, '8');
  assert.deepEqual(rows, beforeRows); assert.deepEqual(events, beforeEvents);
});

test('audit storage failure keeps existing notification behavior and never broadcasts employee identity', async () => {
  const events = [], errors = [];
  const notifier = createCollaborationNotifier({ auditRepository: { record: async () => { throw Error('fixture-storage-failure'); } },
    eventHub: { publish: event => { events.push(event); return 1; } }, logger: { error: (...args) => errors.push(args), info() {} } });
  await notifier.recordChange({ topics: ['schedule'], resourceType: 'streamer', resourceId: 1, operation: 'create',
    auditContext: { employeeUserId: '8', employeeName: '真实员工' } });
  assert.equal(errors.length, 1); assert.equal(events.length, 1);
  assert.doesNotMatch(JSON.stringify(events), /employee|真实员工/);
});
