const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleSheetDraft: build, classifyNewSchedule: eligible, reconcileScheduleSheet: reconcile } = require("../src/domain/schedule-sheet-sync");
function fixture() {
  return { entry: { id: 101, accountId: 7, roomId: 31, scheduleDate: "2026-09-10", startMinute: 1200, endMinute: 1500, hostName: "主播", revision: 2, source: "manual" },
    account: { id: 7, displayName: "工作台账号" },
    periods: [{ accountId: 7, productId: 9, startDate: "2026-09-01", endDate: null }],
    targets: [{ roomId: 31, productId: 9, month: "2026-09", region: "left", spreadsheetToken: "test-book", sheetId: "test-sheet" }] };
}
const error = code => e => e.code === code;
test("仅未播：上海时间开播前可用，正点/已播/已有实绩均阻止", () => {
  const { classifyUnstartedSchedule } = require("../src/domain/schedule-sheet-sync");
  const entry = fixture().entry;
  assert.equal(classifyUnstartedSchedule(entry, 1432, Date.parse("2026-09-10T11:59:59Z")), "eligible");
  assert.equal(classifyUnstartedSchedule({ ...entry, source: "import" }, 1432, Date.parse("2026-09-10T11:59:59Z")), "provenance_review");
  assert.equal(classifyUnstartedSchedule(entry, 1432, Date.parse("2026-09-10T12:00:00Z")), "already_started");
  assert.equal(classifyUnstartedSchedule(entry, 100, Date.parse("2026-09-10T11:59:59Z")), "eligible");
  assert.equal(classifyUnstartedSchedule(entry, 100, Date.parse("2026-09-10T12:00:00Z")), "already_started");
  assert.equal(classifyUnstartedSchedule(entry, 100, Date.parse("2026-09-11T00:00:00Z")), "already_started");
  assert.equal(classifyUnstartedSchedule({ ...entry, hasBroadcastEvidence: true }, 100, Date.parse("2026-09-10T00:00:00Z")), "already_started");
});
const { planEmptyScheduleRow: planRow } = require("../src/domain/schedule-sheet-sync");
function emptyRow(region = "left") {
  const input = fixture(); input.targets[0].region = region;
  const draft = build(input);
  return { draft, row: 12, evidence: { target: { ...draft.target },
    range: `test-sheet!${region === "left" ? "A12:G12" : "I12:O12"}`,
    complete: true, values: Array(7).fill(null), formulas: Array(7).fill(""), floatingImages: [] } };
}
for (const region of ["left", "right"]) {
  test(`${region} 空行仅提出白名单列，不信任草稿 cells`, () => {
    const input = emptyRow(region); input.draft.cells = [{ column: "C", value: "禁止" }];
    const result = planRow(input);
    assert.equal(result.action, "append_candidate");
    assert.deepEqual(result.cells.map(c => c.column), region === "left" ? ["A", "B", "D", "E"] : ["I", "J", "L", "M"]);
    assert.ok(result.cells.every(c => c.row === 12));
  });
  test(`${region} 包含人工列在内的任意格有记录均跳过`, () => {
    for (let i = 0; i < 7; i++) for (const value of [0, false, " ", "人工记录", { image: "image" }]) {
      const input = emptyRow(region); input.evidence.values[i] = value;
      assert.equal(planRow(input).reason, "row_occupied");
    }
    const formula = emptyRow(region); formula.evidence.formulas[2] = '=IF(TRUE,"","")';
    assert.equal(planRow(formula).reason, "row_occupied");
    const image = emptyRow(region); image.evidence.floatingImages.push({ range: "region" });
    assert.equal(planRow(image).reason, "row_occupied");
  });
}
test("分区独立：右区有记录不改变左区判定", () => {
  const left = emptyRow(), right = emptyRow("right"); right.evidence.values[0] = "已记录";
  assert.equal(planRow(right).action, "skip"); assert.equal(planRow(left).action, "append_candidate");
});
test("缺失、稀疏、范围和目标不符证据全部停止", () => {
  for (const mutate of [
    c => c.evidence = null, c => c.evidence.complete = false,
    c => c.evidence.values.pop(), c => delete c.evidence.values[2],
    c => c.evidence.formulas[0] = undefined, c => delete c.evidence.floatingImages,
    c => c.evidence.range = "test-sheet!I12:O12", c => c.evidence.target.spreadsheetToken = "other",
  ]) { const input = emptyRow(); mutate(input); assert.equal(planRow(input).action, "conflict"); }
  const input = emptyRow(); input.row = 1; assert.equal(planRow(input).reason, "row_invalid");
});
function context() {
  const draft = build(fixture());
  return { draft, previous: { ...structuredClone(draft), status: "succeeded" }, rows: [{ marker: draft.marker, row: 12, values: { ...draft.values } }], scanComplete: true, eligibility: "eligible" };
}
test("字段白名单与跨日时间，输入不修改", () => {
  const input = fixture(), original = structuredClone(input), draft = build(input);
  assert.deepEqual(draft.cells.map(c => c.column), ["A", "B", "D", "E"]);
  assert.equal(draft.values.timeRange, "20:00–次日 01:00");
  assert.equal(draft.values.accountName, "工作台账号");
  assert.deepEqual(input, original);
});
test("右区仅 I/J/L/M，稳定房间 ID 路由而非名称", () => {
  const input = fixture(); input.targets[0].region = "right"; input.entry.roomName = "任意改名";
  assert.deepEqual(build(input).cells.map(c => c.column), ["I", "J", "L", "M"]);
});
test("上海 Date 归业务日且跨年不按结束日选月份", () => {
  const input = fixture(); input.entry.scheduleDate = new Date("2026-12-30T16:00:00Z"); input.targets[0].month = "2026-12";
  assert.equal(build(input).values.date, "2026-12-31");
});
test("换品当天使用新品，无覆盖不猜品", () => {
  const input = fixture(); input.periods[0].endDate = "2026-09-09";
  assert.throws(() => build(input), error("SYNC_PRODUCT_UNRESOLVED"));
  input.periods.push({ accountId: 7, productId: 10, startDate: "2026-09-10", endDate: null }); input.targets[0].productId = 10;
  assert.equal(build(input).productId, 10);
});
test("重复目标、未知账号、非法分区失败关闭", () => {
  const a = fixture(); a.targets.push({ ...a.targets[0] }); assert.throws(() => build(a), error("SYNC_TARGET_UNRESOLVED"));
  const b = fixture(); b.account.id = 8; assert.throws(() => build(b), error("SYNC_ACCOUNT_MISMATCH"));
  const c = fixture(); c.targets[0].region = "constructor"; assert.throws(() => build(c), error("SYNC_REGION_INVALID"));
});
for (const date of ["2026-02-29", "2026-9-10", new Date(NaN)]) test(`拒绝无效日期 ${date}`, () => {
  const input = fixture(); input.entry.scheduleDate = date; assert.throws(() => build(input), error("SYNC_DATE_INVALID"));
});
for (const [start, end] of [[0, 0], [1200, 60], [-1, 5], [0, 3000], [1.5, 90]]) test(`拒绝非法分钟 ${start}/${end}`, () => {
  const input = fixture(); input.entry.startMinute = start; input.entry.endMinute = end; assert.throws(() => build(input), error("SYNC_TIME_INVALID"));
});
test("旧排班、新建、导入和取消独立判断", () => {
  const entry = fixture().entry;
  assert.equal(eligible(entry, 101), "historical"); assert.equal(eligible(entry, 100), "eligible");
  assert.equal(eligible({ ...entry, source: "import" }, 100), "provenance_review");
  assert.equal(eligible({ ...entry, cancelledAt: "2026-09-10" }, 100), "cancelled");
  assert.throws(() => eligible(entry, undefined), error("SYNC_BASELINE_INVALID"));
});
test("新排班只能返回待追加，不分配行不写入", () => {
  const c = context(); c.previous = null; c.rows = []; assert.equal(reconcile(c).action, "append_candidate");
  c.scanComplete = false; assert.equal(reconcile(c).reason, "scan_incomplete");
});
test("重复同步和整行移动找到相同内容不重复写", () => {
  const c = context(); c.rows[0].row = 50;
  assert.deepEqual(reconcile(c), { action: "unchanged", reason: "already_matches", row: 50 });
});
test("标识重复或丢失不得再追加", () => {
  const c = context(); c.rows.push({ ...c.rows[0], row: 14 }); assert.equal(reconcile(c).reason, "marker_duplicate");
  c.rows = []; assert.equal(reconcile(c).reason, "marker_missing");
});
test("排班变化和人工修改均保留已有记录，不提出更新", () => {
  const c = context(); c.draft.values.hostName = "新主播"; c.draft.revision++;
  assert.equal(reconcile(c).action, "skip"); c.rows[0].values.timeRange = "中控已修正";
  assert.equal(reconcile(c).reason, "already_recorded");
});
test("未知写入结果不得覆盖，有完整回读匹配时可恢复", () => {
  const c = context(); c.previous.status = "unknown"; assert.equal(reconcile(c).action, "unchanged");
  c.rows[0].values.hostName = "部分写入"; assert.equal(reconcile(c).reason, "write_outcome_unknown");
});
test("目标变化、旧版本和历史排班不更新", () => {
  const c = context(); c.draft.target.region = "right"; assert.equal(reconcile(c).reason, "target_changed");
  c.draft.target.region = "left"; c.draft.values.hostName = "旧主播"; c.draft.revision = 1;
  assert.equal(reconcile(c).reason, "stale_schedule"); c.eligibility = "historical"; assert.equal(reconcile(c).action, "skip");
});
test("空白账号与重叠经营段拒绝，另一账号不能借用归品", () => {
  const a = fixture(); a.account.displayName = " "; assert.throws(() => build(a), error("SYNC_TEXT_REQUIRED"));
  const b = fixture(); b.periods.push({ ...b.periods[0] }); assert.throws(() => build(b), error("PRODUCT_PERIOD_OVERLAP"));
  const c = fixture(); c.periods[0].accountId = 8; assert.throws(() => build(c), error("SYNC_PRODUCT_UNRESOLVED"));
});
test("缺失当月配置不回退上月，不能取另一个房间目标", () => {
  const a = fixture(); a.targets[0].month = "2026-08"; assert.throws(() => build(a), error("SYNC_TARGET_UNRESOLVED"));
  const b = fixture(); b.targets[0].roomId = 32; assert.throws(() => build(b), error("SYNC_TARGET_UNRESOLVED"));
});
