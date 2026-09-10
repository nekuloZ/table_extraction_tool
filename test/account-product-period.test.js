const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeProductName, normalizePeriods, applyPeriodOperation } = require("../src/domain/account-product-period");
const p = (productId, startDate, endDate = null) => ({ productId, startDate, endDate });
const apply = (periods, operation) => applyPeriodOperation(periods, operation, { today: "2026-09-07" });
const code = (value) => (error) => error.code === value;

test("字典名称去首尾空白，保留展示大小写", () => {
  assert.equal(normalizeProductName("  水泵  "), "水泵");
  assert.equal(normalizeProductName("Pump A"), "Pump A");
});
for (const name of ["", " \t\n", null, 42, "品".repeat(31)]) {
  test("拒绝空白/非字符串/超长品名 " + JSON.stringify(name), () => {
    assert.throws(() => normalizeProductName(name), code("PRODUCT_NAME_INVALID"));
  });
}
test("日期串与上海 Date 相同，规范化排序但不修改输入", () => {
  const rows = [p("2", "2026-09-11"), p(1, new Date("2026-09-09T16:00:00Z"), "2026-09-10")];
  const original = structuredClone(rows);
  assert.deepEqual(normalizePeriods(rows), [p(1, "2026-09-10", "2026-09-10"), p(2, "2026-09-11")]);
  assert.deepEqual(rows, original);
});
for (const date of ["2026-02-29", "2026-13-01", "2026-9-01", "2026-09-01T00:00:00Z", "0000-01-01", new Date(NaN)]) {
  test("严格拒绝无效日期 " + String(date), () => assert.throws(
    () => normalizePeriods([p(1, date)]), code("PRODUCT_PERIOD_DATE_INVALID")));
}
test("拒绝反向、重叠及开放段后的记录", () => {
  assert.throws(() => normalizePeriods([p(1, "2026-09-10", "2026-09-09")]), code("PRODUCT_PERIOD_RANGE_INVALID"));
  for (const rows of [
    [p(1,"2026-09-01","2026-09-10"),p(2,"2026-09-10")],
    [p(1,"2026-09-01"),p(2,"2026-09-10")],
  ]) assert.throws(() => normalizePeriods(rows), code("PRODUCT_PERIOD_OVERLAP"));
});
test("拒绝无效品ID与非数组输入", () => {
  for (const id of [null, 0, -1, true, 1.1, "1x"]) {
    assert.throws(() => normalizePeriods([p(id, "2026-09-01")]), code("PRODUCT_ID_INVALID"));
  }
  assert.throws(() => normalizePeriods(null), code("PRODUCT_PERIODS_INVALID"));
});
test("历史范围修正保留两侧，输入不变", () => {
  const before = [p(1,"2026-08-01","2026-08-31")];
  assert.deepEqual(apply(before,{type:"replace",productId:2,startDate:"2026-08-10",endDate:"2026-08-20"}),
    [p(1,"2026-08-01","2026-08-09"),p(2,"2026-08-10","2026-08-20"),p(1,"2026-08-21","2026-08-31")]);
  assert.deepEqual(before,[p(1,"2026-08-01","2026-08-31")]);
});
test("有限未来插入保留后续计划", () => {
  assert.deepEqual(apply([p(1,"2026-09-01","2026-09-14"),p(2,"2026-09-15")],
    {type:"replace",productId:3,startDate:"2026-09-10",endDate:"2026-09-14"}),
    [p(1,"2026-09-01","2026-09-09"),p(3,"2026-09-10","2026-09-14"),p(2,"2026-09-15")]);
});
test("替换跨多个段及缺口，只改变指定范围", () => {
  assert.deepEqual(apply([p(1,"2026-09-01","2026-09-03"),p(2,"2026-09-05","2026-09-08"),p(3,"2026-09-10")],
    {type:"replace",productId:4,startDate:"2026-09-02",endDate:"2026-09-11"}),
    [p(1,"2026-09-01","2026-09-01"),p(4,"2026-09-02","2026-09-11"),p(3,"2026-09-12")]);
});
test("清除只留未分类，不延续前品", () => {
  assert.deepEqual(apply([p(1,"2026-09-01")],{type:"clear",startDate:"2026-09-10",endDate:"2026-09-20"}),
    [p(1,"2026-09-01","2026-09-09"),p(1,"2026-09-21")]);
  assert.deepEqual(apply([],{type:"clear",startDate:"2026-09-10",endDate:"2026-09-20"}),[]);
});
test("月末、年末、闰日范围切分", () => {
  for(const [start,end,left,right] of [
    ["2026-12-31","2027-01-01","2026-12-30","2027-01-02"],
    ["2024-02-29","2024-02-29","2024-02-28","2024-03-01"],
  ]) assert.deepEqual(apply([p(1,"2024-01-01")],{type:"replace",productId:2,startDate:start,endDate:end}),
    [p(1,"2024-01-01",left),p(2,start,end),p(1,right)]);
});
test("换品当天属于新品，前品截止前一天", () => {
  assert.deepEqual(apply([p(1,"2026-09-01")],{type:"switch",productId:2,startDate:"2026-09-10"}),
    [p(1,"2026-09-01","2026-09-09"),p(2,"2026-09-10")]);
  assert.deepEqual(apply([],{type:"switch",productId:2,startDate:"2026-09-10"}),[p(2,"2026-09-10")]);
});
test("换品不能静默覆盖未来计划，错误保留冲突段", () => {
  assert.throws(() => apply([p(1,"2026-09-01","2026-09-14"),p(2,"2026-09-15")],
    {type:"switch",productId:3,startDate:"2026-09-10"}),
    error => error.code==="PRODUCT_PERIOD_FUTURE_CONFLICT" && error.conflicts[0].startDate==="2026-09-15");
});
test("取消未来换品延续相邻前段，保留下一计划", () => {
  assert.deepEqual(apply([p(1,"2026-09-01","2026-09-09"),p(2,"2026-09-10","2026-09-14"),p(3,"2026-09-15")],
    {type:"cancel",startDate:"2026-09-10"}),
    [p(1,"2026-09-01","2026-09-14"),p(3,"2026-09-15")]);
  assert.deepEqual(apply([p(1,"2026-09-01","2026-09-09"),p(2,"2026-09-10")],
    {type:"cancel",startDate:"2026-09-10"}),[p(1,"2026-09-01")]);
});
test("取消不借非相邻前段，不取消已生效段", () => {
  for(const rows of [[p(2,"2026-09-10")],[p(1,"2026-09-01","2026-09-08"),p(2,"2026-09-10")]]) {
    assert.throws(() => apply(rows,{type:"cancel",startDate:"2026-09-10"}),code("PRODUCT_PERIOD_NO_PREDECESSOR"));
  }
  assert.throws(() => apply([p(1,"2026-09-01","2026-09-06"),p(2,"2026-09-07")],
    {type:"cancel",startDate:"2026-09-07"}),code("PRODUCT_PERIOD_NOT_FUTURE"));
  assert.throws(() => apply([],{type:"cancel",startDate:"2026-09-10"}),code("PRODUCT_PERIOD_NOT_FOUND"));
});
test("范围操作必须明确首尾日期，拒绝未知操作", () => {
  for(const type of ["clear","replace"]) assert.throws(
    () => apply([],{type,productId:1,startDate:"2026-09-10"}),code("PRODUCT_PERIOD_DATE_INVALID"));
  assert.throws(() => apply([],{type:"delete"}),code("PRODUCT_PERIOD_OPERATION_INVALID"));
});
test("重复相同替换结果稳定，不自动合并未修改相邻同品段", () => {
  const op={type:"replace",productId:1,startDate:"2026-09-10",endDate:"2026-09-20"};
  const after=apply([p(1,"2026-09-01")],op);
  assert.deepEqual(apply(after,op),after);
  assert.equal(after.length,3);
});

