const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const collectionDir = path.join(root, "frontend", "dashboard", "src", "competitors", "collection");
const managementFile = path.join(collectionDir, "CompetitorCollectionManagement.jsx");
const modelFile = path.join(collectionDir, "collectionModel.js");

// 三工作面拆分后，页面源码断言扫描整个 collection 目录的视图文件。
function collectionViewSource() {
  return fs
    .readdirSync(collectionDir)
    .filter((name) => name.endsWith(".jsx"))
    .map((name) => fs.readFileSync(path.join(collectionDir, name), "utf8"))
    .join("\n");
}

test("采集管理消费一致性账本与按目标分页的任务历史，不让网页读取浏览器连接", () => {
  const view = collectionViewSource();
  for (const endpoint of [
    "/api/competitors/collection/sessions",
    "/api/competitors/collection/targets",
    "/api/competitors/collection/dashboard",
    "/api/competitors/collection/events",
  ]) assert.match(view, new RegExp(endpoint.replace(/[/?]/g, "\\$&")));
  assert.match(view, /抖店同行采集会话/);
  assert.match(view, /终端在线 \/ 已登记的独立会话/);
  assert.match(view, /平台类目范围由该抖店的电商罗盘确认/);
  assert.match(view, /\/api\/competitors\/collection\/sessions\/" \+ sessionId \+ "\/categories/);
  assert.doesNotMatch(view, /\/api\/browser-sessions\/connections/);
  assert.doesNotMatch(view, /\/api\/competitors\/collection\/runs\?limit=50/);
  assert.doesNotMatch(view, /固定浏览器来源/);
});

test("同行采集页只保留同行目标与运行记录两个工作面，默认进入目标账本", () => {
  const view = fs.readFileSync(managementFile, "utf8");
  for (const label of ["同行目标", "运行记录"]) {
    assert.match(view, new RegExp(label));
  }
  assert.match(view, /useState\("targets"\)/);
  assert.match(view, /<RunEvidencePanel initialTargetId=\{evidenceTargetId\} \/>/);
  assert.match(view, /role="tablist"/);
  assert.doesNotMatch(view, /TodayDispatchBoard/);
});

test("运行证据面按目标分页加载任务与事件时间线", () => {
  const view = fs.readFileSync(path.join(collectionDir, "RunEvidencePanel.jsx"), "utf8");
  assert.match(view, /targets\/" \+ encodeURIComponent\(targetId\) \+ "\/runs\?/);
  assert.match(view, /RUNS_PAGE_SIZE = 20/);
  assert.match(view, /runId=/);
  assert.match(view, /cursor=/);
  assert.match(view, /nextCursor/);
  assert.match(view, /加载更多/);
  assert.match(view, /collectionRunOutcomeLabel/);
  assert.match(view, /collectionProjectionLabel/);
  assert.match(view, /collectionRunResultPresentation/);
  assert.match(view, /collectionRunSlaPresentation/);
  assert.match(view, /手动补抓/);
  assert.match(view, /retry-projection/);
  assert.match(view, /重试入库/);
});

