const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const stateFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "comparison",
  "sessionDetailState.js"
);

test("单场证据状态把千川错误与直播主数据隔离", async () => {
  const { buildSessionEvidenceState } = await import(
    pathToFileURL(stateFile).href
  );
  const state = buildSessionEvidenceState({
    liveSheet: { id: 18, currentSnapshotId: 88 },
    qianchuanSheet: null,
    evidenceErrors: { qianchuan: "千川读取超时" },
    materialSheets: [],
    materialLoaderConnected: false,
  });

  assert.equal(state.hasLiveSheet, true);
  assert.equal(state.snapshotId, 88);
  assert.deepEqual(state.qianchuan, {
    status: "error",
    error: "千川读取超时",
  });
  assert.deepEqual(state.materials, {
    status: "partial",
    loaderConnected: false,
    count: 0,
  });
});

test("无截图、无千川和未接入素材 loader 都保持 partial", async () => {
  const { buildSessionEvidenceState } = await import(
    pathToFileURL(stateFile).href
  );
  const state = buildSessionEvidenceState({
    liveSheet: { id: 19, currentSnapshotId: null },
    materialSheets: null,
  });

  assert.equal(state.snapshotId, null);
  assert.equal(state.qianchuan.status, "partial");
  assert.equal(state.materials.status, "partial");
  assert.equal(state.materials.count, 0);
});

test("已连接 loader 的空素材是 ready，而不是伪造记录", async () => {
  const { buildSessionEvidenceState } = await import(
    pathToFileURL(stateFile).href
  );
  const state = buildSessionEvidenceState({
    liveSheet: { id: 20 },
    qianchuanSheet: { id: 30 },
    materialSheets: [],
    materialLoaderConnected: true,
  });

  assert.equal(state.qianchuan.status, "ready");
  assert.equal(state.materials.status, "ready");
  assert.equal(state.materials.count, 0);
});

test("千川请求失败后 loader 仍返回直播主数据", async () => {
  const { loadSessionEvidenceData } = await import(
    pathToFileURL(stateFile).href
  );
  const liveSheet = { id: 42, businessDate: "2026-07-13" };
  const result = await loadSessionEvidenceData(42, {
    fetchLiveSheet: async () => liveSheet,
    fetchQianchuanSheets: async () => {
      throw new Error("qian timeout");
    },
  });

  assert.strictEqual(result.liveSheet, liveSheet);
  assert.equal(result.qianchuanSheet, null);
  assert.equal(result.evidenceErrors.qianchuan, "qian timeout");
  assert.equal(result.materialLoaderConnected, false);
});

test("直播主数据请求失败仍作为页面级错误抛出", async () => {
  const { loadSessionEvidenceData } = await import(
    pathToFileURL(stateFile).href
  );
  await assert.rejects(
    loadSessionEvidenceData(99, {
      fetchLiveSheet: async () => {
        throw new Error("live missing");
      },
      fetchQianchuanSheets: async () => [],
    }),
    /live missing/
  );
});

test("单场渲染分支明确区分 loading error 和 not-found", async () => {
  const { resolveSessionDetailBranch } = await import(
    pathToFileURL(stateFile).href
  );

  assert.equal(resolveSessionDetailBranch({ value: { liveSheet: {} } }), "content");
  assert.equal(resolveSessionDetailBranch({ initialLoading: true }), "loading");
  assert.equal(resolveSessionDetailBranch({ error: "403" }), "error");
  assert.equal(resolveSessionDetailBranch({}), "not-found");
});

test("返回目标恢复原搜索条件和序列化导航", async () => {
  const { buildSessionReturnTarget } = await import(
    pathToFileURL(stateFile).href
  );
  const restored = { source: "live", room: "水泵直播间" };
  const target = buildSessionReturnTarget({
    returnState: {
      search: "?source=live&date=2026-07-13",
      navigation: "{serialized}",
    },
    currentSearch: "?source=qianchuan",
    restoreNavigation: (value) => {
      assert.equal(value, "{serialized}");
      return restored;
    },
  });

  assert.deepEqual(target, {
    to: {
      pathname: "/live-comparison",
      search: "?source=live&date=2026-07-13",
    },
    options: {
      state: { restoreState: restored },
      replace: true,
    },
  });
});

test("单场汇总不拿直播字段冒充缺失的千川口径", async () => {
  const { buildSessionSummaryValues } = await import(
    pathToFileURL(stateFile).href
  );
  const summary = buildSessionSummaryValues(
    {
      finalMetrics: {
        liveRevenue: 9366,
        qianchuanSpend: 1146.86,
        paymentRoi: 8.17,
      },
    },
    null
  );

  assert.equal(summary.liveRevenue, 9366);
  assert.equal(summary.qianchuanSpend, null);
  assert.equal(summary.paymentRoi, null);
});

test("单场汇总保留千川真实零值", async () => {
  const { buildSessionSummaryValues } = await import(
    pathToFileURL(stateFile).href
  );
  const summary = buildSessionSummaryValues(
    { finalMetrics: { liveRevenue: 0 } },
    { finalMetrics: { qianchuanSpend: 0, qianchuanPaymentRoi: 0 } }
  );

  assert.equal(summary.liveRevenue, 0);
  assert.equal(summary.qianchuanSpend, 0);
  assert.equal(summary.paymentRoi, 0);
});

test("直播 loader 返回 null 时进入 not-found 数据态", async () => {
  const { loadSessionEvidenceData, resolveSessionDetailBranch } = await import(
    pathToFileURL(stateFile).href
  );
  const result = await loadSessionEvidenceData(404, {
    fetchLiveSheet: async () => null,
    fetchQianchuanSheets: async () => {
      throw new Error("should not run");
    },
  });

  assert.equal(result, null);
  assert.equal(
    resolveSessionDetailBranch({ value: { liveSheet: null } }),
    "not-found"
  );
});

test("非数组千川响应规范化为空关联数据", async () => {
  const { loadSessionEvidenceData } = await import(
    pathToFileURL(stateFile).href
  );
  const liveSheet = { id: 52, businessDate: "2026-07-13" };
  const result = await loadSessionEvidenceData(52, {
    fetchLiveSheet: async () => liveSheet,
    fetchQianchuanSheets: async () => ({ data: "unexpected" }),
  });

  assert.strictEqual(result.liveSheet, liveSheet);
  assert.equal(result.qianchuanSheet, null);
  assert.deepEqual(result.evidenceErrors, {});
});

test("字段级 null 和空字符串保持缺失，不伪造成零值", async () => {
  const { buildSessionSummaryValues, readSessionMetric } = await import(
    pathToFileURL(stateFile).href
  );

  assert.equal(
    readSessionMetric({ finalMetrics: { qianchuanSpend: null } }, "qianchuanSpend"),
    null
  );
  assert.equal(
    readSessionMetric(
      { finalMetrics: { qianchuanSpend: { value: "" } } },
      "qianchuanSpend"
    ),
    null
  );

  const summary = buildSessionSummaryValues(
    { finalMetrics: { liveRevenue: { value: null } } },
    {
      finalMetrics: {
        qianchuanSpend: null,
        qianchuanPaymentRoi: { value: "" },
      },
    }
  );
  assert.equal(summary.liveRevenue, null);
  assert.equal(summary.qianchuanSpend, null);
  assert.equal(summary.paymentRoi, null);
});
