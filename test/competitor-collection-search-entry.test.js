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

test("同行采集首页将抖音号入口作为唯一主操作，并把输入带入配置抽屉", async () => {
  const source = fs.readFileSync(managementFile, "utf-8");
  const model = await import(pathToFileURL(modelFile).href);

  assert.match(source, /同行抖音号/);
  assert.match(source, /开始配置采集/);
  assert.match(source, /onSubmit=\{startTargetSetup\}/);
  assert.match(source, /请输入要添加的同行抖音号/);
  assert.match(source, /openTargetDrawer\(null, \{ douyinAccountId \}\)/);

  assert.equal(
    model.createCollectionTargetDraft(null, { douyinAccountId: "  competitor-1001  " }).douyinAccountId,
    "competitor-1001"
  );
});
