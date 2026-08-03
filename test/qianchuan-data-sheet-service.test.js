const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createQianchuanDataSheetService,
} = require("../src/services/qianchuan-data-sheet-service");

function scheduleRow(overrides = {}) {
  return {
    id: 1,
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

test("一个计划排班的多个实际直播段分别生成千川数据单", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() { return [scheduleRow()]; },
    },
    liveDataSheetRepository: {
      async listByBusinessDate() {
        return [
          {
            id: 11,
            schedule_entry_id: 1,
            segment_no: 1,
            business_date: "2026-06-22",
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            operator_name: "陈豪",
            start_minute: 600,
            end_minute: 680,
          },
          {
            id: 12,
            schedule_entry_id: 1,
            segment_no: 2,
            business_date: "2026-06-22",
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            operator_name: "陈豪",
            start_minute: 760,
            end_minute: 900,
          },
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets.length, 2);
  assert.deepEqual(
    result.sheets.map((sheet) => sheet.liveDataSheetId),
    [11, 12]
  );
  assert.deepEqual(
    result.sheets.map((sheet) => sheet.startMinute),
    [600, 760]
  );
});

test("关联直播数据单的 PostgreSQL 日期对象会规范化后再写入千川数据单", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [scheduleRow()];
      },
    },
    liveDataSheetRepository: {
      async listByBusinessDate() {
        return [
          {
            id: 11,
            schedule_entry_id: 1,
            segment_no: 1,
            business_date: new Date("2026-06-22T00:00:00.000Z"),
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            operator_name: "陈豪",
            start_minute: 600,
            end_minute: 720,
          },
        ];
      },
    },
  });

  await service.ensureDay("2026-06-22");

  assert.equal(repository.rows[0].business_date, "2026-06-22");
});

test("同步多个实际直播段时批量读取已关联千川数据单", async () => {
  const repository = createMemoryRepository();
  let batchIds;
  repository.listByLiveDataSheetIds = async (ids) => {
    batchIds = ids;
    return [];
  };
  repository.getByLiveDataSheetId = async () => {
    throw new Error("不应逐段查询关联千川数据单");
  };
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return [scheduleRow()]; } },
    liveDataSheetRepository: {
      async listByBusinessDate() {
        return [
          { id: 11, schedule_entry_id: 1, segment_no: 1, business_date: "2026-06-22", room_name: "直播间 1", host_name: "曾广钰", account_name: "大号", operator_name: "陈豪", start_minute: 600, end_minute: 680 },
          { id: 12, schedule_entry_id: 1, segment_no: 2, business_date: "2026-06-22", room_name: "直播间 1", host_name: "曾广钰", account_name: "大号", operator_name: "陈豪", start_minute: 760, end_minute: 900 },
        ];
      },
    },
  });

  await service.ensureDay("2026-06-22");
  assert.deepEqual(batchIds, [11, 12]);
});

test("关联直播数据单的千川数据单不允许独立改实际时间", async () => {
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

test("相邻场次同直播间同账号但主播变化时自动判定接播", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow(),
          scheduleRow({
            id: 2,
            start_minute: 720,
            end_minute: 840,
            host_names: ["卢家博"],
          }),
          scheduleRow({
            id: 3,
            start_minute: 840,
            end_minute: 900,
            host_names: ["陈晓"],
            account_name: "小号",
          }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets[1].predecessorSheetId, result.sheets[0].id);
  assert.equal(result.sheets[2].predecessorSheetId, null);
});

test("同步排班后检测到新的接播关系时重新扣减已上传指标", async () => {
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
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: { qianchuanGmv: { value: 15000 } },
      normalized_metrics: { qianchuanGmv: { value: 15000, kind: "currency" } },
      final_metrics: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow(),
          scheduleRow({
            id: 2,
            start_minute: 720,
            end_minute: 840,
            host_names: ["卢家博"],
          }),
        ];
      },
    },
  });

  await service.ensureDay("2026-06-22");

  const sheet = repository.rows.find((row) => row.id === 2);
  assert.equal(sheet.predecessor_sheet_id, 1);
  assert.equal(sheet.normalized_metrics.qianchuanGmv.value, 5000);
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
  assert.equal(repository.rows[0].current_snapshot_id, null);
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

