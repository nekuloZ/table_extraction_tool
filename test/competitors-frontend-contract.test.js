const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const viewFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "views",
  "CompetitorsView.jsx"
);
const analysisWorkspaceFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "CompetitorAnalysisWorkspace.jsx"
);
const analysisDataFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "useCompetitorAnalysisData.js"
);
const analysisTableFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "competitorAnalysisTable.jsx"
);
const noteDialogFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "CompetitorNoteDialog.jsx"
);
const modelFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "competitorTableModel.js"
);

const fixtureFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "demo",
  "fixtures",
  "competitors.js"
);

test("同行路由壳保持两个工作面挂载，并保留 Tab 返回状态", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /CompetitorAnalysisWorkspace/);
  assert.match(view, /CompetitorCollectionManagement/);
  assert.match(view, /role="tablist"/);
  assert.match(view, /role="tabpanel"/);
  assert.match(view, /tabIndex=\{isActive \? 0 : -1\}/);
  assert.match(view, /ArrowRight|ArrowLeft|Home|End/);
  assert.match(view, /aria-controls=\{tab\.panelId\}/);
  assert.match(view, /hidden=\{!isAnalysis\}/);
  assert.match(view, /hidden=\{isAnalysis\}/);
  assert.match(view, /onOpenCollection=\{openCollection\}/);
  assert.doesNotMatch(view, /\{isAnalysis \? null : <CompetitorCollectionManagement \/>\}/);
  assert.doesNotMatch(view, /api\.get\("\/api\/competitors/);
  assert.doesNotMatch(view, /<DataTable\b/);
  assert.doesNotMatch(view, /deleteProfile|clearCompetitorData|CompetitorTaskDrawer/);
});