test("读模型标签映射覆盖恢复动作、需处理原因、事件、业务结果与投影状态", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  assert.equal(model.collectionRecoveryActionLabel("reauthenticate"), "重新登录");
  assert.equal(model.collectionRecoveryActionLabel("check_terminal"), "确认电脑在线");
  assert.equal(model.collectionRecoveryActionLabel("update_terminal"), "升级插件");
  assert.equal(model.collectionRecoveryActionLabel("review_access"), "检查权限");
  assert.equal(model.collectionRecoveryActionLabel("switch_account"), "核对账号");
  assert.equal(model.collectionAttentionReasonLabel("failed"), "采集失败");
  assert.equal(model.collectionAttentionReasonLabel("missed"), "超时未执行");
  assert.equal(model.collectionAttentionReasonLabel("login_required"), "需登录");
  assert.equal(model.collectionAttentionReasonLabel("projection_failed"), "投影失败");
  assert.equal(model.collectionRunEventLabel("run_queued"), "已入队");
  assert.equal(model.collectionRunEventLabel("run_claimed"), "已领取");
  assert.equal(model.collectionRunEventLabel("progress_dispatched"), "已分派");
  assert.equal(model.collectionRunEventLabel("progress_capturing"), "采集中");
  assert.equal(model.collectionRunEventLabel("run_succeeded"), "已完成");
  assert.equal(model.collectionRunEventLabel("run_failed"), "失败");
  assert.equal(model.collectionRunEventLabel("run_retrying"), "重试中");
  assert.equal(model.collectionRunEventLabel("run_missed"), "超时");
  assert.equal(model.collectionRunEventLabel("projection_failed"), "投影失败");
  assert.equal(model.collectionRunEventLabel("session_ready"), "会话就绪");
  assert.equal(model.collectionRunEventLabel("session_needs_login"), "会话需登录");
  assert.equal(model.collectionRunEventLabel("session_unbound"), "会话解绑");
  assert.equal(model.collectionRunOutcomeLabel("completed", "records"), "已取得证据");
  assert.equal(model.collectionRunOutcomeLabel("completed", "no_data"), "平台暂无数据");
  assert.equal(model.collectionRunOutcomeLabel("blocked"), "需处理");
  assert.equal(model.collectionRunOutcomeLabel("failed"), "采集失败");
  assert.equal(model.collectionRunOutcomeLabel("retryable"), "重试中");
  assert.equal(model.collectionProjectionLabel("succeeded"), "已入库");
  assert.equal(model.collectionProjectionLabel("processing"), "入库中");
  assert.equal(model.collectionProjectionLabel("failed"), "投影失败");
  assert.equal(model.collectionProjectionLabel("skipped_no_data"), "空结果跳过");
  assert.equal(model.collectionProjectionLabel("skipped_no_profile"), "未生成档案");
  assert.equal(model.collectionRunLabel("succeeded"), "采集完成");
  assert.equal(model.collectionRunLabel("missed"), "超时未执行");
  assert.deepEqual(model.collectionRunResultPresentation({
    status: "failed", errorCode: "PARSE_FAILED",
    errorMessage: "Cannot access contents of the page. Extension manifest must request permission to access the respective host.",
  }), {
    title: "插件没有当前页面的访问权限",
    detail: "请重新加载最新版插件，并确认扩展已允许访问当前平台页面后再重试。",
    tone: "warning",
  });
  assert.deepEqual(model.collectionRunResultPresentation({
    status: "failed", errorCode: "PARSE_FAILED",
    errorMessage: "A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received",
  }), {
    title: "插件与页面通信中断",
    detail: "请重新加载插件并刷新当前页面，然后重新采集。",
    tone: "warning",
  });
  assert.deepEqual(model.collectionRunResultPresentation({
    status: "succeeded", projectionStatus: "skipped_no_profile",
  }), {
    title: "未生成达人档案",
    detail: "原始采集证据已保存，但页面没有返回可入库的达人档案。",
    tone: "muted",
  });
});

test("会话级 SLA 与资料库投影失败在工作台有各自可操作语义", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  assert.deepEqual(model.collectionRunSlaPresentation({
    status: "queued",
    executionSlaAt: "2026-08-09T04:10:00.000Z",
  }), {
    title: "会话执行时限",
    detail: "按同一会话的排队顺序执行；超过时限仍未完成的每日任务会标记为“超时未执行”。",
    deadlineAt: "2026-08-09T04:10:00.000Z",
    tone: "info",
  });
  assert.equal(model.collectionRunSlaPresentation({ status: "succeeded" }), null);

  const now = new Date("2026-08-09T12:30:00+08:00");
  const summary = model.buildCollectionSummary({
    runs: [{
      id: 1, collectionSessionId: 11, triggerType: "scheduled", businessDate: "2026-08-09",
      status: "succeeded", projectionStatus: "failed",
    }],
    sessions: [{ id: 11, status: "ready" }],
    now,
  });
  assert.equal(summary.scheduledDone, 1);
  assert.equal(summary.needsAttention, 1);
  assert.match(model.collectionRunResultPresentation({ projectionStatus: "failed" }).detail, /重试入库/);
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

test("资料库投影失败会进入对应任务的重试入口，不会诱导重新采集", async () => {
  const view = fs.readFileSync(managementFile, "utf8");
  assert.match(view, /setEvidenceTargetId\(String\(row\.target\.id\)\)/);
  assert.match(view, /<RunEvidencePanel initialTargetId=\{evidenceTargetId\} \/>/);

  const model = await import(pathToFileURL(modelFile).href);
  const [row] = model.buildCollectionTargetRows({
    targets: [{ id: 1, douyinAccountId: "creator-1", platformCategoryPath: { leafId: "pump", nodes: [{ id: "pump", name: "泵" }] }, collectionSessionId: 11 }],
    sessions: [{ id: 11, containerId: "container-a", status: "ready" }],
    runs: [{ id: 2, watchTargetId: 1, status: "succeeded", projectionStatus: "failed" }],
  });
  assert.deepEqual(row.action, { key: "evidence", label: "处理入库失败", reason: "资料库投影失败", priority: 2 });
});

test("当前账本保留会话身份字段时，不把已就绪会话误报为需重新绑定", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const [row] = model.buildCollectionTargetRows({
    targets: [{ id: 1, douyinAccountId: "creator-1", platformCategoryPath: { leafId: "pump", nodes: [{ id: "pump", name: "泵" }] }, collectionSessionId: 11 }],
    sessions: [{ id: 11, sessionId: 11, containerId: "container-a", status: "ready", readiness: { isReady: true } }],
    runs: [],
  });
  assert.equal(row.sessionHealthLabel, "可执行");
  assert.equal(row.action.key, "manual");
});

