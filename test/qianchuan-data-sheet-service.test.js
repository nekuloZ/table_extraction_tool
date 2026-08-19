const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createQianchuanDataSheetService,
} = require("../src/services/qianchuan-data-sheet-service");

function scheduleRow(overrides = {}) {
  return {
    id: 1,
    room_id: 1,
    schedule_date: "2026-06-22",
    room_name: "直播间 1",
    start_minute: 600,
    end_minute: 720,
    host_names: ["曾广钰"],
    account_name: "大号",
    operator_name: "陈豪",
    notes: "",
    ...overrides,
  };
}

function createMemoryRepository(initial = []) {
  const rows = initial.map((row) => ({ ...row }));
  let nextId = rows.length + 1;
  return {
    rows,
    async getSheet(id) {
      return rows.find((row) => Number(row.id) === Number(id)) || null;
    },
    async getByScheduleEntryId(id) {
      return (
        rows.find(
          (row) => Number(row.schedule_entry_id) === Number(id)
        ) || null
      );
    },
    async listByBusinessDate(date) {
      return rows.filter((row) => row.business_date === date);
    },
    async listContinuationCandidates(date) {
      return rows.filter(
        (row) =>
          row.business_date === date ||
          row.business_date ===
            new Date(new Date(date).getTime() - 86400000)
              .toISOString()
              .slice(0, 10)
      );
    },
    async createFromSchedule(snapshot) {
      const row = {
        id: nextId,
        status: "pending",
        continuation_mode: "auto",
        predecessor_sheet_id: null,
        current_snapshot_id: null,
        raw_metrics: {},
        normalized_metrics: {},
        final_metrics: {},
        manual_overrides: {},
        calculation_warnings: [],
        upstream_changed: false,
        ...snapshot,
      };
      nextId += 1;
      rows.push(row);
      return row;
    },
    async updateFromSchedule(id, snapshot) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, snapshot);
      return row;
    },
    async updateContinuation(id, predecessorSheetId) {
      const row = rows.find((item) => item.id === id);
      row.predecessor_sheet_id = predecessorSheetId;
      return row;
    },
    async setContinuation(id, mode, predecessorSheetId) {
      const row = rows.find((item) => item.id === id);
      row.continuation_mode = mode;
      row.predecessor_sheet_id = predecessorSheetId;
      return row;
    },
    async listDependents(id) {
      return rows.filter(
        (row) => Number(row.predecessor_sheet_id) === Number(id)
      );
    },
    async markProcessing(id) {
      const row = rows.find((item) => item.id === id);
      row.status = "processing";
      return row;
    },
    async saveRecognition(id, input) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, input);
      return row;
    },
    async saveRecalculation(id, input) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, input);
      return row;
    },
    async markFailed(id, message) {
      const row = rows.find((item) => item.id === id);
      row.status = "failed";
      row.error_message = message;
      return row;
    },
    async resetSheet(id) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, {
        raw_metrics: {},
        normalized_metrics: {},
        final_metrics: {},
        manual_overrides: {},
        calculation_warnings: [],
        upstream_changed: false,
        status: "pending",
        error_message: null,
        not_started_reason: null,
        confirmed_at: null,
      });
      return row;
    },
    async confirmSheet(id, input) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, input, {
        status: "completed",
        confirmed_at: new Date(),
      });
      return row;
    },
    async markUpstreamChanged(id) {
      const row = rows.find((item) => item.id === id);
      row.upstream_changed = true;
      row.status = "needs_review";
      return row;
    },
    async deleteSheet(id) {
      const index = rows.findIndex((item) => item.id === id);
      if (index !== -1) rows.splice(index, 1);
    },
    async updateContext(id, input) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, input, { context_overridden: true });
      return row;
    },
  };
}

function createSnapshotService(metrics = {}) {
  return {
    async uploadSnapshot() {
      return {
        snapshot: {
          id: 99,
          metrics,
        },
      };
    },
  };
}

test("关联直播数据单的千川数据单不允许独立改实际时间", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      room_id: 1,
      live_data_sheet_id: 11,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
  });

  await assert.rejects(
    () => service.updateContext(1, { startMinute: 620, endMinute: 700 }),
    /请在直播数据单中修改/
  );
});

