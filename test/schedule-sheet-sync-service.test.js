const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleSheetSyncService } = require("../src/services/schedule-sheet-sync-service");
const { createScheduleSheetDraft } = require("../src/domain/schedule-sheet-sync");
const { createScheduleSheetSyncRepository } = require("../src/db/repositories/schedule-sheet-sync-repository");
const { SCHEDULE_SHEET_SYNC_MIGRATIONS } = require("../src/db/schedule-sheet-sync-migrations");
const key = "00000000-0000-4000-8000-000000000001";
function setup() {
  const context = { entry: { id: 2, accountId: 1, roomId: 1, scheduleDate: "2026-09-10", startMinute: 600, endMinute: 720, hostName: "主播", revision: 1, source: "manual" },
    account: { id: 1, displayName: "账号" }, periods: [{ accountId: 1, productId: 1, startDate: "2026-09-01", endDate: null }],
    targets: [{ roomId: 1, productId: 1, month: "2026-09", spreadsheetToken: "book", sheetId: "sheet", region: "left" }] };
  const calls = [], rows = new Map();
  let activation = { baseline_max_id: 1 };
  const client = { query: async sql => { calls.push(sql); return { rows: [] }; }, release: () => calls.push("RELEASE") };
  const repo = {
    activate: async () => activation,
    activation: async () => activation,
    lockOperation: async () => {},
    succeeded: async (_, id) => [...rows.values()].find(r => r.schedule_id === id && r.state === "succeeded") || null,
    bindRow: async (_, id, row) => { rows.get(id).receipt = { row, verification: "pending" }; return rows.get(id); },
    operation: async (_, id) => rows.get(id) || null,
    active: async (_, id, region) => [...rows.values()].filter(r => ["running", "unknown"].includes(r.state) && (r.schedule_id === id || r.region_key === region)),
    reserve: async (_, id, draft, region) => { const row = { operation_id: id, schedule_id: draft.scheduleId, region_key: region, draft: structuredClone(draft), state: "running" }; rows.set(id, row); return row; },
    finish: async (_, id, state, receipt) => { Object.assign(rows.get(id), { state, receipt }); return rows.get(id); }
  };
  const service = createScheduleSheetSyncService({ now: () => Date.parse("2026-09-09T00:00:00Z"), pool: { connect: async () => client }, repository: repo, readContext: async c => { assert.equal(c, client); return context; } });
  const draft = createScheduleSheetDraft(context);
  return { service, context, draft, calls, rows, repo, disable: () => { activation = null; },
    reserve: () => service.reserve({ operationId: key, expectedDraft: draft }),
    outcome: (state, evidence) => service.recordOutcome({ operationId: key, state, evidence }) };
}
const code = expected => e => e.code === expected;