test("同行分析复用直播对比的宽屏正文，采集管理保留原有宽度", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /layoutWidthClass = isAnalysis \? "max-w-\[1680px\]" : "max-w-7xl"/);
  assert.match(view, /className=\{`mx-auto flex \$\{layoutWidthClass\} w-full flex-col gap-4 md:gap-5`\}/);
});
test("同行分析复用 DataTable，并按确认版展示父行和单场证据", () => {
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");
  const table = fs.readFileSync(analysisTableFile, "utf8");
  const dataTable = fs.readFileSync(
    path.join(root, "frontend", "dashboard", "src", "comparison", "components", "DataTable.jsx"),
    "utf8"
  );

  assert.equal((workspace.match(/<DataTable\b/g) || []).length, 1);
  assert.match(workspace, /tableId="competitor-analysis-wave4"/);
  assert.match(workspace, /getSubRows/);
  assert.match(workspace, /renderExpandedContent/);
  assert.match(workspace, /showExpandToggle=\{false\}/);
  assert.match(workspace, /同行分析/);
  assert.match(workspace, /真实样本摘要/);
  assert.match(workspace, /场次完整率/);
  assert.match(workspace, /全部实际品类/);
  assert.doesNotMatch(workspace, /PlatformCategoryCascade|platformCategoryFilter|平台类目/);
  assert.doesNotMatch(workspace, /找同类产品|filterCompetitorProductRows|buildCompetitorProductOptions/);
  assert.match(workspace, /CompetitorNoteDialog/);
  assert.match(workspace, /buildCompetitorAnalysisSummary/);
  assert.match(workspace, /filterCompetitorAnalysisRows/);
  assert.match(workspace, /搜索达人名称或抖音号/);
  assert.match(workspace, /expandedProfileKey/);
  assert.match(workspace, /canFilterClassification/);
  assert.match(workspace, /classificationState/);
  assert.match(workspace, /sceneSort/);
  for (const label of ["达人 / 实际品类", "场次 / 最近开播", "累计曝光", "累计观看", "累计成交", "观看→成交", "峰值 / 均在线", "完整状态", "证据", "观看 / 曝光", "成交 / 观看", "成交 / 小时", "商品数"]) {
    assert.match(table, new RegExp(label));
  }
  assert.match(table, /PencilLine|备注/);
  assert.match(table, /原始字段 \+ 复算指标/);
  assert.match(table, /productsText/);
  assert.match(dataTable, /renderExpandedContent/);
  assert.match(dataTable, /showExpandToggle/);
  const noteDialog = fs.readFileSync(noteDialogFile, "utf8");
  assert.match(noteDialog, /账号备注/);
  assert.match(noteDialog, /maxLength=\{500\}/);
  assert.match(noteDialog, /不参与同类产品筛选/);
  assert.doesNotMatch(table, /api\.delete|deleteProfile|Trash2|商品标签|profileTagEditor/);
});
test("同行分析读取模型区分初始失败、空态、部分结果与保留旧数据的刷新失败", () => {
  const data = fs.readFileSync(analysisDataFile, "utf8");
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");

  assert.match(data, /COMPETITOR_ANALYSIS_VIEW_STATES/);
  for (const state of ["loading", "initial_error", "empty", "partial", "success", "stale"]) {
    assert.match(data, new RegExp(`"${state}"`));
  }
  assert.match(data, /Promise\.allSettled/);
  assert.match(data, /\/api\/competitors\/profiles/);
  assert.match(data, /\/api\/competitors\/sessions/);
  assert.match(data, /\/api\/competitors\/collection\/targets/);
  assert.match(data, /COMPETITOR_CLASSIFICATION_STATES/);
  assert.match(data, /"initial_unavailable"/);
  assert.match(data, /classificationTargetsRef/);
  assert.match(data, /hasSuccessfulClassificationRef/);
  assert.match(data, /hasPreviousData \? "stale" : "initial_error"/);
  assert.match(data, /saveProfileNote/);
  assert.match(data, /\/profiles\/\$\{encodeURIComponent\(profileUid\)\}\/note/);
  assert.match(workspace, /data-view-state=\{viewState\}/);
  assert.match(workspace, /viewState !== "partial" && viewState !== "stale"/);
  assert.match(workspace, /同行数据暂时无法读取/);
  assert.match(workspace, /当前实际品类范围没有直播证据/);
  assert.match(workspace, /重试读取/);
});
test("同行分析只按稳定抖音号关联实际品类，未配置实际品类保持待分类", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      { uid: "mapped", name: "已归类达人", douyinAccountId: "douyin-1", sourceKeyword: "旧关键词-a" },
      { uid: "keyword-collision", name: "关键词碰撞达人", douyinAccountId: "douyin-2", sourceKeyword: "douyin-1" },
      { uid: "legacy", name: "历史达人", sourceKeyword: "douyin-2" },
    ],
    sessions: [],
    classificationsByDouyinId: {
      "douyin-1": { analysisSegment: "智能水泵" },
    },
  });
  const mapped = rows.find((row) => row.uid === "mapped");
  const collision = rows.find((row) => row.uid === "keyword-collision");
  const legacy = rows.find((row) => row.uid === "legacy");
  assert.equal(competitorClassificationLabel(mapped), "智能水泵");
  assert.equal(competitorClassificationLabel(collision), "待分类");
  assert.equal(competitorClassificationLabel(legacy), "待分类");
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "智能水泵" }).map((row) => row.uid), ["mapped"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "__unclassified__" }).map((row) => row.uid).sort(), ["keyword-collision", "legacy"]);
});

test("同行分析忽略采集号的平台目录，只认实际品类", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      { uid: "catalogued", name: "平台类目达人", douyinAccountId: "douyin-catalogued", sourceKeyword: "旧关键词" },
      { uid: "unmapped", name: "未分类达人", douyinAccountId: "douyin-unmapped" },
    ],
    sessions: [],
    classificationsByDouyinId: {
      "douyin-catalogued": {
        platformCategoryPath: {
          catalogVersion: "buyin-v1",
          leafId: "hardware",
          nodes: [
            { id: "home", name: "智能家居", level: 1 },
            { id: "tools", parentId: "home", name: "五金/工具", level: 2 },
            { id: "hardware", parentId: "tools", name: "机电五金", level: 3 },
          ],
        },
        analysisSegment: "水泵",
      },
    },
  });
  const row = rows.find((item) => item.uid === "catalogued");
  assert.equal(competitorClassificationLabel(row), "水泵");
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "水泵" }).map((item) => item.uid), ["catalogued"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "__unclassified__" }).map((item) => item.uid), ["unmapped"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { platformCategoryNodeId: "tools" }).map((item) => item.uid), ["catalogued", "unmapped"]);
});