test("直播源已转为历史时，千川的 OCR、插件与人工写入统一拒绝", async () => {
  const repository = createMemoryRepository([
    {
      id: 3,
      schedule_entry_id: 1,
      live_data_sheet_id: 11,
      live_source_schedule_entry_id: null,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
    },
  ]);
  const service = createQianchuanDataSheetService({ repository, scheduleRepository: {} });

  await assert.rejects(
    () => service.importMetrics(3, { metrics: { qianchuanGmv: 100 } }),
    (error) => error.code === "SHEET_HISTORICAL_READ_ONLY" &&
      error.details?.readOnlyReason === "SOURCE_SCHEDULE_DELETED"
  );
});

test("可以通过 JSON 直接导入指标而不需要截图", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  const result = await service.importMetrics(1, {
    metrics: {
      qianchuanGmv: { value: 10000, kind: "currency" },
      qianchuanSpend: { value: 2000, kind: "currency" },
    },
  });

  assert.equal(result.status, "needs_review");
  assert.equal(result.normalizedMetrics.qianchuanGmv.value, 10000);
  assert.equal(result.normalizedMetrics.qianchuanPaymentRoi.value, 5);
  assert.equal(result.normalizedMetrics.qianchuanHourlyGmv.value, 5000);
  assert.equal(result.normalizedMetrics.qianchuanHourlySpend.value, 1000);
  assert.equal(repository.rows[0].current_snapshot_id, null);
});

test("历史插件版本补算千川每小时指标时只追加系统版本", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 4,
      schedule_entry_id: 1,
      business_date: "2026-08-19",
      room_name: "直播间 1",
      host_name: "邓旋颖",
      account_name: "小小号",
      start_minute: 360,
      end_minute: 600,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {},
      normalized_metrics: {
        qianchuanGmv: { value: 10000, kind: "currency" },
        qianchuanSpend: { value: 2000, kind: "currency" },
      },
      final_metrics: {},
    },
  ]);
  repository.listByDateRange = async () => repository.rows;
  const versions = new Map([
    [1, {
      id: 91,
      version_data: {
        baseMetrics: {
          qianchuanGmv: { value: 10000, kind: "currency" },
          qianchuanSpend: { value: 2000, kind: "currency" },
        },
        calculatedMetrics: {
          qianchuanGmv: { value: 10000, kind: "currency" },
          qianchuanSpend: { value: 2000, kind: "currency" },
          qianchuanPaymentRoi: { value: 5, kind: "multiple" },
        },
        finalMetrics: {},
        sourceInputVersionId: 44,
        sourceType: "plugin_auto",
      },
    }],
  ]);
  const appended = [];
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion({ sheetId }) {
        return versions.get(Number(sheetId)) || null;
      },
      async appendCurrentVersion(input) {
        appended.push(input);
        const next = { id: 92, version_data: input.versionData };
        versions.set(Number(input.sheetId), next);
        return {
          version: next,
          sheet: repository.rows.find((row) => Number(row.id) === Number(input.sheetId)),
        };
      },
    },
  });

  const preview = await service.inspectHistoricalHourlyMetricRepairs({
    startDate: "2026-08-19",
    endDate: "2026-08-19",
  });
  assert.deepEqual(preview.candidates.map((item) => item.sheetId), [1]);
  assert.deepEqual(
    preview.candidates[0].changedMetricKeys.sort(),
    ["qianchuanHourlyGmv", "qianchuanHourlySpend"]
  );

  const repaired = await service.repairHistoricalHourlyMetrics({
    startDate: "2026-08-19",
    endDate: "2026-08-19",
  });
  assert.deepEqual(repaired.repaired.map((item) => item.sheetId), [1]);
  assert.equal(repository.rows[0].status, "needs_review");
  assert.equal(repository.rows[0].raw_metrics.qianchuanGmv, undefined);
  assert.equal(repository.rows[0].normalized_metrics.qianchuanHourlyGmv.value, 2500);
  assert.equal(repository.rows[0].normalized_metrics.qianchuanHourlySpend.value, 500);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].origin, "system_recalculation");
  assert.equal(appended[0].calculationVersion, "qianchuan-hourly-metrics-v1");
  assert.equal(appended[0].versionData.recalculationReason, "derive_hourly_metrics");
  assert.equal(appended[0].versionData.baseMetrics.qianchuanGmv.value, 10000);
  assert.equal(appended[0].versionData.calculatedMetrics.qianchuanHourlyGmv.value, 2500);

  const afterRepair = await service.inspectHistoricalHourlyMetricRepairs({
    startDate: "2026-08-19",
    endDate: "2026-08-19",
  });
  assert.deepEqual(afterRepair.candidates, []);
  assert.deepEqual(afterRepair.unchanged.map((item) => item.sheetId), [1]);
});

