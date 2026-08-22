const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "qianchuan-data",
    "lib",
    "sheetDetailModel.js"
  )
).href;

const metricsUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "qianchuan-data",
    "lib",
    "metrics.js"
  )
).href;

const statusMeta = {
  pending: { label: "待上传", tone: "neutral" },
  processing: { label: "识别中", tone: "info" },
  completed: { label: "已完成", tone: "success" },
  needs_review: { label: "待确认", tone: "warning" },
};

const detailFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "SheetDetail.jsx"
);
const metricVersionMetricsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "sheets",
  "MetricVersionMetrics.jsx"
);
const listFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "SheetList.jsx"
);
const progressHeaderFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "SheetListProgressHeader.jsx"
);
const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "QianchuanDataView.jsx"
);

test("千川数据单详情模型识别状态、可编辑和确认按钮", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const completed = buildQianchuanSheetDetailState({
    sheet: {
      id: 7,
      status: "completed",
      currentSnapshotId: 88,
      normalizedMetrics: { qianchuanSpend: { value: 100 } },
    },
    statusMeta,
  });

  assert.equal(completed.status.label, "已完成");
  assert.equal(completed.hasSnapshot, true);
  assert.equal(completed.editable, true);
  assert.equal(completed.canConfirm, true);
  assert.equal(completed.confirmDisabled, false);
  assert.equal(completed.footerHint, "已完成，可再次修正");
  assert.equal(completed.confirmLabel, "保存修正");
  assert.equal(completed.resetDisabled, false);
});

test("千川数据单详情模型锁定处理中和空指标状态", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const processing = buildQianchuanSheetDetailState({
    sheet: {
      id: 8,
      status: "processing",
      normalizedMetrics: { qianchuanSpend: { value: 100 } },
    },
    statusMeta,
    uploading: true,
  });
  assert.equal(processing.editable, false);
  assert.equal(processing.canConfirm, false);
  assert.equal(processing.confirmDisabled, true);
  assert.equal(processing.resetDisabled, true);

  const emptyMetrics = buildQianchuanSheetDetailState({
    sheet: { id: 9, status: "needs_review", normalizedMetrics: {} },
    statusMeta,
  });
  assert.equal(emptyMetrics.editable, true);
  assert.equal(emptyMetrics.canConfirm, false);
  assert.equal(emptyMetrics.confirmLabel, "确认并完成");
  assert.equal(emptyMetrics.resetDisabled, false);
});

test("已绑定直播场次但尚未输入的千川单保持可编辑", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);
  const state = buildQianchuanSheetDetailState({
    sheet: {
      id: 19,
      liveDataSheetId: 11,
      scheduleEntryId: null,
      status: "pending",
      isScheduleOrphaned: false,
      readOnlyReason: null,
      normalizedMetrics: {},
    },
    statusMeta,
  });

  assert.equal(state.isReadOnly, false);
  assert.equal(state.editable, true);
});

test("千川详情以服务端 workflow 放开接播补录，但不自行放开确认", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);
  const state = buildQianchuanSheetDetailState({
    sheet: { id: 14, status: "waiting_predecessor", normalizedMetrics: {} },
    statusMeta,
    workflow: {
      canRecordInput: true,
      canAdopt: true,
      canConfirm: false,
      canReset: true,
    },
  });

  assert.equal(state.editable, true);
  assert.equal(state.canRecordInput, true);
  assert.equal(state.canConfirm, false);
  assert.equal(state.confirmDisabled, true);
});

test("排班已删除的千川数据单在详情中只读", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);
  const state = buildQianchuanSheetDetailState({
    sheet: {
      id: 18,
      status: "completed",
      isScheduleOrphaned: true,
      normalizedMetrics: { qianchuanSpend: { value: 100 } },
    },
    statusMeta,
  });

  assert.equal(state.isScheduleOrphaned, true);
  assert.equal(state.editable, false);
  assert.equal(state.canConfirm, false);
  assert.equal(state.confirmDisabled, true);
  assert.equal(state.resetDisabled, true);
  assert.equal(state.readOnlyCopy.label, "直播场次已删除");
  assert.equal(state.readOnlyCopy.message, "绑定直播场次已删除，仅可查看历史数据。");
});

test("千川历史提示区分缺少父直播场次", async () => {
  const { qianchuanReadOnlyCopy } = await import(modelUrl);
  assert.deepEqual(qianchuanReadOnlyCopy({ readOnlyReason: "MISSING_LIVE_SOURCE" }), {
    label: "缺少直播场次",
    message: "未找到绑定直播场次，仅可查看历史数据。",
  });
});

test("千川数据单详情模型固定分组和可编辑组", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const state = buildQianchuanSheetDetailState({
    sheet: { id: 10, status: "pending" },
    statusMeta,
  });

  assert.deepEqual(
    state.groups.map((group) => group.key),
    ["commerce", "efficiency", "audience", "product", "settlement"]
  );
  assert.equal(state.groups[0].editable, true);
  assert.equal(state.groups[0].partialEditable, false);
  assert.equal(state.groups[2].editable, true);
  assert.equal(state.groups[2].partialEditable, true);
  assert.equal(state.groups[3].editable, true);
  assert.equal(state.groups[3].partialEditable, true);
  assert.equal(state.groups[4].editable, true);
  assert.equal(state.groups[4].partialEditable, true);
  assert.match(state.groups[0].description, /核心成交/);
  assert.equal(
    state.groups.filter((group) => group.editable).length,
    4
  );
});

