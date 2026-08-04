const assert = require("node:assert/strict");
const test = require("node:test");

const {
  RAW_METRIC_KEYS,
  createQianchuanDashboardImportService: createQianchuanDashboardImportServiceBase,
  normalizeCapture,
} = require("../src/services/qianchuan-dashboard-import-service");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("../src/domain/qianchuan-metric-definitions");

function createQianchuanDashboardImportService(dependencies = {}) {
  return createQianchuanDashboardImportServiceBase({
    browserSessionContainerService: { async assertQianchuanSubmission() {} },
    ...dependencies,
  });
}

function metrics() {
  return Object.fromEntries(
    RAW_METRIC_KEYS.map((key, index) => [
      key,
      { value: index, raw: String(index), sourceLabel: QIANCHUAN_METRIC_DEFINITION_MAP[key].label },
    ])
  );
}

function createCaptureRepository() {
  const rows = [];
  return {
    rows,
    async create(input) {
      if (rows.some((row) => row.qianchuan_data_sheet_id === input.sheetId && (row.fingerprint === input.fingerprint || row.submission_key === input.submissionKey))) {
        return null;
      }
      const row = {
        id: rows.length + 1,
        qianchuan_data_sheet_id: input.sheetId,
        fingerprint: input.fingerprint,
        submission_key: input.submissionKey || null,
        captured_at: input.capturedAt,
        status: "processing",
      };
      rows.push(row);
      return row;
    },
    async findBySheetAndFingerprint(sheetId, fingerprint) {
      return rows.find((row) => row.qianchuan_data_sheet_id === Number(sheetId) && row.fingerprint === fingerprint) || null;
    },
    async findBySheetAndSubmissionKey(sheetId, submissionKey) {
      return rows.find((row) => row.qianchuan_data_sheet_id === Number(sheetId) && row.submission_key === submissionKey) || null;
    },
    async retry(id) {
      const row = rows.find((item) => item.id === id);
      row.status = "processing";
      return row;
    },
    async markImported(id) {
      const row = rows.find((item) => item.id === id);
      row.status = "imported";
      return row;
    },
    async markFailed(id, errorMessage) {
      const row = rows.find((item) => item.id === id);
      row.status = "failed";
      row.error_message = errorMessage;
      return row;
    },
  };
}

test("千川结构化导入只写原始 36 字段，并按内容指纹幂等", async () => {
  const captures = createCaptureRepository();
  const calls = [];
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId(id) {
        return { id: 22, schedule_entry_id: Number(id), room_name: "水泵直播间", account_name: "小号" };
      },
    },
    qianchuanDataSheetService: {
      async importMetrics(id, input) {
        calls.push([id, input]);
        return { id, status: "needs_review", rawMetrics: input.metrics };
      },
      async get(id) { return { id, status: "needs_review" }; },
    },
    captureRepository: captures,
  });
  const input = {
    fingerprint: "same-content",
    metrics: metrics(),
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "小号" } },
  };

  const first = await service.importSchedule(7, input);
  const second = await service.importSchedule(7, input);

  assert.equal(first.idempotent, false);
  assert.equal(second.idempotent, true);
  assert.equal(calls.length, 1);
  assert.equal(Object.keys(calls[0][1].metrics).length, 36);
  assert.equal(captures.rows[0].status, "imported");
});

test("千川结构化导入在写入前强制验证浏览器连接", async () => {
  const validations = [];
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: { async getByScheduleEntryId() { return { id: 26, room_name: "水泵直播间", account_name: "小号", status: "needs_review" }; } },
    qianchuanDataSheetService: { async importMetrics() { throw new Error("不应写入数据单"); }, async get(id) { return { id, status: "needs_review" }; } },
    captureRepository: createCaptureRepository(),
    browserSessionContainerService: {
      async assertQianchuanSubmission(input) {
        validations.push(input);
        const error = new Error("当前设备没有有效采集租约");
        error.status = 409;
        throw error;
      },
    },
  });

  await assert.rejects(
    () => service.importSchedule(12, {
      metrics: metrics(), capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "小号" }, context: { captureContext: { installationId: "install-1" } } },
    }),
    (error) => error.status === 409 && /租约/.test(error.message)
  );
  assert.equal(validations.length, 1);
  assert.equal(validations[0].sheet.id, 26);
});

