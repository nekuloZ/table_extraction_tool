const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeSheetSyncTarget } = require("../src/domain/schedule-sheet-sync");
const { createScheduleSheetSyncContextRepository } = require("../src/db/repositories/schedule-sheet-sync-context-repository");
const { createScheduleSheetSyncConfigurationService } = require("../src/services/schedule-sheet-sync-configuration-service");
const target = { roomId: 1, productId: 2, month: "2026-09", spreadsheetToken: "book", sheetId: "sheet", region: "left" };
const code = value => e => e.code === value;
test("目标规范化只保留允许字段，不接受非法月份或分区", () => {
  assert.deepEqual(normalizeSheetSyncTarget({ ...target, secret: "discard" }), target);
  for (const month of ["0000-01", "2026-13", "2026-9", "2026-09-01"]) assert.throws(() => normalizeSheetSyncTarget({ ...target, month }), code("SYNC_MONTH_INVALID"));
  assert.throws(() => normalizeSheetSyncTarget({ ...target, region: "C" }), code("SYNC_REGION_INVALID"));
});
test("权威读取使用单条参数化 SQL，拒绝旧名称作为身份", async () => {
  const calls = [], result = { entry: { id: 1 } };
  const repo = createScheduleSheetSyncContextRepository();
  assert.equal(await repo.readContext({ query: async (sql, args) => { calls.push({ sql, args }); return { rows: [result] }; } }, 1), result);
  assert.equal(calls.length, 1); assert.deepEqual(calls[0].args, [1]);
  assert.match(calls[0].sql, /a.id=e.account_id/); assert.match(calls[0].sql, /a.display_name/);
  assert.match(calls[0].sql, /schedule_sheet_sync_activation/);
});
function service(rows, active = []) {
  return createScheduleSheetSyncConfigurationService({ pool: { connect: async () => ({ query: async () => {}, release() {} }) },
    repository: { listTargets: async () => rows, saveTarget: async () => ({ revision: 1 }) }, ledger: { active: async () => active } });
}
test("配置冲突版本和活动区域拒绝", async () => {
  await assert.rejects(service([{ ...target, revision: 1 }]).save({ target, expectedRevision: 0 }), code("SYNC_TARGET_REVISION_CONFLICT"));
  await assert.rejects(service([], [{}]).save({ target, expectedRevision: 0 }), code("SYNC_ACTIVE_ATTEMPT"));
});
test("一个品一个表，不允许跨品共表或同一 sheet 对应两个月", async () => {
  await assert.rejects(service([{ ...target, productId: 3 }]).save({ target, expectedRevision: 0 }), code("SYNC_WORKBOOK_PRODUCT_CONFLICT"));
  await assert.rejects(service([{ ...target, month: "2026-08" }]).save({ target, expectedRevision: 0 }), code("SYNC_SHEET_MONTH_CONFLICT"));
  await assert.rejects(service([{ ...target, month: "2026-08", spreadsheetToken: "another" }]).save({ target, expectedRevision: 0 }), code("SYNC_PRODUCT_WORKBOOK_CONFLICT"));
});