test("目标草稿只能使用会话已确认的平台叶子类目", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const sessions = [
    { id: 11, containerId: "container-a", label: "运营电脑 A", status: "ready" },
    { id: 12, containerId: "container-b", label: "登录失效", status: "needs_login" },
  ];
  const platformCategoryPath = {
    catalogVersion: "buyin-test", leafId: "pump", confirmedAt: "2026-08-07T00:00:00.000Z",
    nodes: [{ id: "home", parentId: null, name: "智能家居", level: 1 }, { id: "pump", parentId: "home", name: "泵", level: 2 }],
  };
  const creator = model.validateCollectionTargetDraft({
    douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", platformCategoryPath, analysisSegment: "水泵", collectionSessionId: "11",
  }, sessions);
  assert.deepEqual(creator, {
    canonicalPlatformUid: "creator-1", name: "锦汐", targetKind: "creator", platformCategoryPath, analysisSegment: "水泵", collectionSessionId: 11,
  });
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "enterprise-1", name: "罗盘企业号", targetKind: "enterprise", collectionSessionId: "11",
  }, sessions), /平台类目/);
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "enterprise-1", targetKind: "enterprise", collectionSessionId: "11", platformCategoryPath,
  }, sessions), /罗盘达人榜单完全一致的账号名/);
  assert.throws(() => model.validateCollectionTargetDraft({
    douyinAccountId: "creator-2", targetKind: "creator", platformCategoryPath, collectionSessionId: "12",
  }, sessions), /需要登录/);
});

test("目标抽屉把平台类目作为会话确认范围只读展示，不允许人工单选", () => {
  const view = fs.readFileSync(managementFile, "utf8");
  assert.match(view, /会话可搜索的平台类目/);
  assert.match(view, /由所选抖店会话的电商罗盘确认并自动带入，不可手动修改/);
  assert.match(view, /platformCategoryPath: confirmedPath/);
  assert.doesNotMatch(view, /<select value=\{targetDraft\.platformCategoryPath\?\.leafId/);
});

test("企业号在抽屉中必须查询并人工选择稳定 UID，关闭或切换会话会清空旧候选", () => {
  const view = fs.readFileSync(managementFile, "utf8");

  assert.match(view, /identity-lookups/);
  assert.match(view, /由你按账号名、粉丝数和 Author ID 选择实际账号/);
  assert.match(view, /确认实际企业号/);
  assert.match(view, /targetDraft\.targetKind === "enterprise" && !targetDraft\.douyinAccountId/);
  assert.match(view, /setIdentityLookup\(null\); setIdentityLookupPollsRemaining\(0\);/);
  assert.match(view, /drawer\?\.mode !== "target"/);
});

test("企业号查询以服务端过期状态释放轮询锁定，并提示直接重新查询", () => {
  const view = fs.readFileSync(managementFile, "utf8");
  assert.match(view, /IDENTITY_LOOKUP_POLL_ATTEMPTS = 900/);
  assert.match(view, /identityLookup\?\.status === "expired"/);
  assert.match(view, /企业号查询已过期，请重新查询/);
});

test("达人号无法从数字抖音号确认时提示补充达人名，而不误判企业号", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const presentation = model.collectionRunResultPresentation({
    errorCode: "TARGET_IDENTITY_UNCONFIRMED",
  });

  assert.equal(presentation.title, "无法确认达人身份");
  assert.match(presentation.detail, /名称完全一致且唯一/);
});

test("搜索短暂空态在定时重试时不展示为达人身份不匹配", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const presentation = model.collectionRunResultPresentation({
    status: "retrying",
    outcome: "retryable",
    errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
  });

  assert.equal(presentation.title, "搜索结果仍在刷新");
  assert.match(presentation.detail, /自动重试/);
  assert.match(presentation.detail, /请勿重新绑定会话/);
  assert.equal(presentation.tone, "info");
});

test("会话目录的 checkedAt 必须写入同行目标的 confirmedAt", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const path = model.platformCategoryPathFromLeaf({
    catalogVersion: "buyin-test",
    checkedAt: "2026-08-07T10:57:00.000Z",
    nodes: [
      { id: "7", parentId: null, name: "智能家居", level: 1 },
      { id: "1000001145", parentId: "7", name: "机电五金", level: 2 },
    ],
  }, "1000001145");

  assert.equal(path.confirmedAt, "2026-08-07T10:57:00.000Z");
});