test("千川数据单重置清零会释放自动导入场次并刷新后续接播", async () => {
  let reprocessCalls = 0;
  const invalidatedSheetIds = [];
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
      current_snapshot_id: 21,
      raw_metrics: { qianchuanGmv: { value: 10000 } },
      normalized_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 9800, kind: "currency" } },
      manual_overrides: { qianchuanGmv: 9800 },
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
      predecessor_sheet_id: 1,
      raw_metrics: { qianchuanGmv: { value: 15000 } },
      normalized_metrics: { qianchuanGmv: { value: 5000, kind: "currency" } },
      final_metrics: { qianchuanGmv: { value: 4800, kind: "currency" } },
      manual_overrides: {},
    },
  ]);

  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow(),
          scheduleRow({
            id: 2,
            start_minute: 720,
            end_minute: 840,
            host_names: ["卢家博"],
          }),
        ];
      },
    },
    snapshotService: {
      async reprocessSnapshotMetrics() {
        reprocessCalls += 1;
        return {
          metrics: {
            qianchuanGmv: { value: 10000, kind: "currency" },
            qianchuanOnlineViewers: { value: 4, kind: "counter" },
          },
        };
      },
    },
    dashboardCaptureRepository: {
      async invalidateBySheetId(sheetId) {
        invalidatedSheetIds.push(sheetId);
        return [];
      },
    },
  });

  const result = await service.reset(1);
  const refreshed = await service.ensureDay("2026-06-22");

  assert.equal(result.status, "pending");
  assert.equal(result.currentSnapshotId, 21);
  assert.deepEqual(result.rawMetrics, {});
  assert.deepEqual(result.normalizedMetrics, {});
  assert.deepEqual(result.finalMetrics, {});
  assert.deepEqual(result.manualOverrides, {});
  assert.equal(reprocessCalls, 0);
  assert.equal(refreshed.sheets[0].status, "pending");
  assert.deepEqual(refreshed.sheets[0].rawMetrics, {});
  assert.deepEqual(refreshed.sheets[0].normalizedMetrics, {});
  assert.equal(repository.rows[1].status, "waiting_predecessor");
  assert.deepEqual(repository.rows[1].normalized_metrics, {});
  assert.deepEqual(repository.rows[1].final_metrics, {});
  assert.deepEqual(invalidatedSheetIds, [1]);
});

test("打开当天列表时迁移旧的累计字段人工修正并刷新接播扣减", async () => {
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
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      current_snapshot_id: 21,
      raw_metrics: {
        qianchuanNetRevenue: { value: 0, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanNetRevenue: { value: 0, kind: "currency" },
      },
      final_metrics: {
        qianchuanNetRevenue: { value: 1051, kind: "currency" },
      },
      manual_overrides: {
        qianchuanNetRevenue: 1051,
      },
      calculation_warnings: [],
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
      current_snapshot_id: 22,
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
      calculation_warnings: [],
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            id: 1,
            start_minute: 580,
            end_minute: 660,
            host_names: ["刘洋"],
            account_name: "小号",
          }),
          scheduleRow({
            id: 2,
            start_minute: 660,
            end_minute: 780,
            host_names: ["珍珠roro"],
            account_name: "小号",
          }),
        ];
      },
    },
  });

  await service.ensureDay("2026-06-22");

  const predecessor = repository.rows.find((row) => row.id === 1);
  const dependent = repository.rows.find((row) => row.id === 2);
  assert.equal(predecessor.raw_metrics.qianchuanNetRevenue.value, 1051);
  assert.equal(predecessor.normalized_metrics.qianchuanNetRevenue.value, 1051);
  assert.equal(predecessor.final_metrics.qianchuanNetRevenue.value, 1051);
  assert.deepEqual(predecessor.manual_overrides, {});
  assert.equal(dependent.normalized_metrics.qianchuanNetRevenue.value, 2290);
  assert.equal(dependent.final_metrics.qianchuanNetRevenue.value, 2290);
});

test("打开当天列表时用旧截图 OCR 缓存补齐千川在线人数", async () => {
  let reprocessInput;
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
      current_snapshot_id: 21,
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      raw_metrics: {
        qianchuanGmv: { value: 12000, kind: "currency" },
      },
      normalized_metrics: {
        qianchuanGmv: { value: 12000, kind: "currency" },
      },
      final_metrics: {
        qianchuanGmv: { value: 11800, kind: "currency" },
      },
      manual_overrides: {
        qianchuanGmv: 11800,
      },
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [scheduleRow()];
      },
    },
    snapshotService: {
      async reprocessSnapshotMetrics(snapshotId, input) {
        reprocessInput = { snapshotId, input };
        return {
          id: Number(snapshotId),
          metrics: {
            qianchuanGmv: { value: 12000, kind: "currency" },
            qianchuanOnlineViewers: { value: 4, kind: "counter" },
          },
        };
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(reprocessInput.snapshotId, 21);
  assert.ok(reprocessInput.input.definitions);
  assert.equal(result.sheets[0].status, "completed");
  assert.equal(result.sheets[0].rawMetrics.qianchuanOnlineViewers.value, 4);
  assert.equal(
    result.sheets[0].normalizedMetrics.qianchuanOnlineViewers.value,
    4
  );
  assert.equal(result.sheets[0].finalMetrics.qianchuanGmv.value, 11800);
  assert.equal(result.sheets[0].finalMetrics.qianchuanOnlineViewers.value, 4);
});

test("排班删除后其孤儿千川数据单（含 schedule_entry_id 为空）应被清理", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: null,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      current_snapshot_id: null,
    },
    {
      id: 2,
      schedule_entry_id: 99,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 840,
      end_minute: 960,
      status: "pending",
      current_snapshot_id: null,
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: { async listEntries() { return []; } },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(repository.rows.length, 0);
  assert.equal(result.sheets.length, 0);
});

test("千川数据单按千川大屏 scope 选择截图，单张 OCR 后复用新缓存", async () => {
  let listInput;
  let rerunInput;
  let detailsCalls = 0;
  const repository = createMemoryRepository([
    {
      id: 1,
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
