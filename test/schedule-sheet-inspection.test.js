const test = require("node:test");
const assert = require("node:assert/strict");
const { createLarkSheetsService } = require("../src/services/lark-sheets-service");
const { createScheduleSheetInspectionService } = require("../src/services/schedule-sheet-inspection-service");
const target = { spreadsheetToken: "book", sheetId: "sheet" };
function fixture(change = () => {}) {
  const calls = [];
  let count = 0;
  const sheets = createLarkSheetsService({ appId: "app", appSecret: "secret", targets: [target], fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes("/auth/")) return Response.json({ code: 0, tenant_access_token: "token" });
    let data;
    if (url.includes("/values/")) data = { spreadsheetToken: "book", revision: 2,
      valueRange: { range: "sheet!A1:B1", values: [[url.includes("Formula") ? '=IF(1,"",2)' : "", { type: "embed-image", text: "" }]] } };
    else if (url.includes("float_images")) data = { items: [] };
    else data = { sheet: { sheet_id: "sheet", title: "9月", grid_properties: { row_count: 200, column_count: 20 } } };
    change(data, ++count, url);
    return Response.json({ code: 0, data });
  } });
  return { service: createScheduleSheetInspectionService({ sheets }), calls };
}

test("值/公式/图片证据与前后读一致仍不可写，不伪造完整保护证明", async () => {
  const { service, calls } = fixture();
  const result = await service.inspectRange(target, "A1:B1");
  assert.equal(result.safeToWrite, false);
  assert.equal(result.values[0][1].type, "embed-image");
  assert.equal(result.formulas[0][0], '=IF(1,"",2)');
  assert.deepEqual(result.blockers, ["structure_protection_not_verified", "whole_sheet_scan_not_verified", "write_permission_not_verified"]);
  assert.equal(calls.filter(c => !c.url.includes("/auth/")).length, 6);
  assert.ok(calls.every(c => c.options.method === "GET" || c.url.includes("/auth/")));
});

test("公式读取或最终回读版本变化立即中止，不重试", async () => {
  for (const step of [3, 6]) {
    const { service, calls } = fixture((data, n) => { if (n === step) data.revision = 3; });
    await assert.rejects(service.inspectRange(target, "A1:B1"), { code: "LARK_SHEETS_REVISION_CHANGED" });
    assert.equal(calls.length, step * 2);
  }
});

test("检查期间改名或增删行列，即使值 revision 未变也中止", async () => {
  for (const mutate of [s => s.title = "10月", s => s.grid_properties.row_count++, s => s.grid_properties.column_count++,
    s => s.hidden = true, s => s.grid_properties.frozen_row_count = 1]) {
    const { service } = fixture((data, n) => { if (n === 5) mutate(data.sheet); });
    await assert.rejects(service.inspectRange(target, "A1:B1"), { code: "LARK_SHEETS_STRUCTURE_CHANGED" });
  }
});

test("同 revision 却返回不同值，也拒绝作为一致快照", async () => {
  const { service } = fixture((data, n) => { if (n === 6) data.valueRange.values[0][0] = "人工修改"; });
  await assert.rejects(service.inspectRange(target, "A1:B1"), { code: "LARK_SHEETS_VALUES_CHANGED" });
});

test("稀疏值和浮动图片分别记录阻止项", async () => {
  const { service } = fixture(data => {
    if (data.valueRange) data.valueRange.values = [[""]];
    if (data.items) data.items.push({ float_image_id: "img", range: "sheet!G2:G2", width: 10, height: 10, offset_x: 0, offset_y: 0 });
  });
  const result = await service.inspectRange(target, "A1:B1");
  assert.ok(result.blockers.includes("sparse_range_evidence"));
  assert.ok(result.blockers.includes("floating_images_present"));
  assert.equal(result.safeToWrite, false);
});