test("同类产品定位按实际品类与达人名称或抖音号取交集，不保留商品标签筛选", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const rows = model.buildCompetitorTableRows({
    profiles: [
      { uid: "dryer-1", name: "高速吹风机厂家", douyinAccountId: "dy-dryer", sourceKeyword: "旧关键词" },
      { uid: "pump-1", name: "水泵工厂", douyinAccountId: "dy-pump" },
    ],
    classificationsByDouyinId: {
      "dy-dryer": { analysisSegment: "华强北吹风机" },
      "dy-pump": { analysisSegment: "无线水泵" },
    },
  });

  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "华强北吹风机", query: "高速" }).map((row) => row.uid),
    ["dryer-1"]
  );
  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "无线水泵", query: "dy-pump" }).map((row) => row.uid),
    ["pump-1"]
  );
  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "华强北吹风机", query: "dy-pump" }),
    []
  );
  assert.equal("matchesCompetitorProductTag" in model, false);
  assert.equal("filterCompetitorProductRows" in model, false);
  assert.equal("buildCompetitorProductOptions" in model, false);
});
test("同行父行并列保留名称、字段、详情页和详情回填四类待处理原因", async () => {
  const { buildCompetitorTableRows, hasCompetitorAttention } = await import(pathToFileURL(modelFile).href);
  const [row] = buildCompetitorTableRows({
    profiles: [{ uid: "attention", name: "达人名称", sourceKeyword: "attention", profileUrl: "", sessionCount: 20 }],
    sessions: [{
      id: "attention-session",
      profileUid: "attention",
      profileName: "达人名称",
      sourceKeyword: "attention",
      liveStartedAt: "2026-08-30T12:00:00.000Z",
      durationSeconds: 3600,
      exposedViewers: null,
      viewers: 100,
      transactionUsers: 10,
      viewerPeak: 20,
      averageOnlineUsers: 10,
    }],
  });

  assert.deepEqual(row.attentionReasons, ["达人名称待修", "1 场缺字段", "缺达人详情页"]);
  assert.equal(row.needsDetailBackfill, false, "没有详情页时不应伪造待补详情");
  assert.equal(hasCompetitorAttention(row), true);
});

test("同行分析的证据操作与备注展示具有稳定可访问关联", () => {
  const table = fs.readFileSync(analysisTableFile, "utf8");
  const noteDialog = fs.readFileSync(noteDialogFile, "utf8");

  assert.match(table, /competitorEvidenceRegionId/);
  assert.match(table, /aria-controls=\{competitorEvidenceRegionId\(row\.key\)\}/);
  assert.match(table, /onClick=\{\(\) => onEditNote\(row\)\}/);
  assert.match(table, /attentionReasons/);
  assert.match(noteDialog, /displayName/);
});
test("同行 demo fixture 覆盖完整、待补详情、缺字段和空筛选，并保持确定性", () => {
  const fixture = fs.readFileSync(fixtureFile, "utf8");

  assert.doesNotMatch(fixture, /Math\.random/);
  assert.match(fixture, /comp-complete/);
  assert.match(fixture, /comp-detail-backfill/);
  assert.match(fixture, /comp-missing-fields/);
  assert.match(fixture, /COMPETITOR_EMPTY_FILTER_TAG/);
  assert.match(fixture, /exposedViewers: null/);
  assert.match(fixture, /sessionCount: 20/);
});