test("千川结构化导入拒绝派生字段和不完整全屏数据", async () => {
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: { async getByScheduleEntryId() { return { id: 1, room_name: "A", account_name: "大号" }; } },
    qianchuanDataSheetService: {},
    captureRepository: createCaptureRepository(),
  });

  await assert.rejects(
    service.importSchedule(1, { metrics: { qianchuanAverageOrderValue: { value: 100 } } }),
    /不接受字段/
  );
  await assert.rejects(
    service.importSchedule(1, { metrics: { qianchuanNetDealOrders: { value: 1 } } }),
    /不完整/
  );
});


test("千川结构化证据查询保留状态和趋势摘要，并脱敏页面 URL", async () => {
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId() { return { id: 1, room_name: "A", account_name: "大号" }; },
    },
    qianchuanDataSheetService: {},
    captureRepository: {
      async listBySheetId(sheetId) {
        assert.equal(sheetId, 22);
        return [{
          id: 7,
          qianchuan_data_sheet_id: 22,
          fingerprint: "evidence",
          source: "qianchuan_dashboard",
          captured_at: "2026-07-13T06:00:00.000Z",
          imported_at: "2026-07-13T06:00:01.000Z",
          status: "imported",
          metrics: metrics(),
          trend: { availability: "available", rows: [{ Date: "2026-07-13 14:00", stat_real_cost_for_roi2: 12.34 }] },
          action_log: { availability: "no_records" },
          capture_context: { liveRoomId: "room-1", advertiserId: "ad-1" },
        }];
      },
    },
  });

  const evidence = await service.listSheetEvidence(22);
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].metricsCount, 36);
  assert.equal(evidence[0].trend.availability, "available");
  assert.equal(evidence[0].trend.pointCount, 1);
  assert.equal(evidence[0].actionLog.availability, "no_records");
  assert.equal(evidence[0].context.liveRoomId, "room-1");

  const capture = normalizeCapture({
    pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=room-1&a_bogus=secret&msToken=secret",
    context: { liveRoomId: "room-1", pageUrl: "https://secret.example" },
  });
  assert.equal(capture.pageUrl, "https://qianchuan.jinritemai.com/board-next");
  assert.equal(capture.context.pageUrl, undefined);
});

test("同一排班的千川指标变化后不会再次覆盖数据单", async () => {
  const captures = createCaptureRepository();
  const calls = [];
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId(id) {
        return { id: 23, schedule_entry_id: Number(id), room_name: "水泵直播间", account_name: "大号", status: "needs_review" };
      },
    },
    qianchuanDataSheetService: {
      async importMetrics(id, input) {
        calls.push([id, input]);
        return { id, status: "needs_review" };
      },
      async get(id) { return { id, status: "needs_review" }; },
    },
    captureRepository: captures,
  });
  const firstMetrics = metrics();
  const changedMetrics = metrics();
  changedMetrics.qianchuanSpend = { ...changedMetrics.qianchuanSpend, value: 9999, raw: "9999" };

  await service.importSchedule(9, {
    submissionKey: "schedule:9",
    fingerprint: "first-snapshot",
    metrics: firstMetrics,
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });
  const result = await service.importSchedule(9, {
    submissionKey: "schedule:9",
    fingerprint: "changed-snapshot",
    metrics: changedMetrics,
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });

  assert.equal(result.idempotent, true);
  assert.equal(calls.length, 1);
  assert.equal(captures.rows.length, 1);
});

