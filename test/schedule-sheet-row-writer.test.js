const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleSheetRowWriter } = require("../src/services/schedule-sheet-row-writer");
const { createLarkSheetsService } = require("../src/services/lark-sheets-service");
function fixture({ region = "left", occupied = false, sparse = false, denied = false, drift = false, mismatch = false, timeout = false } = {}) {
  const target = { spreadsheetToken: "book", sheetId: "sheet", region };
  const draft = { target, scheduledStartAt: "2099-09-11T02:00:00Z", values: { date: "2026-09-11", accountName: "账号", timeRange: "10:00–12:00", hostName: "主播" } };
  let revision = 1, writes = 0, values = Array(7).fill(null);
  if (occupied) values[6] = "截图";
  const sheets = {
    async checkEditPermission() { return { spreadsheetToken: "book", canEdit: !denied }; },
    async getStructure() { return { sheetId: "sheet", revision: drift ? 0 : 1, merged_cells: [] }; },
    async getSheet() { return { sheetId: "sheet", rowCount: 50, columnCount: 20 }; },
    async readRange(_, range) { return { range: `sheet!${range}`, revision, dense: !sparse, values: [values.slice()] }; },
    async listFloatImages() { return { sheetId: "sheet", items: [] }; },
    async writeScheduleCells(t, row, cells) {
      writes++; assert.deepEqual(t, target); assert.equal(row, 12);
      assert.deepEqual(cells.map(c => c.column), region === "left" ? ["A", "B", "D", "E"] : ["I", "J", "L", "M"]);
      if (timeout) throw new Error("network unknown");
      [0, 1, 3, 4].forEach((index, i) => values[index] = cells[i].value);
      if (mismatch) values[4] = "other";
      revision++; return { revision };
    },
  };
  return { writer: createScheduleSheetRowWriter({ sheets }), draft, sheets, writes: () => writes };
}
for (const region of ["left", "right"]) test(`${region} 空行写四格并回读其余三格未动`, async () => {
  const f = fixture({ region }); const result = await f.writer.write({ draft: f.draft, row: 12 });
  assert.equal(result.state, "verified"); assert.equal(f.writes(), 1);
  assert.equal((await f.writer.write({ draft: f.draft, row: 12 })).action, "conflict");
  assert.equal(f.writes(), 1);
});
for (const option of ["occupied", "sparse", "denied", "drift"]) test(`${option} 写前停止`, async () => {
  const f = fixture({ [option]: true }); const result = await f.writer.write({ draft: f.draft, row: 12 });
  assert.equal(result.notDispatched, true); assert.equal(f.writes(), 0);
});
for (const option of ["mismatch", "timeout"]) test(`${option} 结果未知不重试`, async () => {
  const f = fixture({ [option]: true }); const result = await f.writer.write({ draft: f.draft, row: 12 });
  assert.equal(result.state, "unknown"); assert.equal(f.writes(), 1);
});
test("默认适配器无写入能力", async () => {
  const sheets = createLarkSheetsService();
  assert.equal(sheets.writeScheduleCells, undefined);
  await assert.rejects(createScheduleSheetRowWriter({ sheets }).write({ draft: {}, row: 12 }), { code: "SYNC_WRITES_DISABLED" });
});
test("写前读取失败没有发起写入", async () => {
  const f = fixture(); f.sheets.readRange = async () => { throw new Error("read failed"); };
  await assert.rejects(f.writer.write({ draft: f.draft, row: 12 })); assert.equal(f.writes(), 0);
});
test("写前已到开播时刻或缺少时刻，不发起写入", async () => {
  for (const scheduledStartAt of ["2020-01-01T00:00:00Z", undefined]) {
    const f = fixture(); f.draft.scheduledStartAt = scheduledStartAt;
    const result = await f.writer.write({ draft: f.draft, row: 12 });
    assert.equal(result.reason, "already_started"); assert.equal(f.writes(), 0);
  }
});