test("接播场次上传时扣减前序累计指标", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 10000 } },
      normalized_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: createSnapshotService({
      qianchuanGmv: { value: 15000, kind: "currency" },
    }),
  });

  await service.upload(2, { file: {}, sourceIp: "127.0.0.1" });

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 5000);
  assert.equal(sheet.status, "needs_review");
});

test("前序未确认时接播场次进入 waiting_predecessor", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 10000 } },
      normalized_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
      final_metrics: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: createSnapshotService({
      qianchuanGmv: { value: 15000, kind: "currency" },
    }),
  });

  await service.upload(2, { file: {}, sourceIp: "127.0.0.1" });

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(sheet.status, "waiting_predecessor");
  assert.equal(Object.keys(sheet.normalized_metrics).length, 0);
});

test("确认前序后自动解锁并扣减等待中的接播数据单", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 10000 } },
      normalized_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
      final_metrics: {},
      manual_overrides: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "waiting_predecessor",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      raw_metrics: { qianchuanGmv: { value: 15000 } },
      normalized_metrics: {},
      final_metrics: {},
      manual_overrides: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  await service.confirm(1);

  const dependent = repository.rows.find((row) => row.id === 2);
  assert.equal(dependent.status, "needs_review");
  assert.equal(dependent.normalized_metrics.qianchuanGmv.value, 5000);
});

test("三场次连续接播时第三场扣减前序原始累计值", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 10000 } },
      normalized_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      raw_metrics: { qianchuanGmv: { value: 15000 } },
      normalized_metrics: { qianchuanGmv: { value: 5000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 5000, kind: "currency" } },
    },
    {
      id: 3,
      schedule_entry_id: 3,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "陈晓",
      account_name: "大号",
      start_minute: 840,
      end_minute: 960,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: 2,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: createSnapshotService({
      qianchuanGmv: { value: 22000, kind: "currency" },
    }),
  });

  await service.upload(3, { file: {}, sourceIp: "127.0.0.1" });

  const sheet = repository.rows.find((row) => row.id === 3);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 7000);
});

test("接播后用扣减后的千川基础指标重算 ROI 和转化率", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {
        qianchuanGmv: { value: 10000 },
        qianchuanSpend: { value: 1000 },
        qianchuanTotalDealOrders: { value: 10 },
        qianchuanViewers: { value: 1000 },
        qianchuanExposureCount: { value: 2000 },
      },
      normalized_metrics: {},
      final_metrics: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: createSnapshotService({
      qianchuanGmv: { value: 16000, kind: "currency" },
      qianchuanSpend: { value: 1200, kind: "currency" },
      qianchuanTotalDealOrders: { value: 12, kind: "counter" },
      qianchuanViewers: { value: 1500, kind: "counter" },
      qianchuanExposureCount: { value: 4000, kind: "counter" },
      qianchuanPaymentRoi: { value: 13.3333, kind: "multiple" },
      qianchuanViewConversionRate: { value: 0.8, kind: "ratio" },
      qianchuanExposureViewRate: { value: 37.5, kind: "ratio" },
    }),
  });

  await service.upload(2, { file: {}, sourceIp: "127.0.0.1" });

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 6000);
  assert.equal(sheet.normalized_metrics.qianchuanSpend.value, 200);
  assert.equal(sheet.normalized_metrics.qianchuanTotalDealOrders.value, 2);
  assert.equal(sheet.normalized_metrics.qianchuanViewers.value, 500);
  assert.equal(sheet.normalized_metrics.qianchuanPaymentRoi.value, 30);
  assert.equal(sheet.normalized_metrics.qianchuanTotalOrderCost.value, 100);
  assert.equal(sheet.normalized_metrics.qianchuanViewConversionRate.value, 0.4);
  assert.equal(sheet.normalized_metrics.qianchuanExposureViewRate.value, 25);
  assert.equal(sheet.normalized_metrics.qianchuanHourlyGmv.value, 3000);
  assert.equal(sheet.normalized_metrics.qianchuanHourlySpend.value, 100);
  assert.equal(sheet.normalized_metrics.qianchuanHourlyViewers.value, 250);
});

