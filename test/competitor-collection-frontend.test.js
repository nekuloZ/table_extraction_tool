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

test("手动采集创建后原位显示排队状态，并在有限时间内静默刷新任务状态", () => {
  const view = fs.readFileSync(managementFile, "utf8");

  assert.match(view, /MANUAL_RUN_STATUS_POLL_INTERVAL_MS = 3_000/);
  assert.match(view, /MANUAL_RUN_STATUS_POLL_ATTEMPTS = 30/);
  assert.match(view, /ACTIVE_RUN_STATUSES = new Set\(\["queued", "claimed", "running", "retrying"\]\)/);
  assert.match(view, /runs: \[createdRun, \.\.\.currentData\.runs\.filter/);
  assert.match(view, /load\(\{ quiet: true, background: true \}\)/);
  assert.match(view, /setManualRunStatusPollsRemaining\(MANUAL_RUN_STATUS_POLL_ATTEMPTS\)/);
});

test("目标草稿要求同账号的 ready 会话，并为每个同行目标选择所属品类", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const accounts = [{ id: 7, name: "抖店 A", status: "active", categories: ["智能家居", "汽车用品"] }];
  const sessions = [
    { id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready" },
    { id: 12, accessAccountId: 7, containerId: "container-b", label: "登录失效", status: "needs_login" },
  ];
  const creator = model.validateCollectionTargetDraft({
    douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵", accessAccountId: "7", collectionSessionId: "11",
  }, accounts, sessions);
  assert.deepEqual(creator, {
    douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵", accessAccountId: 7, collectionSessionId: 11,
  });
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "enterprise-1", name: "罗盘企业号", targetKind: "enterprise", industry: "家居生活", accessAccountId: "7", collectionSessionId: "11", primaryCategory: "3C数码",
  }, accounts, sessions), /所属品类/);
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "enterprise-1", targetKind: "enterprise", industry: "家居生活", accessAccountId: "7", collectionSessionId: "11", primaryCategory: "智能家居",
  }, accounts, sessions), /罗盘达人榜单完全一致的账号名/);
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "creator-2", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: "7", collectionSessionId: "12",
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
  assert.equal(stored.version, 3);
  assert.deepEqual(Object.keys(stored.draft).sort(), ["accessAccountId", "collectionSessionId", "douyinAccountId", "industry", "name", "primaryCategory", "subCategory", "targetKind"]);
  assert.equal(model.readCollectionTargetDraft(storage).collectionSessionId, "11");
});

test("行业层级保留历史待归类并支持未来细分", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  assert.equal(model.collectionClassificationLabel({ primaryCategory: "智能家居" }), "待归类 / 智能家居");
  assert.equal(model.collectionClassificationLabel({ industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵" }), "家居生活 / 智能家居 / 智能水泵");
  const [row] = model.buildCollectionTargetRows({
    targets: [{ id: 1, douyinAccountId: "creator-1", industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵", accessAccountId: 7, collectionSessionId: 11 }],
    accounts: [{ id: 7, status: "active", categories: ["智能家居"] }],
    sessions: [{ id: 11, accessAccountId: 7, containerId: "container-a", status: "ready" }],
  });
  assert.equal(row.classificationLabel, "家居生活 / 智能家居 / 智能水泵");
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

test("当前 ready 会话覆盖历史登录错误，目标可直接补抓", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const account = { id: 7, name: "抖店 A", status: "active", categories: ["智能家居"] };
  const session = { id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready", recovery: { state: "AUTH_REQUIRED" } };
  assert.equal(model.collectionSessionRecovery(session).state, "READY");
  const [row] = model.buildCollectionTargetRows({
    accounts: [account], sessions: [session],
    targets: [{ id: 1, douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: 7, collectionSessionId: 11 }],
    runs: [{ id: 21, watchTargetId: 1, status: "login_required", finishedAt: "2026-07-22T23:33:00.000Z" }],
  });
  assert.deepEqual(row.action, { key: "manual", label: "立即采集", reason: "上次检测到登录页，需以当前会话验证为准", priority: 2 });
});

test("当前会话已恢复时，今日历史登录失败不再计为待处理", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const now = new Date("2026-07-23T12:30:00+08:00");
  const runs = [{ id: 21, collectionSessionId: 11, triggerType: "scheduled", businessDate: "2026-07-23", status: "login_required" }];
  assert.equal(model.buildCollectionSummary({ runs, sessions: [{ id: 11, status: "ready" }], now }).needsAttention, 0);
  assert.equal(model.buildCollectionSummary({ runs, sessions: [{ id: 11, status: "needs_login" }], now }).needsAttention, 1);
});

test("历史目标未配置品类时提示补齐，但不阻断可执行会话的手动采集", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const [row] = model.buildCollectionTargetRows({
    accounts: [{ id: 7, name: "抖店 A", status: "active", categories: ["智能家居"] }],
    sessions: [{ id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready" }],
    targets: [{ id: 1, douyinAccountId: "legacy-1", targetKind: "creator", primaryCategory: "", accessAccountId: 7, collectionSessionId: 11 }],
  });
  assert.equal(row.ruleLabel, "待补所属品类");
  assert.equal(row.action.key, "manual");
  assert.equal(row.action.reason, "待补所属品类");
});

test("会话恢复状态为每种原因给出不同的唯一操作", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  assert.deepEqual(model.collectionSessionRecovery({ recovery: { state: "AUTH_REQUIRED" } }).actionLabel, "查看登录恢复步骤");
  assert.deepEqual(model.collectionSessionRecovery({ recovery: { state: "ACCESS_RESTRICTED" } }).actionLabel, "查看受限原因");
  assert.deepEqual(model.collectionSessionRecovery({ recovery: { state: "ROUTE_UNAVAILABLE" } }).actionLabel, "查看路径说明");
  assert.deepEqual(model.collectionSessionRecovery({ recovery: { state: "VERSION_UNSUPPORTED" } }).actionLabel, "查看终端更新步骤");
  assert.equal(model.collectionSessionRecovery({ status: "needs_login" }).state, "AUTH_REQUIRED");
});

test("会话恢复清单只给出终端侧无凭据步骤，并以刷新状态收尾", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const steps = model.collectionSessionRecoverySteps({
    deviceLabel: "运营电脑 A",
    recovery: { state: "VERSION_UNSUPPORTED" },
  });
  assert.equal(steps.length, 4);
  assert.match(steps[0], /运营电脑 A/);
  assert.match(steps[1], /检查更新/);
  assert.match(steps.at(-1), /刷新状态/);
  assert.doesNotMatch(steps.join("\n"), /deviceCredential|identityFingerprint|密码/);
});
