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
const modelFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "competitorTableModel.js"
);
const categoryCascadeFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "PlatformCategoryCascade.jsx"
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

test("同行达人和场景证据只使用一个父子 DataTable", () => {
  const view = fs.readFileSync(viewFile, "utf8");
  const dataTableCount = (view.match(/<DataTable\b/g) || []).length;

  assert.equal(dataTableCount, 1);
  assert.match(view, /tableId="competitor-analysis"/);
  assert.match(view, /getSubRows/);
  for (const label of [
    "抖音号",
    "平台类目 / 实际品类",
    "完整状态",
    "最近开播",
    "场景 / 成交",
    "曝光",
    "观看",
    "转化率",
    "粉丝",
    "操作",
  ]) {
    assert.match(view, new RegExp(label));
  }
  assert.match(view, /单场证据/);
  assert.match(view, /buildCompetitorTableRows/);
  assert.doesNotMatch(view, /tableId="competitor-scene-analysis"/);
  assert.doesNotMatch(view, /profileViewMode/);
  assert.doesNotMatch(view, /<table\b/);
});

test("合并表保留查看与删除操作，并把采集控制收敛到采集管理", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /deleteProfile/);
  assert.match(view, /打开达人页|达人主页|打开/);
  assert.match(view, /UID：/);
  assert.doesNotMatch(view, /const captureProfileDetail|function captureProfileDetail/);
  assert.doesNotMatch(view, /const retryCaptureFailure|function retryCaptureFailure/);
  assert.match(view, /点击率|峰值在线|平均在线/);
  assert.doesNotMatch(view, /商品标签/);
  assert.doesNotMatch(view, /profileTagEditor/);
  assert.match(view, /aria-busy=\{loading\}/);
  assert.match(view, /部分缺失/);
  assert.match(view, /seconds === null/);
  assert.match(view, /expansionInitializedRef/);
  assert.match(view, /row\.hasPersistedProfile/);
  assert.match(view, /aria-label=\{`删除/);
  assert.match(view, /对应的同行目标、未执行采集任务和已抓到的同行场次都会一起删除/);
});

test("同行分析按判断优先展示最近直播、概览和待处理入口", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /同行直播证据/);
  assert.match(view, /同行概览/);
  assert.match(view, /完整率/);
  assert.match(view, /列表刷新于/);
  assert.match(view, /只看待处理/);
  assert.match(view, /前往采集管理/);
  assert.match(view, /visibleCompetitorRows/);
  assert.match(view, /buildCompetitorAnalysisSummary/);
  assert.match(view, /filterCompetitorAttentionRows/);
  assert.match(view, /needsCompetitorDetailBackfill\(row\)/);
  assert.match(view, /待补详情/);
  assert.match(view, /默认按最近开播排序/);
  assert.doesNotMatch(view, /管理同行配置/);
  assert.match(view, /全部实际品类/);
  assert.match(view, /platformCategoryFilter/);
  assert.match(view, /PlatformCategoryCascade/);
  assert.doesNotMatch(view, /aria-pressed=\{platformCategoryFilter === "__unclassified__"\}/);
  assert.match(view, /hasExpandedVisibleProfiles/);
  assert.match(view, /filterCompetitorClassificationRows/);
  assert.match(view, /hasSuccessfullyLoaded/);
  assert.match(view, /hasInitialLoadError/);
  assert.match(view, /同行数据暂时无法读取/);
  assert.match(view, /重试读取/);
  assert.doesNotMatch(view, /ProductTagBoard/);
});

test("同行分析只读取同行目标的行业层级，未匹配历史保持待归类", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      { uid: "mapped", name: "已归类达人", sourceKeyword: "douyin-1" },
      { uid: "legacy", name: "历史达人", sourceKeyword: "douyin-2" },
    ],
    sessions: [],
    classificationsByDouyinId: {
      "douyin-1": { industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵" },
    },
  });
  const mapped = rows.find((row) => row.uid === "mapped");
  const legacy = rows.find((row) => row.uid === "legacy");
  assert.equal(competitorClassificationLabel(mapped), "家居生活 / 智能家居 / 智能水泵");
  assert.equal(competitorClassificationLabel(legacy), "待归类 / 未配置一级品类");
  assert.deepEqual(filterCompetitorClassificationRows(rows, { industry: "家居生活" }).map((row) => row.uid), ["mapped"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { industry: "__unclassified__" }).map((row) => row.uid), ["legacy"]);
});

test("平台类目级联不固定层级，支持父级选择、窄屏列表和 Esc 关闭", () => {
  const cascade = fs.readFileSync(categoryCascadeFile, "utf8");

  assert.match(cascade, /buildPlatformCategoryTree/);
  assert.match(cascade, /tree\.pathFor\(nodeId\)/);
  assert.match(cascade, /全部平台类目/);
  assert.match(cascade, /选择任一级平台类目，父级会包含其后代/);
  assert.match(cascade, /event\.key === "Escape"/);
  assert.match(cascade, /flex-col[\s\S]*sm:flex-row/);
});

test("同行分析优先使用已确认的平台类目路径，并可按任意目录层级筛选", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [{ uid: "catalogued", name: "平台类目达人", sourceKeyword: "douyin-catalogued" }],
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
        industry: "过期行业",
      },
    },
  });
  const row = rows[0];
  assert.equal(competitorClassificationLabel(row), "智能家居 / 五金/工具 / 机电五金 · 水泵");
  assert.deepEqual(row.platformCategoryNodeIds, ["home", "tools", "hardware"]);
  assert.deepEqual(
    filterCompetitorClassificationRows(rows, { platformCategoryNodeId: "tools" }).map((item) => item.uid),
    ["catalogued"]
  );
  assert.deepEqual(
    filterCompetitorClassificationRows(rows, { platformCategoryNodeId: "home", analysisSegment: "水泵" }).map((item) => item.uid),
    ["catalogued"]
  );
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
        sourceKeyword: "douyin-1001",
        manualTags: ["水泵"],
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
  assert.equal(parent.douyinId, "douyin-1001");
  assert.deepEqual(parent.productTags, ["水泵"]);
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

test("零粉丝和未打标签孤儿保留真实语义", async () => {
  const { buildCompetitorTableRows, matchesCompetitorProductTag } = await import(
    pathToFileURL(modelFile).href
  );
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
  assert.equal(
    matchesCompetitorProductTag(new Map(), "orphan", "__unknown__", "__unknown__"),
    true
  );
  assert.equal(matchesCompetitorProductTag(new Map(), "orphan", "水泵", "__unknown__"), false);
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