test("waiting_predecessor 状态不能直接确认", async () => {
  const repository = createMemoryRepository([
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "waiting_predecessor",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      raw_metrics: { qianchuanGmv: { value: 15000 } },
      normalized_metrics: { qianchuanGmv: { value: 5000, kind: "currency" } },
      final_metrics: {},
      manual_overrides: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  await assert.rejects(
    () => service.confirm(2),
    /前序接播数据尚未确认/
  );
});

test("千川在线人数人工修正写回 OCR 原值并自动重算", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {
        qianchuanGmv: { value: 10000, kind: "currency" },
        qianchuanOnlineViewers: { value: 0, kind: "counter" },
      },
      normalized_metrics: {
        qianchuanGmv: { value: 10000, kind: "currency" },
        qianchuanOnlineViewers: { value: 0, kind: "counter" },
      },
      final_metrics: {},
      manual_overrides: {},
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  await assert.rejects(
    () =>
      service.confirm(1, {
        manualOverrides: { qianchuanNetOrderSettlementRate: 99 },
      }),
    /派生指标不能人工修正/
  );

  const updated = await service.confirm(1, {
    manualOverrides: {
      qianchuanOnlineViewers: 20,
    },
  });

  const row = repository.rows.find((item) => item.id === 1);
  assert.equal(row.raw_metrics.qianchuanOnlineViewers.value, 20);
  assert.equal(row.normalized_metrics.qianchuanOnlineViewers.value, 20);
  assert.equal(row.final_metrics.qianchuanOnlineViewers.value, 20);
  assert.deepEqual(row.manual_overrides, {});
  assert.equal(updated.finalMetrics.qianchuanOnlineViewers.value, 20);
});

test("接播累计字段人工修正按截图累计值保存后再扣减", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {
        qianchuanNetRevenue: { value: 10000, kind: "currency" },
        qianchuanSpend: { value: 1000, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanNetRevenue: { value: 10000, kind: "currency" },
        qianchuanSpend: { value: 1000, kind: "currency" },
      },
      final_metrics: {
        qianchuanNetRevenue: { value: 10000, kind: "currency" },
        qianchuanSpend: { value: 1000, kind: "currency" },
      },
      manual_overrides: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      raw_metrics: {
        qianchuanSpend: { value: 1529.79, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanSpend: { value: 529.79, kind: "currency" },
      },
      final_metrics: {},
      manual_overrides: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  const updated = await service.confirm(2, {
    manualOverrides: {
      qianchuanNetRevenue: 14615,
    },
  });

  const row = repository.rows.find((item) => item.id === 2);
  assert.equal(row.raw_metrics.qianchuanNetRevenue.value, 14615);
  assert.equal(row.normalized_metrics.qianchuanNetRevenue.value, 4615);
  assert.equal(row.final_metrics.qianchuanNetRevenue.value, 4615);
  assert.equal(row.final_metrics.qianchuanNetRevenueRoi.value, 8.711);
  assert.deepEqual(row.manual_overrides, {});
  assert.equal(updated.finalMetrics.qianchuanNetRevenue.value, 4615);
});

test("非接播前序累计字段人工修正写入原始累计并刷新后续扣减", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "刘洋",
      account_name: "小号",
      start_minute: 580,
      end_minute: 660,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {
        qianchuanNetRevenue: { value: 0, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanNetRevenue: { value: 0, kind: "currency" },
      },
      final_metrics: {},
      manual_overrides: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "珍珠roro",
      account_name: "小号",
      start_minute: 660,
      end_minute: 780,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      raw_metrics: {
        qianchuanNetRevenue: { value: 3341, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanNetRevenue: { value: 3341, kind: "currency" },
      },
      final_metrics: {
        qianchuanNetRevenue: { value: 3341, kind: "currency" },
      },
      manual_overrides: {},
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  await service.confirm(1, {
    manualOverrides: {
      qianchuanNetRevenue: 1051,
    },
  });

  const predecessor = repository.rows.find((row) => row.id === 1);
  const dependent = repository.rows.find((row) => row.id === 2);
  assert.equal(predecessor.raw_metrics.qianchuanNetRevenue.value, 1051);
  assert.equal(predecessor.normalized_metrics.qianchuanNetRevenue.value, 1051);
  assert.equal(predecessor.final_metrics.qianchuanNetRevenue.value, 1051);
  assert.deepEqual(predecessor.manual_overrides, {});
  assert.equal(dependent.normalized_metrics.qianchuanNetRevenue.value, 2290);
  assert.equal(dependent.final_metrics.qianchuanNetRevenue.value, 2290);
});

test("手动设置接播关系后重新计算", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      room_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 8000 } },
      normalized_metrics: { qianchuanGmv: { value: 8000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 8000, kind: "currency" } },
    },
    {
      id: 2,
      schedule_entry_id: 2,
      room_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "needs_review",
      continuation_mode: "manual_no",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 12000 } },
      normalized_metrics: { qianchuanGmv: { value: 12000, kind: "currency" } },
      final_metrics: {},
      manual_overrides: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  const updated = await service.setContinuation(2, {
    mode: "manual_yes",
    predecessorSheetId: 1,
  });

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(updated.continuationMode, "manual_yes");
  assert.equal(updated.predecessorSheetId, 1);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 4000);
});