test("合并模型保留无场次达人并把场次作为证据子行", async () => {
  assert.ok(fs.existsSync(modelFile), "缺少 competitorTableModel.js");
  const { buildCompetitorTableRows } = await import(
    pathToFileURL(modelFile).href
  );
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "u-1",
        name: "小周测评",
        douyinAccountId: "douyin-1001",
        sourceKeyword: "旧关键词",
        followerCount: "12.3万",
        profileUrl: "https://example.com/u-1",
        sessionCount: 2,
      },
      {
        uid: "u-2",
        name: "仅档案达人",
        sourceKeyword: "douyin-1002",
        manualTags: [],
        followerCount: "8600",
        profileUrl: "https://example.com/u-2",
        sessionCount: 0,
      },
    ],
    sessions: [
      {
        id: 7,
        profileUid: "u-1",
        profileName: "小周测评",
        liveStartedAt: "2026-07-13T12:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: 1000,
        viewers: 500,
        transactionUsers: 25,
        viewerPeak: 80,
        averageOnlineUsers: 42,
      },
    ],
  });

  assert.equal(rows.length, 2);
  const parent = rows.find((row) => row.uid === "u-1");
  const profileOnly = rows.find((row) => row.uid === "u-2");
  assert.equal(parent.douyinAccountId, "douyin-1001");
  assert.equal(parent.followerText, "12.3万");
  assert.equal(parent.totalTransactions, 25);
  assert.equal(parent.detailRows.length, 1);
  assert.equal(profileOnly.detailRows.length, 0);

  const child = parent.detailRows[0];
  assert.equal(child.isSessionRow, true);
  assert.equal(child.liveStartedAt, "2026-07-13T12:00:00.000Z");
  assert.equal(child.totalExposedViewers, 1000);
  assert.equal(child.totalViewers, 500);
  assert.equal(child.totalTransactions, 25);
  assert.equal(child.conversionRate, 0.05);
  assert.strictEqual(child.recaptureProfile, parent.profile);
});

test("合并模型保留缺字段和会话孤儿，不伪造零值", async () => {
  const { buildCompetitorTableRows } = await import(
    pathToFileURL(modelFile).href
  );
  const rows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      {
        id: 9,
        profileUid: "orphan",
        profileName: "孤立场次",
        sourceKeyword: "douyin-9",
        liveStartedAt: null,
        exposedViewers: null,
        viewers: 0,
        transactionUsers: 0,
      },
    ],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].uid, "orphan");
  assert.equal(rows[0].totalViewers, 0);
  assert.equal(rows[0].conversionRate, null);
  assert.equal(rows[0].issueSessionCount, 1);
  assert.ok(rows[0].detailRows[0].issueFieldKeys.includes("liveStartedAt"));
  assert.ok(rows[0].detailRows[0].issueFieldKeys.includes("exposedViewers"));
  assert.equal(rows[0].totalExposedViewers, null);
  assert.equal(rows[0].detailRows[0].totalExposedViewers, null);
  assert.equal(rows[0].hasPersistedProfile, false);
});

test("零粉丝达人保留真实语义", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "zero-followers",
        name: "新达人",
        followerCount: 0,
        summary: "错误回退值",
      },
    ],
    sessions: [],
  });

  assert.equal(rows[0].followerText, 0);
});

test("同行分析概览只派生已有证据，并可筛选待处理达人", async () => {
  const {
    buildCompetitorTableRows,
    buildCompetitorAnalysisSummary,
    filterCompetitorAttentionRows,
  } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "complete",
        name: "证据完整达人",
        profileUrl: "https://example.com/complete",
      },
      {
        uid: "missing-fields",
        name: "字段缺失达人",
        profileUrl: "https://example.com/missing",
      },
      {
        uid: "needs-detail",
        name: "待补详情达人",
        profileUrl: "https://example.com/detail",
        sessionCount: 0,
      },
    ],
    sessions: [
      {
        id: "complete-session",
        profileUid: "complete",
        profileName: "证据完整达人",
        liveStartedAt: "2026-07-22T04:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: 100,
        viewers: 50,
        transactionUsers: 5,
        viewerPeak: 10,
        averageOnlineUsers: 8,
      },
      {
        id: "missing-session",
        profileUid: "missing-fields",
        profileName: "字段缺失达人",
        liveStartedAt: "2026-07-22T05:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: null,
        viewers: 30,
        transactionUsers: 2,
        viewerPeak: 8,
        averageOnlineUsers: 5,
      },
    ],
  });

  const summary = buildCompetitorAnalysisSummary(rows);
  assert.deepEqual(summary, {
    profileCount: 3,
    sessionCount: 2,
    completeSessionCount: 1,
    completeRate: 0.5,
    issueSessionCount: 1,
    pendingDetailProfileCount: 1,
    missingProfileUrlCount: 0,
    dirtyProfileCount: 0,
    attentionProfileCount: 2,
    totalViewers: 80,
    totalTransactions: 7,
    classifiedProfileCount: 0,
    unclassifiedProfileCount: 3,
  });
  assert.deepEqual(
    filterCompetitorAttentionRows(rows).map((row) => row.uid).sort(),
    ["missing-fields", "needs-detail"]
  );
  assert.deepEqual(filterCompetitorAttentionRows([]), []);
});