test("成功排班换任务ID仍不重发，排班修改也不覆盖", async () => {
  const x = setup(); await x.reserve();
  await x.outcome("succeeded", { complete: true, row: 9, marker: x.draft.marker, target: x.draft.target, values: x.draft.values });
  assert.equal((await x.service.preview(2)).eligibility, "already_synced");
  x.draft.values.hostName = "改变";
  const result = await x.service.reserve({ operationId: "00000000-0000-4000-8000-000000000002", expectedDraft: x.draft });
  assert.equal(result.replay, true); assert.equal(x.rows.size, 1);
});
test("绑定行后unknown保留位置，新回执无需伪造表内标识", async () => {
  const x = setup(); await x.reserve(); await x.service.bindRow({ operationId: key, row: 12 });
  await assert.rejects(x.service.bindRow({ operationId: key, row: 13 }), code("SYNC_ROW_ALREADY_BOUND"));
  await x.outcome("unknown"); assert.equal(x.rows.get(key).receipt.row, 12);
  const evidence = { complete: true, verification: "row_values", row: 12, revision: 2, target: x.draft.target, values: x.draft.values };
  await assert.rejects(x.outcome("succeeded", { ...evidence, row: 13 }), code("SYNC_READBACK_MISMATCH"));
  await x.outcome("succeeded", evidence);
  assert.deepEqual(x.rows.get(key).receipt, { row: 12, verification: "row_values", revision: 2 });
});
test("分配行时草稿已变，不允许进入写入", async () => {
  const x = setup(); await x.reserve(); x.context.entry.revision++;
  await assert.rejects(x.service.bindRow({ operationId: key, row: 12 }), code("SYNC_PREVIEW_STALE"));
});
test("reserve 固化草稿，同参重放不授权再次发送", async () => {
  const x = setup(); assert.equal((await x.reserve()).replay, false);
  assert.equal((await x.reserve()).replay, true); assert.equal(x.rows.size, 1);
  assert.deepEqual(x.calls.slice(-3), ["BEGIN", "COMMIT", "RELEASE"]);
});
test("同 UUID 不同内容拒绝且事务回滚释放", async () => {
  const x = setup(); await x.reserve(); x.draft.values.hostName = "其他";
  await assert.rejects(x.reserve(), code("SYNC_OPERATION_REUSED"));
  assert.deepEqual(x.calls.slice(-3), ["BEGIN", "ROLLBACK", "RELEASE"]);
});
test("预览过期不创建记录", async () => {
  const x = setup(); x.context.entry.revision++;
  await assert.rejects(x.reserve(), code("SYNC_PREVIEW_STALE")); assert.equal(x.rows.size, 0);
});
test("未启用、导入或已播排班不预留", async () => {
  const a = setup(); a.disable(); await assert.rejects(a.reserve(), code("SYNC_NOT_ACTIVATED"));
  const b = setup(); b.context.entry.source = "import"; await assert.rejects(b.reserve(), code("SYNC_SCHEDULE_INELIGIBLE"));
  const c = setup(); c.context.entry.hasBroadcastEvidence = true; await assert.rejects(c.reserve(), code("SYNC_SCHEDULE_INELIGIBLE"));
});
test("启用前已排好的未播排班可预览、预留和绑定行", async () => {
  const x = setup(); x.context.entry.id = 1; x.context.baselineMaxId = 1432;
  x.repo.activation = async () => ({ baseline_max_id: 1432 });
  assert.equal((await x.service.preview(1)).eligibility, "eligible");
  const draft = createScheduleSheetDraft(x.context);
  assert.equal((await x.service.reserve({ operationId: key, expectedDraft: draft })).replay, false);
  await x.service.bindRow({ operationId: key, row: 12 });
  assert.equal(x.rows.get(key).receipt.row, 12);
});
test("unknown 保持分区占用，不允许新操作或无证据释放", async () => {
  const x = setup(); await x.reserve(); await x.outcome("unknown");
  await assert.rejects(x.service.reserve({ operationId: "00000000-0000-4000-8000-000000000002", expectedDraft: x.draft }), code("SYNC_ACTIVE_ATTEMPT"));
  await assert.rejects(x.outcome("not_written", { notDispatched: true }), code("SYNC_NO_WRITE_PROOF_REQUIRED"));
});
test("只有完整匹配回读才成功，回读恢复可重复", async () => {
  const x = setup(); await x.reserve(); await x.outcome("unknown");
  const evidence = { complete: true, row: 9, marker: x.draft.marker, target: x.draft.target, values: x.draft.values };
  await assert.rejects(x.outcome("succeeded", { ...evidence, complete: false }), code("SYNC_READBACK_MISMATCH"));
  assert.equal((await x.outcome("succeeded", evidence)).state, "succeeded");
  assert.equal((await x.outcome("succeeded", evidence)).state, "succeeded");
  await assert.rejects(x.outcome("unknown"), code("SYNC_OUTCOME_CONFLICT"));
});
test("尚未发请求的失败可释放，重复回执一致", async () => {
  const x = setup(); await x.reserve();
  await assert.rejects(x.outcome("not_written"), code("SYNC_NO_WRITE_PROOF_REQUIRED"));
  assert.equal((await x.outcome("not_written", { notDispatched: true })).state, "not_written");
  assert.equal((await x.outcome("not_written", { notDispatched: true })).state, "not_written");
});
test("SQL 唯一冲突映射明确业务错误", async () => {
  const x = setup(); x.repo.reserve = async () => { throw Object.assign(new Error("unique"), { code: "23505" }); };
  await assert.rejects(x.reserve(), code("SYNC_ACTIVE_ATTEMPT"));
});
test("repository 参数化保存，缺少事务 client 拒绝", async () => {
  const repo = createScheduleSheetSyncRepository(); await assert.rejects(repo.activation({ query() {} }), /SYNC_TRANSACTION_CLIENT_REQUIRED/);
  const queries = [], client = { release() {}, query: async (sql, args) => { queries.push({ sql, args }); return { rows: [{}] }; } };
  const draft = setup().draft; await repo.reserve(client, key, draft, "region");
  assert.deepEqual(queries[0].args, [key, 2, "region", JSON.stringify(draft)]);
});
test("迁移保护活动分区和排班，保留删除排班后的审计", () => {
  const sql = SCHEDULE_SHEET_SYNC_MIGRATIONS.join("\n");
  assert.match(sql, /PRIMARY KEY/); assert.match(sql, /schedule_sheet_sync_region_active/);
  assert.match(sql, /schedule_sheet_sync_schedule_active/); assert.doesNotMatch(sql, /ON DELETE CASCADE/i);
});