test("保存旧目标时用当前会话目录补齐缺失的类目确认时间", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const path = model.refreshPlatformCategoryPath({ leafId: "1000001145", confirmedAt: "" }, {
    catalogVersion: "buyin-test",
    checkedAt: "2026-08-07T11:10:08.188Z",
    nodes: [
      { id: "7", parentId: null, name: "智能家居", level: 1 },
      { id: "1000001142", parentId: "7", name: "五金/工具", level: 2 },
      { id: "1000001145", parentId: "1000001142", name: "机电五金", level: 3 },
    ],
  });

  assert.equal(path.confirmedAt, "2026-08-07T11:10:08.188Z");
  assert.equal(path.catalogVersion, "buyin-test");
});

test("草稿只保存目标和会话 ID，不保存终端或登录信息", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  assert.equal(model.writeCollectionTargetDraft(storage, {
    douyinAccountId: "enterprise-1001", targetKind: "enterprise", collectionSessionId: "11", platformCategoryPath: { leafId: "pump", nodes: [] }, deviceCredential: "must-not-persist",
  }), true);
  const stored = JSON.parse(values.get(model.COLLECTION_TARGET_DRAFT_STORAGE_KEY));
  assert.equal(stored.version, 5);
  assert.deepEqual(Object.keys(stored.draft).sort(), ["analysisSegment", "collectionSessionId", "douyinAccountId", "name", "platformCategoryPath", "targetKind"]);
  assert.equal(model.readCollectionTargetDraft(storage).collectionSessionId, "11");
});

test("平台类目路径优先展示，并保留历史待归类", async () => {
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
    targets: [{ id: 1, douyinAccountId: "enterprise-1", targetKind: "enterprise", platformCategoryPath: { leafId: "pump", nodes: [{ id: "pump", name: "泵" }] }, accessAccountId: 7, collectionSessionId: 11 }],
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
    targets: [{ id: 1, douyinAccountId: "creator-1", targetKind: "creator", platformCategoryPath: { leafId: "pump", nodes: [{ id: "pump", name: "泵" }] }, accessAccountId: 7, collectionSessionId: 11 }],
    runs: [{ id: 21, watchTargetId: 1, status: "login_required", finishedAt: "2026-07-22T23:33:00.000Z" }],
  });
  assert.deepEqual(row.action, { key: "manual", label: "立即采集", reason: "上次检测到登录页；可补抓，登录是否恢复由本次执行确认", priority: 2 });
});

test("新连接契约区分在线与登录；在线和离线都能发布补抓，停用仍阻止", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const session = { id: 11, containerId: "container-a", protocolVersion: 3, status: "needs_login", canRequestCollection: true, connection: { online: true, lastReceivedAt: "2026-09-07T06:00:00Z" } };
  const rows = () => model.buildCollectionTargetRows({ sessions: [session], targets: [{ id: 1, collectionSessionId: 11, platformCategoryPath: { leafId: "pump" } }], runs: [{ id: 21, watchTargetId: 1, status: "login_required" }] });
  assert.equal(rows()[0].sessionHealthLabel, "终端在线");
  assert.equal(rows()[0].sessionLastReceivedAt, session.connection.lastReceivedAt);
  assert.equal(rows()[0].action.key, "manual");
  session.connection.online = false;
  assert.equal(rows()[0].sessionHealthLabel, "终端离线");
  assert.equal(rows()[0].action.key, "manual");
  session.canRequestCollection = false;
  session.status = "disabled";
  assert.equal(rows()[0].action.key, "session");
  const view = collectionViewSource();
  assert.match(view, /visibilitychange/);
  assert.match(view, /addEventListener\("focus"/);
  assert.match(view, /最近服务端确认/);
});

test("当前会话已恢复时，今日历史登录失败不再计为待处理", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const now = new Date("2026-07-23T12:30:00+08:00");
  const runs = [{ id: 21, collectionSessionId: 11, triggerType: "scheduled", businessDate: "2026-07-23", status: "login_required" }];
  assert.equal(model.buildCollectionSummary({ runs, sessions: [{ id: 11, status: "ready" }], now }).needsAttention, 0);
  assert.equal(model.buildCollectionSummary({ runs, sessions: [{ id: 11, status: "needs_login" }], now }).needsAttention, 1);
});

test("历史目标未配置品类时优先要求补齐配置", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const [row] = model.buildCollectionTargetRows({
    accounts: [{ id: 7, name: "抖店 A", status: "active", categories: ["智能家居"] }],
    sessions: [{ id: 11, accessAccountId: 7, containerId: "container-a", label: "运营电脑 A", status: "ready" }],
    targets: [{ id: 1, douyinAccountId: "legacy-1", targetKind: "creator", primaryCategory: "", accessAccountId: 7, collectionSessionId: 11 }],
  });
  assert.equal(row.ruleLabel, "待归类");
  assert.equal(row.action.key, "edit");
  assert.equal(row.action.reason, "待补平台类目");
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
