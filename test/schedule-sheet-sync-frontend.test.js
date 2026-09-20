const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const root = path.join(__dirname, "../frontend/dashboard/src");

test("排班页移除飞书表格预览入口，保留发送排班、记录和复制动作", () => {
  const toolbar = fs.readFileSync(path.join(root, "schedule/components/ScheduleToolbar.jsx"), "utf8");
  const view = fs.readFileSync(path.join(root, "views/ScheduleView.jsx"), "utf8");
  assert.doesNotMatch(toolbar, /同步飞书|onOpenSheetSync|sheetSyncDisabled/);
  assert.doesNotMatch(view, /ScheduleSheetSyncDrawer|sheetSyncScope|setSheetSyncScope|onOpenSheetSync|sheetSyncDisabled/);
  assert.match(toolbar, /onClick=\{onOpenShare\}/);
  assert.match(toolbar, /发送排班/);
  assert.match(toolbar, /onClick=\{onOpenShareRecords\}/);
  assert.match(toolbar, /发送记录/);
  assert.match(view, /onOpenShare=\{openShareConfirm\}/);
  assert.match(view, /<ScheduleShareRecordsDrawer/);
  assert.match(view, /useScheduleActions\(/);
  assert.match(view, /handleContextCopy/);
  assert.match(view, /handleContextPaste/);
});
test("按天只选当天可写排班，按开播时间排序，不混入其他日期", async () => {
  const { sheetSyncDayItems } = await import(pathToFileURL(path.join(root, "schedule/sheetSyncPreviewModel.js")));
  const item = (id, date, time, eligibility = "eligible") => ({ scheduleId: id, eligibility, fingerprint: "hash", operationId: "uuid", draft: { values: { date, timeRange: time } } });
  const items = [item(2,"2026-09-11","12:00"),item(1,"2026-09-11","06:00"),item(3,"2026-09-12","05:00"),item(4,"2026-09-11","07:00","already_synced"),item(5,"2026-09-11","08:00","unknown")];
  assert.deepEqual(sheetSyncDayItems(items,"2026-09-11").map(i => i.scheduleId), [1,2]);
  assert.deepEqual(sheetSyncDayItems(items,""), []);
});
test("预览模型区分左右区、未启用及未配置，不将它们标成同步成功", async () => {
  const { sheetSyncPreviewRows } = await import(pathToFileURL(path.join(root, "schedule/sheetSyncPreviewModel.js")));
  const rows = sheetSyncPreviewRows([
    { scheduleId: 1, eligibility: "not_activated", draft: { values: { accountName: "新名字" }, target: { region: "right", spreadsheetToken: "book", sheetId: "sheet" } } },
    { scheduleId: 2, eligibility: "blocked", reason: "SYNC_TARGET_UNRESOLVED" }
  ], [{ id: 1, accountName: "旧名字" }]);
  assert.equal(rows[0].account, "新名字"); assert.match(rows[0].region, /I\/J\/L\/M/);
  assert.equal(rows[0].status, "同步尚未启用"); assert.match(rows[1].status, /请配置/);
});
test("抽屉复用共享组件，逐条确认并阻止并发与盲重试", () => {
  const source = fs.readFileSync(path.join(root, "schedule/components/ScheduleSheetSyncDrawer.jsx"), "utf8");
  assert.match(source, /CompetitorTaskDrawer/); assert.match(source, /DataTable/);
  assert.match(source, /current = false/); assert.match(source, /controller.abort\(\)/);
  assert.doesNotMatch(source, /api\.(post|put|patch)\([^\n]*(reserve|activate|outcome)/);
  assert.match(source, /确认同步当天/);
  assert.match(source, /sendingRef.current/);
  assert.match(source, /expectedHash: item.fingerprint/);
  assert.match(source, /state.writesEnabled/);
});
