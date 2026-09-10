const test = require("node:test");
const assert = require("node:assert/strict");
const { createLarkSheetsService } = require("../src/services/lark-sheets-service");
const target = { spreadsheetToken: "book", sheetId: "sheet" };
const auth = { code: 0, tenant_access_token: "private-token" };
const metadata = { code: 0, data: { sheet: { sheet_id: "sheet", title: "9月", grid_properties: { row_count: 237, column_count: 21 } } } };
const values = () => ({ code: 0, data: { spreadsheetToken: "book", revision: 2, valueRange: { range: "sheet!A1:B2", values: [["日期", null]] } } });
test("认证结束已到开播时刻，不发送写请求", async () => {
  const f = fixture(undefined, { enableWrites: true });
  await assert.rejects(f.service.writeScheduleCells({ ...target, region: "left" }, 12,
    ["A", "B", "D", "E"].map(column => ({ column, row: 12, value: "text" })), { notAfter: 0 }), { code: "LARK_SHEETS_ALREADY_STARTED" });
  assert.equal(f.calls.length, 1);
});

test("显式启用的写适配器仅一次提交四个独立格", async () => {
  for (const region of ["left", "right"]) {
    const cols = region === "left" ? ["A", "B", "D", "E"] : ["I", "J", "L", "M"];
    const responses = cols.map(c => ({ spreadsheetToken: "book", updatedRange: `sheet!${c}12:${c}12`, updatedRows: 1, updatedColumns: 1, updatedCells: 1 }));
    const f = fixture({ code: 0, data: { spreadsheetToken: "book", revision: 3, responses } }, { enableWrites: true });
    const cells = cols.map(column => ({ column, row: 12, value: "text" }));
    assert.deepEqual(await f.service.writeScheduleCells({ ...target, region }, 12, cells), { revision: 3, rangeCount: 4 });
    assert.equal(f.calls[1].url, "https://open.feishu.cn/open-apis/sheets/v2/spreadsheets/book/values_batch_update");
    assert.deepEqual(JSON.parse(f.calls[1].options.body), { valueRanges: cols.map(c => ({ range: `sheet!${c}12:${c}12`, values: [["text"]] })) });
  }
});
test("错误列、行、重复格和公式在发请求前拒绝", async () => {
  for (const mutate of [c => c[2].column = "C", c => c[1].row = 13, c => c[1].column = "A", c => c[0].value = "=1+1", c => c.pop()]) {
    const f = fixture(undefined, { enableWrites: true });
    const cells = ["A", "B", "D", "E"].map(column => ({ column, row: 12, value: "text" })); mutate(cells);
    await assert.rejects(f.service.writeScheduleCells({ ...target, region: "left" }, 12, cells), { code: "LARK_SHEETS_WRITE_INVALID" });
    assert.equal(f.calls.length, 0);
  }
});
test("写入回执缺失不认成功、不重发", async () => {
  const f = fixture({ code: 0, data: {} }, { enableWrites: true });
  await assert.rejects(f.service.writeScheduleCells({ ...target, region: "left" }, 12,
    ["A", "B", "D", "E"].map(column => ({ column, row: 12, value: "text" }))), { code: "LARK_SHEETS_WRITE_RECEIPT_INVALID" });
  assert.equal(f.calls.length, 2);
});

