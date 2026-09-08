const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../frontend/dashboard/src/comparison/components/DataTable.jsx"), "utf8");
const helpers = source.slice(source.indexOf("function createDefaultState("), source.indexOf("function readColumnState("));
const context = vm.createContext({ isColumnFixedByDefault: col => col.fixed });
vm.runInContext(helpers, context);
const columns = [{ key: "account", fixed: true, fixedLocked: true }, { key: "trafficVolume" }, { key: "traffic" }, { key: "business" }, { key: "quality" }, { key: "delivery" }];
const plain = value => JSON.parse(JSON.stringify(value));

test("账号默认顺序升级只替换旧顺序，保留隐藏和固定并显示新列", () => {
  const next = context.mergeColumnState({ order: ["account", "business", "traffic", "quality", "delivery"], hidden: ["quality"], fixed: ["account"] }, columns, "traffic-v1");
  assert.deepEqual(plain(next.order), columns.map(col => col.key));
  assert.deepEqual(plain(next.hidden), ["quality"]);
  assert.deepEqual(plain(next.fixed), ["account"]);
  assert.equal(next.orderVersion, "traffic-v1");
});

test("升级后的手动顺序和恢复默认均带版本，重读不会反复重置", () => {
  const order = ["account", "delivery", "trafficVolume", "traffic", "business", "quality"];
  const next = context.mergeColumnState({ order, orderVersion: "traffic-v1", hidden: [], fixed: ["account"] }, columns, "traffic-v1");
  assert.deepEqual(plain(next.order), order);
  assert.equal(context.createDefaultState(columns, "traffic-v1").orderVersion, "traffic-v1");
});

test("未开启顺序版本的其他表格保持原有偏好合并方式", () => {
  const next = context.mergeColumnState({ order: ["business", "account"], hidden: [], fixed: [] }, columns);
  assert.deepEqual(plain(next.order).slice(0, 2), ["business", "account"]);
  assert.equal(Object.hasOwn(next, "orderVersion"), false);
});

test("两个账号来源默认列均按流量、成交、退款、消耗排列", () => {
  const table = fs.readFileSync(path.join(__dirname, "../frontend/dashboard/src/comparison/components/AccountComparisonTable.jsx"), "utf8");
  vm.runInContext(table.slice(table.indexOf("function metricSpec("), table.indexOf("export default")), context);
  assert.deepEqual(plain(context.metricSpec("live").map(col => col.key)), ["trafficVolume", "traffic", "business", "orders", "quality", "delivery", "roi"]);
  assert.deepEqual(plain(context.metricSpec("qianchuan").map(col => col.key)), ["trafficVolume", "traffic", "orders", "quality", "delivery", "cost"]);
  assert.match(table, /columnOrderVersion="account-traffic-first-v1"/);
});