test("缺少详情页与待补详情使用不同状态，但都会进入待处理", async () => {
  const {
    hasCompetitorAttention,
    isCompetitorProfileUrlMissing,
    needsCompetitorDetailBackfill,
  } = await import(pathToFileURL(modelFile).href);
  const row = { profileUrl: "", sessionCount: 0, reportedSessionCount: 0 };

  assert.equal(isCompetitorProfileUrlMissing(row), true);
  assert.equal(needsCompetitorDetailBackfill(row), false);
  assert.equal(hasCompetitorAttention(row), true);
});

test("桥接别名合并且无 id 子行 key 稳定并全局唯一", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const input = {
    profiles: [{ uid: "canonical-uid", name: "同一达人" }],
    sessions: [
      {
        profileUrl: "https://example.com/shared-profile",
        profileName: "同一达人",
        liveStartedAt: "2026-07-13T12:00:00.000Z",
        durationSeconds: 0,
        exposedViewers: 100,
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: 0,
        averageOnlineUsers: 0,
      },
      {
        profileUid: "canonical-uid",
        profileUrl: "https://example.com/shared-profile",
        profileName: "同一达人",
        liveStartedAt: "2026-07-13T13:00:00.000Z",
        durationSeconds: 0,
        exposedViewers: 120,
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: 0,
        averageOnlineUsers: 0,
      },
    ],
  };

  const descRows = buildCompetitorTableRows({ ...input, sortDirection: "desc" });
  const ascRows = buildCompetitorTableRows({ ...input, sortDirection: "asc" });
  assert.equal(descRows.length, 1);
  assert.equal(descRows[0].uid, "canonical-uid");
  assert.equal(descRows[0].hasPersistedProfile, true);
  assert.equal(descRows[0].detailRows.length, 2);
  const descKeys = descRows[0].detailRows.map((row) => row.key).sort();
  const ascKeys = ascRows[0].detailRows.map((row) => row.key).sort();
  assert.deepEqual(descKeys, ascKeys);
  assert.equal(new Set(descKeys).size, 2);

  const crossParentRows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      { profileUrl: "https://example.com/a", liveStartedAt: "2026-07-13T12:00:00.000Z" },
      { profileUrl: "https://example.com/b", liveStartedAt: "2026-07-13T12:00:00.000Z" },
    ],
  });
  const crossParentKeys = crossParentRows.flatMap((row) =>
    row.detailRows.map((detail) => detail.key)
  );
  assert.equal(new Set(crossParentKeys).size, crossParentKeys.length);
});

test("空白和非数字场次指标标记为缺字段", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      {
        profileUid: "invalid-metrics",
        liveStartedAt: " ",
        durationSeconds: " ",
        exposedViewers: "NaN",
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: "oops",
        averageOnlineUsers: " ",
      },
      {
        profileUid: "invalid-metrics",
        liveStartedAt: " ",
        durationSeconds: " ",
        exposedViewers: "NaN",
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: "oops",
        averageOnlineUsers: " ",
      },
    ],
  });
  const issues = rows[0].detailRows[0].issueFieldKeys;
  assert.ok(issues.includes("liveStartedAt"));
  assert.ok(issues.includes("durationSeconds"));
  assert.ok(issues.includes("exposedViewers"));
  assert.ok(issues.includes("viewerPeak"));
  assert.ok(issues.includes("averageOnlineUsers"));
  assert.ok(!issues.includes("viewers"));
  assert.ok(!issues.includes("transactionUsers"));
  const keys = rows[0].detailRows.map((row) => row.key);
  assert.equal(keys.length, 2);
  assert.equal(new Set(keys).size, 2);
});