test("清除至最大业务日期不创建越界右段", () => {
  assert.deepEqual(apply([p(1,"9999-01-01")],
    {type:"clear",startDate:"9999-12-01",endDate:"9999-12-31"}),
    [p(1,"9999-01-01","9999-11-30")]);
});
test("穷举月内范围，替换/清除不改变范围外逐日归属", () => {
  const rows=[p(1,"2026-09-01","2026-09-06"),p(2,"2026-09-09","2026-09-18"),p(3,"2026-09-22")];
  const date = day => "2026-09-" + String(day).padStart(2,"0");
  const lookup = (list, day) => list.filter(row=>row.startDate<=day && (!row.endDate || row.endDate>=day));
  for(let start=1;start<=30;start++) for(let end=start;end<=30;end++) for(const type of ["replace","clear"]) {
    const after=apply(rows,{type,productId:4,startDate:date(start),endDate:date(end)});
    for(let day=1;day<=30;day++) {
      const matches=lookup(after,date(day));
      assert.ok(matches.length<=1);
      const expected=day>=start && day<=end ? (type==="replace"?4:null) : (lookup(rows,date(day))[0]?.productId ?? null);
      assert.equal(matches[0]?.productId ?? null,expected,JSON.stringify({start,end,day,type}));
    }
  }
});
test("repository 的复合写操作必须提供事务 client", async () => {
  const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
  const pool={ query(){ throw new Error("must not query pool"); } };
  const repo=createAccountProductPeriodRepository(pool);
  await assert.rejects(repo.replacePeriods(1,[]),/TRANSACTION_CLIENT_REQUIRED/);
  await assert.rejects(repo.advanceRevision(1,0),/TRANSACTION_CLIENT_REQUIRED/);
  await assert.rejects(repo.appendChange({}),/TRANSACTION_CLIENT_REQUIRED/);
  await assert.rejects(repo.getAccount(1,{forUpdate:true}),/TRANSACTION_CLIENT_REQUIRED/);
});
test("repository 参数化 SQL 且显式 client 不回落连接池，非法范围在删除前拒绝", async () => {
  const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
  const calls=[];
  const client={async query(sql,values){ calls.push({sql,values}); return {rows:[]}; }};
  const repo=createAccountProductPeriodRepository({query(){throw new Error("pool fallback");}});
  await repo.listPeriods(12,{client});
  await repo.getAccount(12,{client,forUpdate:true});
  await repo.replacePeriods(12,[p(1,"2026-09-01")],{client});
  assert.deepEqual(calls.map(c=>c.values[0]),[12,12,12,12]);
  assert.match(calls[1].sql,/FOR UPDATE/);
  assert.match(calls[3].sql,/jsonb_to_recordset\(\$2::jsonb\)/);
  const count=calls.length;
  await assert.rejects(repo.replacePeriods(12,[p(1,"bad")],{client}),code("PRODUCT_PERIOD_DATE_INVALID"));
  assert.equal(calls.length,count);
});
test("database factory 注册经营品 repository；迁移仅追加结构，不推断真实归属", () => {
  const { createDatabase } = require("../src/db");
  assert.equal(typeof createDatabase({pool:{}}).accountProductPeriodRepository.listPeriods,"function");
  const { MIGRATION_GROUPS } = require("../src/db/migrations");
  const group=MIGRATION_GROUPS.find(item => item.name === "account_product_periods");
  assert.ok(group);
  assert.ok(MIGRATION_GROUPS.indexOf(group) > MIGRATION_GROUPS.findIndex(item => item.name === "comparison_accounts"));
  const sql=group.migrations.join("\n");
  assert.match(sql,/daterange\(start_date, end_date, '\[\]'\)/);
  assert.match(sql,/operation_id UUID PRIMARY KEY/);
  assert.match(sql,/UNIQUE \(account_id, after_revision\)/);
  assert.doesNotMatch(sql,/INSERT INTO|UPDATE live_data_sheets|UPDATE qianchuan_data_sheets|UPDATE schedule_entries/);
});
