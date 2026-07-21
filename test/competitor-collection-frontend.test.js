const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const managementFile = path.join(root, "frontend", "dashboard", "src", "competitors", "collection", "CompetitorCollectionManagement.jsx");
const modelFile = path.join(root, "frontend", "dashboard", "src", "competitors", "collection", "collectionModel.js");

test("采集管理只使用抖店同行采集会话，不让网页选择 Buyin 或罗盘来源", () => {
  const view = fs.readFileSync(managementFile, "utf8");
  for (const endpoint of [
    "/api/competitors/collection/access-accounts",
    "/api/competitors/collection/sessions",
    "/api/competitors/collection/targets",
    "/api/competitors/collection/health",
    "/api/competitors/collection/runs?limit=50",
  ]) assert.match(view, new RegExp(endpoint.replace(/[/?]/g, "\\$&")));
  assert.match(view, /抖店同行采集会话/);
  assert.match(view, /达人和企业会自动打开不同查询页面/);
  assert.doesNotMatch(view, /\/api\/browser-sessions\/connections/);
  assert.doesNotMatch(view, /固定浏览器来源/);
});

test("目标草稿要求同账号的 ready 会话，企业号仍只允许一个主品类", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const accounts = [{ id: 7, name: "抖店 A", status: "active", categories: ["智能家居", "汽车用品"] }];
  const sessions = [
    { id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready" },
    { id: 12, accessAccountId: 7, containerId: "container-b", label: "登录失效", status: "needs_login" },
  ];
  const creator = model.validateCollectionTargetDraft({
    douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", accessAccountId: "7", collectionSessionId: "11",
  }, accounts, sessions);
  assert.deepEqual(creator, {
    douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", primaryCategory: "", accessAccountId: 7, collectionSessionId: 11,
  });
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "enterprise-1", targetKind: "enterprise", accessAccountId: "7", collectionSessionId: "11", primaryCategory: "3C数码",
  }, accounts, sessions), /主品类/);
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "creator-2", targetKind: "creator", accessAccountId: "7", collectionSessionId: "12",
  }, accounts, sessions), /需要登录/);
});

test("草稿只保存目标、账号和会话 ID，不保存终端或登录信息", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  assert.equal(model.writeCollectionTargetDraft(storage, {
    douyinAccountId: "enterprise-1001", targetKind: "enterprise", primaryCategory: "智能家居", accessAccountId: "7", collectionSessionId: "11", deviceCredential: "must-not-persist",
  }), true);
  const stored = JSON.parse(values.get(model.COLLECTION_TARGET_DRAFT_STORAGE_KEY));
  assert.equal(stored.version, 2);
  assert.deepEqual(Object.keys(stored.draft).sort(), ["accessAccountId", "collectionSessionId", "douyinAccountId", "name", "primaryCategory", "targetKind"]);
  assert.equal(model.readCollectionTargetDraft(storage).collectionSessionId, "11");
});

test("健康状态和目标行都以会话为执行边界", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const account = { id: 7, name: "抖店 A", status: "active", categories: ["智能家居"] };
  const session = { id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready" };
  assert.equal(model.buildCollectionReadiness({ accounts: [account] }).key, "needs_session");
  assert.equal(model.buildCollectionReadiness({ accounts: [account], sessions: [session] }).key, "ready_to_add");
  const rows = model.buildCollectionTargetRows({
    accounts: [account], sessions: [session],
    targets: [{ id: 1, douyinAccountId: "enterprise-1", targetKind: "enterprise", primaryCategory: "智能家居", accessAccountId: 7, collectionSessionId: 11 }],
    runs: [{ id: 21, watchTargetId: 1, status: "succeeded", finishedAt: "2026-07-19T00:10:00.000Z", resultSnapshot: { records: [{}, {}] } }],
  });
  assert.equal(rows[0].sessionHealthLabel, "可执行");
  assert.equal(rows[0].action.key, "manual");
  assert.equal(rows[0].recordCount, 2);
});
