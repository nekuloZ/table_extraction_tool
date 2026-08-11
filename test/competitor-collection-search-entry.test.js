const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const managementFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "collection",
  "CompetitorCollectionManagement.jsx"
);
const modelFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "collection",
  "collectionModel.js"
);
const ledgerFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "collection",
  "CollectionTargetLedger.jsx"
);

test("同行采集首页允许达人号预填，并让企业号在抽屉内按名称确认身份", async () => {
  const source = fs.readFileSync(managementFile, "utf-8");
  const model = await import(pathToFileURL(modelFile).href);

  assert.match(source, /预填抖音号（可选）/);
  assert.match(source, /开始配置/);
  assert.match(source, /onSubmit=\{startTargetSetup\}/);
  assert.match(source, /企业号下一步按罗盘账号名查询/);
  assert.match(source, /openTargetDrawer\(null, \{ douyinAccountId \}\)/);

  assert.equal(
    model.createCollectionTargetDraft(null, { douyinAccountId: "  competitor-1001  " }).douyinAccountId,
    "competitor-1001"
  );
});

test("同行采集管理复用共享表格，并把会话登录留在采集终端", () => {
  const source = [
    fs.readFileSync(managementFile, "utf-8"),
    fs.readFileSync(ledgerFile, "utf-8"),
  ].join("\n");

  for (const fragment of [
    'import DataTable from "../../comparison/components/DataTable"',
    "CollectionTargetLedger",
    "buildCollectionReadiness",
    "buildCollectionTargetRows",
    "readCollectionTargetDraft",
    "writeCollectionTargetDraft",
    "clearCollectionTargetDraft",
    'tableId="competitor-collection-targets"',
    "getSubRows={(row) => row.detailRows || []}",
    "setHighlightedTargetId(savedTarget.id)",
    "刷新可用会话并继续配置",
    "查看待处理",
    "更多同行操作",
    "min-h-11",
    "h-11 w-11",
  ]) {
    assert.ok(source.includes(fragment), "missing " + fragment);
  }
});