test("未开播前序不扣减后续场次", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "not_started",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {},
      normalized_metrics: {},
      final_metrics: {},
    },
    {
      id: 2,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "pending",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: createSnapshotService({
      qianchuanGmv: { value: 12000, kind: "currency" },
    }),
  });

  await service.upload(2, { file: {}, sourceIp: "127.0.0.1" });

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 12000);
  assert.equal(sheet.status, "needs_review");
});

test("千川数据单按千川大屏 scope 选择截图，单张 OCR 后复用新缓存", async () => {
  let listInput;
  let rerunInput;
  let detailsCalls = 0;
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      live_data_sheet_id: 11,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      current_snapshot_id: null,
      raw_metrics: {},
      normalized_metrics: {},
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: [],
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
    snapshotService: {
      async listCandidates(input) {
        listInput = input;
        return [
          {
            id: 21,
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "qianchuan_dashboard",
            ocrStatus: "pending",
          },
        ];
      },
      async getSnapshotDetails(snapshotId) {
        detailsCalls += 1;
        return {
          snapshot: {
            id: Number(snapshotId),
            status: detailsCalls === 1 ? "pending" : "success",
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "qianchuan_dashboard",
            metrics:
              detailsCalls === 1
                ? {}
                : {
                    qianchuanGmv: { value: 10000, kind: "currency" },
                    qianchuanSpend: { value: 2000, kind: "currency" },
                  },
          },
        };
      },
      async rerunOcr(snapshotId, input) {
        rerunInput = { snapshotId, input };
      },
    },
  });

  const candidates = await service.listSnapshots(1);
  const updated = await service.rerunSnapshotOcr(1, 21);

  assert.deepEqual(listInput, {
    businessDate: "2026-06-22",
    roomName: "直播间 1",
    accountName: "大号",
    profileType: "qianchuan_dashboard",
    includeAdjacentDays: false,
  });
  assert.equal(candidates.snapshots[0].id, 21);
  assert.equal(rerunInput.snapshotId, 21);
  assert.ok(rerunInput.input.definitions);
  assert.equal(repository.rows[0].current_snapshot_id, 21);
  assert.equal(updated.normalizedMetrics.qianchuanGmv.value, 10000);
  assert.equal(updated.normalizedMetrics.qianchuanSpend.value, 2000);
});
