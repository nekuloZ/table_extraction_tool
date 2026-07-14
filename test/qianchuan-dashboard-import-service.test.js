const assert = require("node:assert/strict");
const test = require("node:test");

const {
  RAW_METRIC_KEYS,
  createQianchuanDashboardImportService,
  normalizeCapture,
} = require("../src/services/qianchuan-dashboard-import-service");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("../src/domain/qianchuan-metric-definitions");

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
      if (rows.some((row) => row.qianchuan_data_sheet_id === input.sheetId && row.fingerprint === input.fingerprint)) {
        return null;
      }
      const row = {
        id: rows.length + 1,
        qianchuan_data_sheet_id: input.sheetId,
        fingerprint: input.fingerprint,
        captured_at: input.capturedAt,
        status: "processing",
      };
      rows.push(row);
      return row;
    },
    async findBySheetAndFingerprint(sheetId, fingerprint) {
      return rows.find((row) => row.qianchuan_data_sheet_id === Number(sheetId) && row.fingerprint === fingerprint) || null;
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