test("已返回的隐藏/冻结字段保留，缺失不默认补值，非法结构拒绝", async () => {
  const payload = structuredClone(metadata);
  payload.data.sheet.hidden = false;
  payload.data.sheet.grid_properties.frozen_row_count = 1;
  payload.data.sheet.grid_properties.frozen_column_count = 0;
  assert.deepEqual((await fixture(payload).service.getSheet(target)).layout,
    { hidden: false, frozen_row_count: 1, frozen_column_count: 0 });
  assert.equal((await fixture(metadata).service.getSheet(target)).layout, undefined);
  for (const mutate of [s => s.hidden = "false", s => s.grid_properties.frozen_row_count = -1,
    s => s.grid_properties.frozen_column_count = 22]) {
    const bad = structuredClone(payload); mutate(bad.data.sheet);
    await assert.rejects(fixture(bad).service.getSheet(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});
function fixture(payload = metadata, extra = {}) {
  const calls = [];
  const service = createLarkSheetsService({ appId: "app", appSecret: "private-secret", targets: [target],
    fetchImpl: async (url, options) => { calls.push({ url, options }); return Response.json(calls.length % 2 ? auth : payload); }, ...extra });
  return { service, calls };
}
test("只暴露读取方法，认证后固定域 GET，不返回凭据", async () => {
  const { service, calls } = fixture();
  assert.deepEqual(Object.keys(service), ["getStructure", "checkEditPermission", "getSheet", "readRange", "listFloatImages"]);
  assert.deepEqual(await service.getSheet(target), { sheetId: "sheet", title: "9月", rowCount: 237, columnCount: 21 });
  assert.deepEqual(calls.map(c => c.options.method), ["POST", "GET"]);
  assert.equal(calls[1].options.redirect, "error");
  assert.equal(calls[1].url, "https://open.feishu.cn/open-apis/sheets/v3/spreadsheets/book/sheets/sheet");
});
test("稀疏响应及空表头保留，不补零、不声明可写", async () => {
  const { service } = fixture(values());
  const result = await service.readRange(target, "A1:B2");
  assert.deepEqual(result.values, [["日期", null]]);
  assert.equal(result.safeToWrite, false);
  assert.equal(result.dense, false);
});
test("非法目标与超限/非矩形范围在认证前拒绝", async () => {
  const { service, calls } = fixture();
  for (const range of ["A:A", "A1", "sheet!A1:B2", "B2:A1", "A0:B1", "A1:Z999", "a1:b2"]) {
    await assert.rejects(service.readRange(target, range), { code: "LARK_SHEETS_RANGE_INVALID" });
  }
  await assert.rejects(service.getSheet({ ...target, sheetId: "other" }), { code: "LARK_SHEETS_TARGET_FORBIDDEN" });
  await assert.rejects(service.getSheet({ ...target, spreadsheetToken: "https://evil" }), { code: "LARK_SHEETS_TARGET_INVALID" });
  assert.equal(calls.length, 0);
});
test("响应的工作簿、范围、尺寸和版本必须吻合", async () => {
  for (const mutate of [d => d.spreadsheetToken = "other", d => d.revision = -1,
    d => d.valueRange.range = "sheet!A1:B1", d => d.valueRange.values = [[1, 2, 3]],
    d => d.valueRange.values = [[], [], []], d => d.valueRange.values = [null]]) {
    const p = values(); mutate(p.data);
    await assert.rejects(fixture(p).service.readRange(target, "A1:B2"), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});
test("元数据身份或网格错误不作为成功", async () => {
  for (const sheet of [{ sheet_id: "other" }, { sheet_id: "sheet", title: "x", grid_properties: { row_count: 0, column_count: 2 } }]) {
    await assert.rejects(fixture({ code: 0, data: { sheet } }).service.getSheet(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});
test("缺配置、无 token 与非 JSON 响应明确拒绝", async () => {
  await assert.rejects(fixture(metadata, { appSecret: "" }).service.getSheet(target), { code: "LARK_SHEETS_NOT_CONFIGURED" });
  await assert.rejects(fixture(metadata, { fetchImpl: async () => Response.json({ code: 0 }) }).service.getSheet(target), { code: "LARK_SHEETS_AUTH_INVALID" });
  await assert.rejects(fixture(metadata, { fetchImpl: async () => new Response("private-secret") }).service.getSheet(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
});
test("网络和业务错误脱敏，不自动重试", async () => {
  for (const fetchImpl of [async () => { throw new Error("private-token private-secret"); }, async () => Response.json({ code: 99991672, msg: "private-secret" })]) {
    await assert.rejects(fixture(metadata, { fetchImpl }).service.getSheet(target), error => {
      assert.doesNotMatch(error.stack + JSON.stringify(error), /private-secret|private-token/);
      assert.equal(error.cause, undefined); return true;
    });
  }
  let count = 0;
  await assert.rejects(fixture(metadata, { fetchImpl: async () => { count++; return new Response("", { status: 429 }); } }).service.getSheet(target), { code: "LARK_SHEETS_RATE_LIMITED" });
  assert.equal(count, 1);
});
test("响应体超 1 MiB 拒绝", async () => {
  await assert.rejects(fixture(metadata, { fetchImpl: async () => new Response("x".repeat(1024 * 1024 + 1)) }).service.getSheet(target), { code: "LARK_SHEETS_RESPONSE_TOO_LARGE" });
});
test("超时会取消请求且返回脱敏错误", async () => {
  const fetchImpl = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("private-token")), { once: true }));
  await assert.rejects(fixture(metadata, { fetchImpl, timeoutMs: 10 }).service.getSheet(target), { code: "LARK_SHEETS_TIMEOUT", status: 504 });
});
test("调用方预先取消，不请求认证", async () => {
  const { service, calls } = fixture();
  await assert.rejects(service.getSheet(target, { signal: AbortSignal.abort() }), { code: "LARK_SHEETS_ABORTED" });
  assert.equal(calls.length, 0);
});

test("真实响应形状的 embed-image 即使文本为空也完整保留", async () => {
  const payload = values();
  const image = { type: "embed-image", text: "", fileToken: "synthetic-image-token", height: 100, width: 200, link: "" };
  payload.data.valueRange.values = [[image, null]];
  const result = await fixture(payload).service.readRange(target, "A1:B2");
  assert.deepEqual(result.values[0][0], image);
  assert.equal(result.safeToWrite, false);
});

test("每次读取返回当次 revision，不缓存先前检查结果", async () => {
  let revision = 2;
  const fetchImpl = async url => {
    if (url.includes("/auth/")) return Response.json(auth);
    const payload = values(); payload.data.revision = revision++;
    return Response.json(payload);
  };
  const { service } = fixture(metadata, { fetchImpl });
  assert.equal((await service.readRange(target, "A1:B2")).revision, 2);
  assert.equal((await service.readRange(target, "A1:B2")).revision, 3);
});

test("上游裁剪范围或未返回 values，不当成空白成功", async () => {
  for (const mutate of [d => d.valueRange.range = "sheet!A1:A1", d => delete d.valueRange.values]) {
    const payload = values(); mutate(payload.data);
    await assert.rejects(fixture(payload).service.readRange(target, "A1:B2"), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});

test("公式模式显式发送参数，空显示值对应的公式不丢失", async () => {
  const payload = values(); payload.data.valueRange.values = [['=IF(1,"",2)', null], [0, false]];
  const { service, calls } = fixture(payload);
  const result = await service.readRange(target, "A1:B2", { formula: true, expectedRevision: 2 });
  assert.match(calls[1].url, /\?valueRenderOption=Formula$/);
  assert.equal(result.renderMode, "formula");
  assert.equal(result.dense, true);
  assert.equal(result.values[0][0], '=IF(1,"",2)');
  assert.equal(result.safeToWrite, false);
});

test("读取版本变化拒绝，非法选项在请求前拒绝", async () => {
  await assert.rejects(fixture(values()).service.readRange(target, "A1:B2", { expectedRevision: 1 }), { code: "LARK_SHEETS_REVISION_CHANGED", status: 409 });
  const { service, calls } = fixture(values());
  for (const options of [{ expectedRevision: null }, { expectedRevision: -1 }, { expectedRevision: "2" }, { formula: "true" }]) {
    await assert.rejects(service.readRange(target, "A1:B2", options), { code: "LARK_SHEETS_READ_OPTIONS_INVALID" });
  }
  assert.equal(calls.length, 0);
});

test("浮动图片查询仅返回位置，不透传图片 token", async () => {
  const item = { float_image_id: "img", float_image_token: "private-token", range: "sheet!G2:G2", width: 100, height: 80, offset_x: 0, offset_y: 3 };
  const { service, calls } = fixture({ code: 0, data: { items: [item] } });
  const result = await service.listFloatImages(target);
  assert.equal(result.items[0].range, "sheet!G2:G2");
  assert.doesNotMatch(JSON.stringify(result), /private-token/);
  assert.equal(result.safeToWrite, false);
  assert.equal(calls[1].url, "https://open.feishu.cn/open-apis/sheets/v3/spreadsheets/book/sheets/sheet/float_images/query");
  assert.deepEqual((await fixture({ code: 0, data: { items: [] } }).service.listFloatImages(target)).items, []);
});

test("浮动图片缺列表、分页、截断、重复身份或位置异常均拒绝", async () => {
  const item = { float_image_id: "img", range: "sheet!A1:A1", width: 1, height: 1, offset_x: 0, offset_y: 0 };
  for (const data of [{}, { items: null }, { items: [], has_more: true }, { items: [], page_token: "next" },
    { items: [], truncated: true }, { items: [item, item] }, { items: [{ ...item, range: "other!A1:A1" }] },
    { items: [{ ...item, width: 0 }] }, { items: [{ ...item, offset_x: -1 }] }]) {
    await assert.rejects(fixture({ code: 0, data }).service.listFloatImages(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});

test("权限查询固定为文档edit，真实false保留，不以HTTP成功放行", async () => {
  for (const canEdit of [true, false]) {
    const { service, calls } = fixture({ code: 0, data: { auth_result: canEdit } });
    assert.deepEqual(await service.checkEditPermission(target), { spreadsheetToken: "book", canEdit });
    assert.equal(calls[1].url, "https://open.feishu.cn/open-apis/drive/v1/permissions/book/members/auth?action=edit&type=sheet");
    assert.equal(calls[1].options.method, "GET");
  }
});

test("权限缺失或非布尔结果拒绝，未知目标请求前拒绝", async () => {
  for (const data of [{}, { auth_result: "true" }, { auth_result: 1 }, { auth_result: null }]) {
    await assert.rejects(fixture({ code: 0, data }).service.checkEditPermission(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
  const { service, calls } = fixture();
  await assert.rejects(service.checkEditPermission({ ...target, sheetId: "other" }), { code: "LARK_SHEETS_TARGET_FORBIDDEN" });
  assert.equal(calls.length, 0);
});

function structurePayload() {
  return { sheet_id: "sheet", sheet_name: "9月", range: "A1:U237", revision: 2,
    hidden_rows: [], hidden_columns: ["I", "J"], merged_cells: [], row_groups: [], column_groups: [], row_heights: [], column_widths: [] };
}
test("结构读取固定invoke_read工具，解析JSON字符串且保留隐藏证据", async () => {
  const { service, calls } = fixture({ code: 0, data: { output: JSON.stringify(structurePayload()) } });
  const result = await service.getStructure(target);
  assert.deepEqual(result.hidden_columns, ["I", "J"]);
  assert.equal(result.revision, 2);
  assert.equal(calls[1].url, "https://open.feishu.cn/open-apis/sheet_ai/v2/spreadsheets/book/tools/invoke_read");
  assert.equal(calls[1].options.method, "POST");
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.tool_name, "get_sheet_structure");
  assert.deepEqual(JSON.parse(body.input), { excel_id: "book", sheet_id: "sheet", info_type: "all" });
});
test("结构编码异常或必要证据缺失均拒绝，不回退为空数组", async () => {
  for (const output of [null, {}, "not-json", "null", "[]"]) {
    await assert.rejects(fixture({ code: 0, data: { output } }).service.getStructure(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
  for (const mutate of [s => delete s.hidden_columns, s => s.sheet_id = "other", s => s.revision = "2",
    s => s.range = "A2:U237", s => s.truncated = true, s => s.has_more = true, s => s.merged_cells = null]) {
    const s = structurePayload(); mutate(s);
    await assert.rejects(fixture({ code: 0, data: { output: JSON.stringify(s) } }).service.getStructure(target), { code: "LARK_SHEETS_RESPONSE_INVALID" });
  }
});