test("浮动图片查询不完整或调用取消，不返回成功检查", async () => {
  const { service } = fixture(data => { if (data.items) data.has_more = true; });
  await assert.rejects(service.inspectRange(target, "A1:B1"), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  const cancelled = fixture();
  await assert.rejects(cancelled.service.inspectRange(target, "A1:B1", { signal: AbortSignal.abort() }), { code: "LARK_SHEETS_ABORTED" });
  assert.equal(cancelled.calls.length, 0);
});

function gridFixture({ rows = 237, columns = 21, sparse = false, changeRevision = false, changeGrid = false, canEdit = true, alterStructure = () => {} } = {}) {
  const ranges = [];
  let revision = 2;
  const sheet = { sheetId: "sheet", title: "9月", rowCount: rows, columnCount: columns };
  const sheets = {
    async getStructure() {
      const result = { sheetId: "sheet", title: "9月", range: `A1:${columns === 20 ? "T" : "U"}${rows}`, revision,
        hidden_rows: [], hidden_columns: [], merged_cells: [], row_groups: [], column_groups: [], row_heights: [], column_widths: [] };
      alterStructure(result, ranges.length > 0); return result;
    },
    async checkEditPermission() { return { spreadsheetToken: "book", canEdit }; },
    async getSheet() { return { ...sheet, rowCount: changeGrid && ranges.length > 3 ? rows + 1 : rows }; },
    async readRange(_target, range, options = {}) {
      ranges.push(range);
      if (changeRevision && ranges.length === 4) revision++;
      if (options.expectedRevision !== undefined && options.expectedRevision !== revision) {
        const error = new Error("LARK_SHEETS_REVISION_CHANGED"); error.code = error.message; throw error;
      }
      return { range: `sheet!${range}`, revision, dense: !sparse, values: [[null]], safeToWrite: false };
    },
    async listFloatImages() { return { sheetId: "sheet", items: [] }; },
  };
  return { service: createScheduleSheetInspectionService({ sheets }), ranges };
}

test("整表读取覆盖真实末行末列，不排除隐藏列，不开放写入", async () => {
  const { service, ranges } = gridFixture();
  const result = await service.inspectSheet(target);
  assert.deepEqual(result.coverage, { range: "sheet!A1:U237", requestedCells: 4977, complete: true });
  assert.deepEqual(ranges, ["A1:U237", "A1:U237", "A1:U237", "A1:A1"]);
  assert.equal(result.safeToWrite, false);
  assert.deepEqual(result.blockers, ["write_acceptance_not_verified"]);
  assert.deepEqual(result.warnings, ["protected_ranges_not_verified"]);
});

test("结构范围不符、隐藏列变化、结构版本变化均拒绝", async () => {
  for (const [alterStructure, code] of [
    [s => s.range = "A1:T237", "LARK_SHEETS_EVIDENCE_MISMATCH"],
    [(s, after) => { if (after) s.hidden_columns = ["I"]; }, "LARK_SHEETS_STRUCTURE_CHANGED"],
    [(s, after) => { if (after) s.revision++; }, "LARK_SHEETS_REVISION_CHANGED"],
  ]) await assert.rejects(gridFixture({ alterStructure }).service.inspectSheet(target), { code });
});

test("合并区域保守阻止，结构读取不代表保护范围已验证", async () => {
  const result = await gridFixture({ alterStructure: s => s.merged_cells = ["A1:B1"] }).service.inspectSheet(target);
  assert.ok(result.blockers.includes("merged_cells_present"));
  assert.ok(result.warnings.includes("protected_ranges_not_verified"));
  assert.equal(result.safeToWrite, false);
});

test("文档权限拒绝不能作为可写，权限成功仍需写入验收", async () => {
  const denied = await gridFixture({ canEdit: false }).service.inspectSheet(target);
  assert.ok(denied.blockers.includes("document_edit_denied"));
  assert.equal(denied.safeToWrite, false);
  const allowed = await gridFixture().service.inspectSheet(target);
  assert.equal(allowed.permission.canEdit, true);
  assert.ok(allowed.blockers.includes("write_acceptance_not_verified"));
  assert.equal(allowed.safeToWrite, false);
});

test("超过单批容量时连续分块，末批不越界", async () => {
  const { service, ranges } = gridFixture({ rows: 501, columns: 20 });
  const result = await service.inspectSheet(target);
  assert.deepEqual(result.batches.map(b => b.range), ["sheet!A1:T250", "sheet!A251:T500", "sheet!A501:T501"]);
  assert.equal(ranges.length, 10);
});

test("整表稀疏返回不补空、不声称完整", async () => {
  const { service } = gridFixture({ sparse: true });
  const result = await service.inspectSheet(target);
  assert.equal(result.coverage.complete, false);
  assert.ok(result.blockers.includes("whole_sheet_scan_not_verified"));
  assert.deepEqual(result.batches[0].values, [[null]]);
});

test("跨批或最终版本变化拒绝", async () => {
  for (const rows of [237, 501]) {
    await assert.rejects(gridFixture({ rows, changeRevision: true }).service.inspectSheet(target), { code: "LARK_SHEETS_REVISION_CHANGED" });
  }
});

test("跨批网格变化拒绝", async () => {
  await assert.rejects(gridFixture({ rows: 501, changeGrid: true }).service.inspectSheet(target), { code: "LARK_SHEETS_STRUCTURE_CHANGED" });
});

test("超限网格拒绝，不进行单元格读取", async () => {
  for (const args of [{ rows: 100001, columns: 1 }, { rows: 1, columns: 5001 }, { rows: 0 }]) {
    const { service, ranges } = gridFixture(args);
    await assert.rejects(service.inspectSheet(target), { code: "LARK_SHEETS_SCAN_LIMIT" });
    assert.deepEqual(ranges, []);
  }
});
