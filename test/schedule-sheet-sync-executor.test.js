const test = require("node:test");
const assert = require("node:assert/strict");
const { allocateRow, createScheduleSheetSyncExecutor } = require("../src/services/schedule-sheet-sync-executor");
const target = { spreadsheetToken: "book", sheetId: "sheet", region: "left" };
function report() {
  const values = Array.from({ length: 5 }, () => Array(20).fill(null));
  values[0][0] = "日期"; values[1][6] = "截图"; values[3][8] = "右侧记录";
  return { sheet: { sheetId: "sheet", rowCount: 5 }, revision: 1, coverage: { complete: true }, blockers: ["write_acceptance_not_verified"],
    batches: [{ range: "sheet!A1:T5", revision: 1, values, formulas: structuredClone(values) }] };
}
test("在各分区最后记录之后分配，不填历史空洞，不挪另一侧", () => {
  assert.equal(allocateRow(report(), target), 3);
  assert.equal(allocateRow(report(), { ...target, region: "right" }), 5);
});
test("满表、缺行、缺格、错误分区和图片证据均停止", () => {
  for (const mutate of [r => r.batches[0].values[4][0] = 0, r => r.batches[0].values.pop(),
    r => delete r.batches[0].values[2][2], r => r.coverage.complete = false, r => r.blockers.push("floating_images_present")]) {
    const r = report(); mutate(r); assert.throws(() => allocateRow(r, target));
  }
});
function setup({ replay = false, timeout = false, bindFails = false } = {}) {
  const events = []; let revision = 1;
  const data = report().batches[0].values;
  const draft = { target, scheduledStartAt: "2099-09-11T02:00:00Z", values: { date: "2026-09-11", accountName: "账号", timeRange: "10:00–12:00", hostName: "主播" } };
  const ledger = {
    async reserve() { events.push("reserve"); return { replay, attempt: { draft } }; },
    async bindRow({ row }) { events.push(`bind:${row}`); if (bindFails) throw new Error("stale"); },
    async recordOutcome({ state, evidence }) { events.push(state); return { state, evidence }; },
  };
  const sheets = {
    async getSheet() { return { sheetId: "sheet", title: "test", rowCount: 5, columnCount: 20 }; },
    async getStructure() { return { sheetId: "sheet", title: "test", range: "A1:T5", revision, merged_cells: [] }; },
    async checkEditPermission() { return { spreadsheetToken: "book", canEdit: true }; },
    async listFloatImages() { return { sheetId: "sheet", items: [] }; },
    async readRange(_, range) {
      const m = /^A(\d+):([A-Z]+)(\d+)$/.exec(range);
      const width = m[2] === "T" ? 20 : m[2] === "G" ? 7 : 1;
      return { range: `sheet!${range}`, revision, dense: true,
        values: data.slice(Number(m[1]) - 1, Number(m[3])).map(row => row.slice(0, width)) };
    },
    async writeScheduleCells(_, row, cells) {
      events.push(`write:${row}`); if (timeout) throw new Error("timeout");
      [0, 1, 3, 4].forEach((index, i) => data[row - 1][index] = cells[i].value);
      return { revision: ++revision };
    },
  };
  return { events, executor: createScheduleSheetSyncExecutor({ ledger, sheets }), draft };
}
test("先预留并固化行，再发送和存入真实字段回执", async () => {
  const f = setup(); const result = await f.executor.execute({ operationId: "id", expectedDraft: f.draft });
  assert.deepEqual(f.events, ["reserve", "bind:3", "write:3", "succeeded"]);
  assert.equal(result.attempt.evidence.verification, "row_values");
  assert.equal(result.attempt.evidence.marker, undefined);
});
test("重放不读取或发送；未知结果落账不重试", async () => {
  const replay = setup({ replay: true }); await replay.executor.execute({});
  assert.deepEqual(replay.events, ["reserve"]);
  const unknown = setup({ timeout: true }); await unknown.executor.execute({});
  assert.deepEqual(unknown.events, ["reserve", "bind:3", "write:3", "unknown"]);
});
test("绑定失败为未发送，不能继续写", async () => {
  const f = setup({ bindFails: true }); await assert.rejects(f.executor.execute({}));
  assert.deepEqual(f.events, ["reserve", "bind:3", "not_written"]);
});
