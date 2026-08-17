const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const modelUrl = pathToFileURL(
  path.join(root, "sheets", "dataCompleteness.js")
).href;
const fallbackUrl = pathToFileURL(
  path.join(root, "sheets", "fallbackEligibility.js")
).href;
const revisionConflictUrl = pathToFileURL(
  path.join(root, "sheets", "revisionConflict.js")
).href;

function integrity(items) {
  return { state: "partial", counts: {}, items };
}

test("完整性索引仅把超过 +30 分钟且未收到插件输入的单据标记为待输入", async () => {
  const { buildDataCompletenessModel, sheetIdsForCompletenessFilter } = await import(modelUrl);
  const model = buildDataCompletenessModel({
    integrity: integrity([
      { sheetId: 1, inputState: "missing", pendingCandidateCount: 0, needsReview: false, waitingPredecessor: false },
      { sheetId: 2, inputState: "missing", pendingCandidateCount: 0, needsReview: false, waitingPredecessor: false },
      { sheetId: 3, inputState: "received", pendingCandidateCount: 2, needsReview: true, waitingPredecessor: false },
      { sheetId: 4, inputState: "received", pendingCandidateCount: 0, needsReview: false, waitingPredecessor: true },
    ]),
    sheets: [
      { id: 1, endMinute: 840 },
      { id: 2, endMinute: 901 },
      { id: 3, endMinute: 840 },
      { id: 4, endMinute: 840 },
    ],
    businessDate: "2026-08-15",
    unresolvedInputCount: 1,
    now: new Date("2026-08-15T07:30:00.000Z"),
  });

  assert.deepEqual(
    model.items.map(({ id, count }) => ({ id, count })),
    [
      { id: "missing_input", count: 1 },
      { id: "unresolved_plugin", count: 1 },
      { id: "pending_candidate", count: 1 },
      { id: "needs_review", count: 1 },
      { id: "waiting_predecessor", count: 1 },
    ]
  );
  assert.deepEqual(sheetIdsForCompletenessFilter(model, "missing_input"), [1]);
  assert.deepEqual(sheetIdsForCompletenessFilter(model, "pending_candidate"), [3]);
  assert.equal(sheetIdsForCompletenessFilter(model, "unresolved_plugin"), null);
});

test("完整性不可用不会伪造零待办或完整状态", async () => {
  const { buildDataCompletenessModel } = await import(modelUrl);
  const model = buildDataCompletenessModel({
    integrity: { state: "unavailable", counts: null, items: [] },
    sheets: [{ id: 1, endMinute: 840 }],
    businessDate: "2026-08-15",
  });

  assert.equal(model.state, "unavailable");
  assert.deepEqual(model.items, []);
  assert.match(model.message, /暂不可用/);
});

test("页面完整性时钟只等待最近的 +30 分钟待输入阈值", async () => {
  const { nextPluginInputDeadline } = await import(modelUrl);
  const input = {
    integrity: integrity([
      { sheetId: 1, inputState: "missing" },
      { sheetId: 2, inputState: "missing" },
    ]),
    sheets: [
      { id: 1, endMinute: 900 },
      { id: 2, endMinute: 960 },
    ],
    businessDate: "2026-08-15",
  };

  assert.equal(
    nextPluginInputDeadline({ ...input, now: new Date("2026-08-15T07:29:00.000Z") }),
    new Date("2026-08-15T07:30:00.000Z").getTime()
  );
  assert.equal(
    nextPluginInputDeadline({ ...input, now: new Date("2026-08-15T09:00:00.000Z") }),
    null
  );
});

test("人工兜底仅在当前单据仍有输入或确认待办时出现，完成态默认隐藏", async () => {
  const { fallbackEligibility } = await import(fallbackUrl);

  assert.equal(
    fallbackEligibility({ sheet: { status: "completed" }, review: { inputVersions: [] } }).eligible,
    false
  );
  assert.equal(
    fallbackEligibility({ sheet: { status: "pending" }, review: { inputVersions: [] } }).eligible,
    true
  );
  assert.equal(
    fallbackEligibility({
      sheet: { status: "needs_review", isScheduleOrphaned: true },
      review: { inputVersions: [] },
    }).eligible,
    false
  );
});

test("仅 SHEET_REVISION_CONFLICT 进入保留草稿的统一恢复流程", async () => {
  const { isSheetRevisionConflict } = await import(revisionConflictUrl);

  assert.equal(isSheetRevisionConflict({ status: 409, code: "SHEET_REVISION_CONFLICT" }), true);
  assert.equal(isSheetRevisionConflict({ status: 409, code: "SHEET_INPUT_ALREADY_ADOPTED" }), false);
  assert.equal(isSheetRevisionConflict({ status: 500, code: "SHEET_REVISION_CONFLICT" }), false);
});

test("完整性账本、工作台薄壳和等待插件输入呈现都在双领域页面复用", () => {
  const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
  const index = read("components", "DataCompletenessIndex.jsx");
  const frame = read("components", "SheetWorkbenchFrame.jsx");
  const presentation = read("components", "SheetStatusPresentation.jsx");
  const review = read("sheets", "SheetReviewPanel.jsx");
  const fallback = read("sheets", "FallbackCorrectionPanel.jsx");
  const recovery = read("sheets", "RevisionConflictRecovery.jsx");
  const reviewHook = read("sheets", "useSheetReview.js");
  const clock = read("sheets", "useDataCompletenessClock.js");
  const live = read("views", "LiveDataView.jsx");
  const qianchuan = read("views", "QianchuanDataView.jsx");

  assert.match(index, /aria-pressed/);
  assert.match(index, /min-h-11/);
  assert.match(frame, /SheetWorkbenchFrame/);
  assert.match(presentation, /等待插件输入/);
  assert.match(live, /DataCompletenessIndex/);
  assert.match(qianchuan, /DataCompletenessIndex/);
  assert.doesNotMatch(live, /LiveMonitorBand/);
  assert.match(review, /当前数据来源/);
  assert.match(review, /待采用候选/);
  assert.match(fallback, /有截图，OCR 补录/);
  assert.match(fallback, /无截图，人工核算/);
  assert.match(recovery, /不会自动重放/);
  assert.match(reviewHook, /isSheetRevisionConflict/);
  assert.match(clock, /setTimeout/);
  assert.doesNotMatch(clock, /setInterval/);
});
