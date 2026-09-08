const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const fs = require("node:fs");
const { webcrypto } = require("node:crypto");
const load = () => import(pathToFileURL(path.join(__dirname, "../frontend/dashboard/src/schedule/accountProductPeriodModel.js")).href);
const rows = [{ productId: 1, startDate: "2026-08-01", endDate: "2026-08-31" },
  { productId: 2, startDate: "2026-09-10", endDate: null }];

test("当前品不从历史或未来推断，边界首尾均包含", async () => {
  const { periodSummary } = await load();
  assert.equal(periodSummary(rows, "2026-08-31").current.productId, 1);
  assert.equal(periodSummary(rows, "2026-09-01").current, null);
  assert.equal(periodSummary(rows, "2026-09-01").next.productId, 2);
  assert.equal(periodSummary(rows, "2026-09-10").current.productId, 2);
});
test("时间段显示缺口但不填补归属，不修改输入", async () => {
  const { periodRows } = await load(); const before = structuredClone(rows);
  const result = periodRows(rows, "2026-09-07");
  assert.deepEqual(result.map(r => r.status), ["历史", "未分类", "待生效"]);
  assert.equal(result[1].startDate, "2026-09-01"); assert.equal(result[1].endDate, "2026-09-09");
  assert.deepEqual(rows, before);
});
test("闰日及相邻段显示不产生虚假缺口", async () => {
  const { periodRows } = await load();
  const result = periodRows([{ productId: 1, startDate: "2024-02-01", endDate: "2024-02-28" },
    { productId: 2, startDate: "2024-03-01", endDate: null }], "2024-02-29");
  assert.equal(result[1].startDate, "2024-02-29"); assert.equal(result[1].endDate, "2024-02-29");
  assert.equal(periodRows([{ ...rows[0], endDate: "2026-09-09" }, rows[1]], "2026-09-07").length, 2);
});
test("账号筛选区分全部 未配置 和失败，按稳定 ID 或名称检索", async () => {
  const { matchesAccount } = await load(); const account = { id: 41, displayName: "水泵大号" };
  assert.ok(matchesAccount(account, null, "41", "all", "2026-09-07"));
  assert.ok(!matchesAccount(account, null, "", "unconfigured", "2026-09-07"));
  assert.ok(matchesAccount(account, { periods: rows }, "水泵", "unconfigured", "2026-09-07"));
  assert.ok(!matchesAccount(account, { periods: rows }, "", "2", "2026-09-07"));
  assert.ok(matchesAccount(account, { periods: rows }, "", "2", "2026-09-10"));
});
test("四类操作只发送契约字段", async () => {
  const { operationFromDraft } = await load();
  for (const type of ["switch", "replace", "clear", "cancel"]) {
    const operation = operationFromDraft({ type, productId: "2", startDate: "2026-09-07", endDate: "2026-09-08", unused: 99 });
    assert.equal("productId" in operation, ["switch", "replace"].includes(type));
    assert.equal("endDate" in operation, ["clear", "replace"].includes(type));
    assert.ok(!("unused" in operation));
  }
});
test("HTTP 非安全上下文仍可生成 v4 UUID，重试由调用方保留原 ID", async () => {
  const { newOperationId } = await load();
  const fallback = { getRandomValues: array => webcrypto.getRandomValues(array) };
  const ids = new Set(Array.from({ length: 100 }, () => newOperationId(fallback)));
  assert.equal(ids.size, 100);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("首次设置与换品忽略旧草稿结束日期，后端开放段衔接而非当天结束", async () => {
  const { operationFromDraft } = await load();
  const { applyPeriodOperation } = require("../src/domain/account-product-period");
  const initial = operationFromDraft({type:"switch",productId:"1",startDate:"2026-09-08",endDate:"2026-09-08"});
  assert.ok(!Object.hasOwn(initial,"endDate"));
  const first = applyPeriodOperation([],initial);
  assert.deepEqual(first,[{productId:1,startDate:"2026-09-08",endDate:null}]);
  assert.deepEqual(applyPeriodOperation(first,operationFromDraft({type:"switch",productId:"2",startDate:"2026-10-01"})),[
    {productId:1,startDate:"2026-09-08",endDate:"2026-09-30"}, {productId:2,startDate:"2026-10-01",endDate:null},
  ]);
});

test("经营品编辑将日常设置与历史维护分开，结束日期仅限有限区间操作", () => {
  const editor = fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/schedule/components/AccountProductPeriodsEditor.jsx"),"utf8");
  assert.match(editor,/current \? "换品" : "设置当前经营品"/);
  assert.match(editor,/<details className="ap-history-actions">/);
  assert.match(editor,/修正历史归属/);
  assert.match(editor,/\["replace", "clear"\]\.includes\(draft.type\) && <label>结束日期/);
  assert.match(editor,/无需填写结束日期/);
  assert.doesNotMatch(editor,/设置换品|补录 \/ 修正/);
});
test("网络/服务端异常是结果待确认，确定性 4xx 可重新预览", async () => {
  const { saveResultUncertain } = await load();
  for (const status of [undefined, 408, 429, 500, 503]) assert.ok(saveResultUncertain({ status }));
  for (const status of [400, 404, 409]) assert.ok(!saveResultUncertain({ status }));
});