test("中控手动提交可覆盖未确认千川数据单并保留新证据", async () => {
  const captures = createCaptureRepository();
  const calls = [];
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId(id) {
        return { id: 27, schedule_entry_id: Number(id), room_name: "水泵直播间", account_name: "大号", status: "needs_review" };
      },
    },
    qianchuanDataSheetService: {
      async importMetrics(id, input) {
        calls.push([id, input]);
        return { id, status: "needs_review" };
      },
      async get(id) { return { id, status: "needs_review" }; },
    },
    captureRepository: captures,
  });
  const firstMetrics = metrics();
  const correctedMetrics = metrics();
  correctedMetrics.qianchuanSpend = { ...correctedMetrics.qianchuanSpend, value: 2000, raw: "2000" };

  await service.importSchedule(12, {
    submissionKey: "schedule:12",
    fingerprint: "snapshot",
    metrics: firstMetrics,
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });
  const result = await service.importSchedule(12, {
    submissionKey: "schedule:12:manual:2026-07-16T14:02:00.000Z",
    fingerprint: "snapshot",
    forceOverwrite: true,
    metrics: correctedMetrics,
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });

  assert.equal(result.idempotent, false);
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1].metrics.qianchuanSpend.value, 2000);
  assert.equal(captures.rows.length, 2);
});

test("已确认的千川数据单不接受自动结构化导入", async () => {
  let imported = false;
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId() {
        return { id: 24, room_name: "水泵直播间", account_name: "大号", status: "completed" };
      },
    },
    qianchuanDataSheetService: {
      async importMetrics() { imported = true; },
      async get(id) { return { id, status: "completed" }; },
    },
    captureRepository: createCaptureRepository(),
  });

  const result = await service.importSchedule(10, {
    submissionKey: "schedule:10:manual",
    forceOverwrite: true,
    metrics: metrics(),
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });

  assert.equal(result.protected, true);
  assert.equal(result.idempotent, true);
  assert.equal(imported, false);
});
test("已有 processing 采集记录时千川并发请求只返回等待，不重复写入", async () => {
  let imported = false;
  const processingRecord = {
    id: 88,
    qianchuan_data_sheet_id: 25,
    fingerprint: "other-snapshot",
    submission_key: "schedule:11",
    status: "processing",
  };
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getByScheduleEntryId() {
        return { id: 25, room_name: "水泵直播间", account_name: "大号", status: "needs_review" };
      },
    },
    qianchuanDataSheetService: {
      async importMetrics() { imported = true; },
      async get(id) { return { id, status: "needs_review" }; },
    },
    captureRepository: {
      async create() { return null; },
      async findBySheetAndSubmissionKey() { return processingRecord; },
      async findBySheetAndFingerprint() { return null; },
      async retry() { return null; },
      async markImported() { return processingRecord; },
      async markFailed() { return processingRecord; },
    },
  });

  const result = await service.importSchedule(11, {
    submissionKey: "schedule:11",
    metrics: metrics(),
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "大号" } },
  });

  assert.equal(result.pending, true);
  assert.equal(imported, false);
});

test("千川结构化导入可按实际续播数据单 ID 写入指定段", async () => {
  const captures = createCaptureRepository();
  const calls = [];
  const service = createQianchuanDashboardImportService({
    qianchuanDataSheetRepository: {
      async getSheet(id) {
        return {
          id: Number(id),
          schedule_entry_id: 7,
          segment_no: 2,
          room_name: "水泵直播间",
          account_name: "小号",
          status: "pending",
        };
      },
      async getByScheduleEntryId() {
        throw new Error("续播导入不应退回按排班查找第 1 段");
      },
    },
    qianchuanDataSheetService: {
      async importMetrics(id, input) {
        calls.push([id, input]);
        return { id, status: "needs_review" };
      },
      async get(id) { return { id, status: "needs_review" }; },
    },
    captureRepository: captures,
  });

  const result = await service.importSheet(82, {
    submissionKey: "sheet:82",
    metrics: metrics(),
    capture: { source: "qianchuan_dashboard", scope: { roomName: "水泵直播间", accountName: "小号" } },
  });

  assert.equal(result.idempotent, false);
  assert.deepEqual(calls.map(([id]) => id), [82]);
  assert.equal(captures.rows[0].qianchuan_data_sheet_id, 82);
});