test("千川数据单字段元数据按业务分组输出", async () => {
  const {
    QIANCHUAN_FIELD_GROUPS,
    QIANCHUAN_METRIC_META,
    qianchuanMetricEntries,
  } = await import(metricsUrl);

  assert.deepEqual(
    QIANCHUAN_FIELD_GROUPS.map((group) => group.title),
    ["成交与消耗", "ROI 与客单", "流量转化", "商品与互动", "退款与结算"]
  );
  assert.equal(QIANCHUAN_METRIC_META.qianchuanSpend.group, "commerce");
  assert.equal(QIANCHUAN_METRIC_META.qianchuanPaymentRoi.group, "efficiency");
  assert.equal(
    QIANCHUAN_METRIC_META.qianchuanOnlineViewers.label,
    "下播/接播前在线人数"
  );
  assert.equal(QIANCHUAN_METRIC_META.qianchuanOnlineViewers.group, "audience");
  assert.equal(QIANCHUAN_METRIC_META.qianchuanOnlineViewers.editable, true);
  assert.equal(QIANCHUAN_METRIC_META.qianchuanViewers.editable, true);
  assert.equal(
    QIANCHUAN_METRIC_META.qianchuanNetOrderSettlementRate.editable,
    false
  );
  assert.equal(QIANCHUAN_METRIC_META.qianchuanProductClickRate.group, "product");
  assert.equal(QIANCHUAN_METRIC_META.qianchuanRefundAmount1h.group, "settlement");

  const entries = qianchuanMetricEntries(
    {
      finalMetrics: {
        qianchuanSpend: { value: 100 },
        qianchuanGmv: { value: 800 },
        qianchuanPaymentRoi: { value: 8 },
      },
    },
    "commerce"
  );
  assert.deepEqual(
    entries.map(([key]) => key),
    [
      "qianchuanSpend",
      "qianchuanGmv",
      "qianchuanNetRevenue",
      "qianchuanTotalPaidAmount",
      "qianchuanNetPaidAmount",
      "qianchuanTotalDealOrders",
      "qianchuanNetDealOrders",
    ]
  );
  assert.equal(entries.find(([key]) => key === "qianchuanNetRevenue")?.[2], null);

  const readonlyEntries = qianchuanMetricEntries(
    {
      finalMetrics: {
        qianchuanPaymentRoi: { value: 8 },
      },
    },
    "efficiency"
  );
  assert.deepEqual(
    readonlyEntries.map(([key]) => key),
    ["qianchuanPaymentRoi"]
  );

  const audienceEntries = qianchuanMetricEntries(
    {
      finalMetrics: {
        qianchuanViewers: { value: 1000 },
      },
    },
    "audience"
  );
  assert.deepEqual(
    audienceEntries.map(([key]) => key),
    [
      "qianchuanExposureCount",
      "qianchuanViewers",
      "qianchuanExposureViewRate",
      "qianchuanViewConversionRate",
      "qianchuanOnlineViewers",
      "qianchuanAvgStayDuration",
    ]
  );
  assert.equal(
    audienceEntries.find(([key]) => key === "qianchuanOnlineViewers")?.[2],
    null
  );
});

test("千川数据单详情反馈模型保留可读错误并提供兜底文案", async () => {
  const { qianchuanFeedbackFromError, qianchuanFeedbackMessage } =
    await import(modelUrl);

  assert.deepEqual(qianchuanFeedbackMessage("success", "保存完成"), {
    mode: "success",
    message: "保存完成",
  });
  assert.deepEqual(
    qianchuanFeedbackFromError(new Error("OCR 服务超时"), "上传失败"),
    {
      mode: "error",
      message: "OCR 服务超时",
    }
  );
  assert.deepEqual(qianchuanFeedbackFromError(null, "保存失败"), {
    mode: "error",
    message: "保存失败",
  });
});

test("千川数据单详情组件读取模型结果而不是内联状态判断", () => {
  const detail = fs.readFileSync(detailFile, "utf8");
  const metricVersionMetrics = fs.readFileSync(metricVersionMetricsFile, "utf8");

  assert.match(detail, /buildQianchuanSheetDetailState/);
  assert.match(detail, /qianchuanFeedbackFromError/);
  assert.match(detail, /qianchuanFeedbackMessage/);
  assert.match(detail, /MetricVersionMetrics/);
  assert.match(detail, /SheetReviewPanel/);
  assert.match(detail, /sourceTitle="千川插件数据"/);
  assert.match(detail, /重置清零/);
  assert.match(detail, /resetDisabled/);
  assert.match(metricVersionMetrics, /registry\?\.fields/);
  assert.match(metricVersionMetrics, /待补录/);
  assert.doesNotMatch(metricVersionMetrics, /qianchuanSpend/);
  assert.doesNotMatch(detail, /Object\.keys\(sheet\.normalizedMetrics/);
  assert.doesNotMatch(detail, /sheet\.status === "processing"/);
  assert.doesNotMatch(detail, /sheet\.status === "completed"\s*\?/);
});

test("千川列表只描述直播场次子单，不保留排班直连文案", () => {
  const detail = fs.readFileSync(detailFile, "utf8");
  const list = fs.readFileSync(listFile, "utf8");
  const progressHeader = fs.readFileSync(progressHeaderFile, "utf8");
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(detail, /实际直播场次/);
  assert.doesNotMatch(detail, /按排班时段选择/);
  assert.match(list, /对应直播场次生成后，会自动出现在这里。/);
  assert.doesNotMatch(list, /正在生成当天千川数据单/);
  assert.doesNotMatch(list, /排班未生成千川数据单/);
  assert.doesNotMatch(list, /前往排班/);
  assert.match(list, /SheetListProgressHeader/);
  assert.match(progressHeader, /当天进度/);
  assert.match(list, /SheetStatusPresentation/);
  assert.match(list, /rounded-lg border p-2/);
  assert.doesNotMatch(view, /张千川单/);
  assert.doesNotMatch(view, /场排班/);
  assert.doesNotMatch(view, /按排班顺序补齐/);
});
