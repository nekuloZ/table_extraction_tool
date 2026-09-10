const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const root = path.join(__dirname, "../frontend/dashboard/src");
test("预览模型区分左右区、未启用及未配置，不将它们标成同步成功", async () => {
  const { sheetSyncPreviewRows } = await import(pathToFileURL(path.join(root, "schedule/sheetSyncPreviewModel.js")));
  const rows = sheetSyncPreviewRows([
    { scheduleId: 1, eligibility: "not_activated", draft: { values: { accountName: "新名字" }, target: { region: "right", spreadsheetToken: "book", sheetId: "sheet" } } },
    { scheduleId: 2, eligibility: "blocked", reason: "SYNC_TARGET_UNRESOLVED" }
  ], [{ id: 1, accountName: "旧名字" }]);
  assert.equal(rows[0].account, "新名字"); assert.match(rows[0].region, /I\/J\/L\/M/);
  assert.equal(rows[0].status, "同步尚未启用"); assert.match(rows[1].status, /请配置/);
});
test("抽屉复用共享组件并隔离关闭后的响应，不包含写入按钮", () => {
  const source = fs.readFileSync(path.join(root, "schedule/components/ScheduleSheetSyncDrawer.jsx"), "utf8");
  assert.match(source, /CompetitorTaskDrawer/); assert.match(source, /DataTable/);
  assert.match(source, /current = false/); assert.match(source, /controller.abort\(\)/);
  assert.doesNotMatch(source, /api\.(post|put|patch)\([^\n]*(reserve|activate|outcome)/);
  assert.match(source, /只读预览/);
});
