const assert = require("node:assert/strict");
const test = require("node:test");
const ExcelJS = require("exceljs");

const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");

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
    async createFromSchedule(snapshot) {
      const row = {
        id: nextId,
        status: "pending",
        continuation_mode: "auto",
        predecessor_sheet_id: null,
        current_snapshot_id: null,
        locked_at: null,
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
    async deleteSheet(id) {
      const index = rows.findIndex((item) => item.id === id);
      if (index !== -1) rows.splice(index, 1);
    },
    async saveRecalculation(id, input) {
      const row = rows.find((item) => item.id === id);
      Object.assign(row, input);
      return row;
    },
  };
}

function createLifecycleRepository(initial) {
  const rows = initial.map((row) => ({
    raw_metrics: {},
    normalized_metrics: {},
    calculated_metrics: {},
    final_metrics: {},
    manual_overrides: {},
    calculation_warnings: [],
    upstream_changed: false,
    ...row,
  }));
  const get = (id) => rows.find((row) => Number(row.id) === Number(id));
  return {
    rows,
    async getSheet(id) {
      return get(id) || null;
    },
    async claimDashboardImport(id, submissionKey) {
      const row = get(id);
      if (
        row.status === "completed" ||
        !["pending", "failed"].includes(row.dashboard_import_status || "pending") ||
        (row.dashboard_import_key && row.dashboard_import_key !== submissionKey)
      ) {
        return null;
      }
      Object.assign(row, {
        dashboard_import_key: submissionKey,
        dashboard_import_status: "processing",
        dashboard_import_error: null,
      });
      return row;
    },
    async markDashboardImportImported(id) {
      Object.assign(get(id), {
        dashboard_import_status: "imported",
        dashboard_import_error: null,
        dashboard_imported_at: new Date(),
      });
      return get(id);
    },
    async markDashboardImportFailed(id, message) {
      Object.assign(get(id), {
        dashboard_import_status: "failed",
        dashboard_import_error: message,
      });
      return get(id);
    },
    async markProcessing(id) {
      Object.assign(get(id), { status: "processing", locked_at: new Date() });
      return get(id);
    },
    async saveRecognition(id, input) {
      Object.assign(get(id), input);
      return get(id);
    },
    async saveSnapshotVersions(id, snapshotVersions) {
      Object.assign(get(id), { snapshot_versions: snapshotVersions || {} });
      return get(id);
    },
    async markFailed(id, message) {
      Object.assign(get(id), { status: "failed", error_message: message });
      return get(id);
    },
    async resetSheet(id) {
      Object.assign(get(id), {
        product_name: null,
        raw_metrics: {},
        normalized_metrics: {},
        calculated_metrics: {},
        final_metrics: {},
        manual_overrides: {},
        calculation_warnings: [],
        upstream_changed: false,
        status: "pending",
        error_message: null,
        not_started_reason: null,
        confirmed_at: null,
        locked_at: null,
      });
      return get(id);
    },
    async confirmSheet(id, input) {
      Object.assign(get(id), {
        ...input,
        status: "completed",
        confirmed_at: new Date(),
        locked_at: new Date(),
      });
      return get(id);
    },
    async markNotStarted(id, input) {
      Object.assign(get(id), {
        ...input,
        status: "not_started",
        final_metrics: {},
        locked_at: new Date(),
      });
      return get(id);
    },
    async listDependents(id) {
      return rows.filter(
        (row) => Number(row.predecessor_sheet_id) === Number(id)
      );
    },
    async saveRecalculation(id, input) {
      Object.assign(get(id), input);
      return get(id);
    },
    async markUpstreamChanged(id) {
      Object.assign(get(id), {
        upstream_changed: true,
        status: "needs_review",
      });
      return get(id);
    },
    async updateContext(id, input) {
      Object.assign(get(id), input, { context_overridden: true });
      return get(id);
    },
  };
}

test("按排班幂等生成每日数据单并保留跨日班次", async () => {
  const repository = createMemoryRepository();
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            start_minute: 1320,
            end_minute: 1560,
          }),
        ];
      },
    },
  });

  const first = await service.ensureDay("2026-06-22");
  const second = await service.ensureDay("2026-06-22");

  assert.equal(first.sheets.length, 1);
  assert.equal(second.sheets.length, 1);
  assert.equal(repository.rows.length, 1);
  assert.equal(first.sheets[0].businessDate, "2026-06-22");
  assert.equal(first.sheets[0].endMinute, 1560);
});

test("相邻场次同直播间同账号但主播变化时自动判定接播", async () => {
  const repository = createMemoryRepository();
  const service = createLiveDataSheetService({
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

test("不规范的多主播排班不会生成数据单并返回问题", async () => {
  const repository = createMemoryRepository();
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            host_names: ["曾广钰", "卢家博"],
          }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets.length, 0);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0].message, /只能对应一位主播/);
});

test("已经上传的数据单仍按 schedule id 同步排班基础信息", async () => {
  const repository = createMemoryRepository([
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      current_snapshot_id: 9,
      locked_at: new Date(),
      context_overridden: false,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            start_minute: 660,
            end_minute: 780,
            host_names: ["卢家博"],
          }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets[0].hostName, "卢家博");
  assert.equal(result.sheets[0].startMinute, 660);
  assert.equal(result.sheets[0].endMinute, 780);
});

test("人工调整实际信息后不再被排班自动覆盖", async () => {
  const repository = createMemoryRepository([
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "实际主播",
      account_name: "临时账号",
      operator_name: "现场运营",
      start_minute: 630,
      end_minute: 750,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      current_snapshot_id: 9,
      locked_at: new Date(),
      context_overridden: true,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [scheduleRow()];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets[0].hostName, "实际主播");
  assert.equal(result.sheets[0].accountName, "临时账号");
  assert.equal(result.sheets[0].startMinute, 630);
});

test("排班改期后仍通过 schedule id 更新原数据单", async () => {
  const repository = createMemoryRepository([
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      current_snapshot_id: 9,
      context_overridden: false,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            schedule_date: "2026-06-23",
          }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-23");

  assert.equal(repository.rows.length, 1);
  assert.equal(result.sheets[0].id, 8);
  assert.equal(result.sheets[0].businessDate, "2026-06-23");
});

test("排班时间同步后重新计算每小时指标", async () => {
  const repository = createMemoryRepository([
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      current_snapshot_id: 9,
      locked_at: new Date(),
      context_overridden: false,
      normalized_metrics: {
        qianchuanSpend: { value: 1200, kind: "currency" },
      },
      calculated_metrics: {
        qianchuanSpend: { value: 1200, kind: "currency" },
        hourlySpend: { value: 600, kind: "currency" },
      },
      final_metrics: {},
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({
            start_minute: 600,
            end_minute: 840,
          }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets[0].endMinute, 840);
  assert.equal(result.sheets[0].calculatedMetrics.hourlySpend.value, 300);
});

test("调整数据单实际信息后标记为人工覆盖", async () => {
  const repository = createLifecycleRepository([
    {
      id: 8,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const result = await service.updateContext(8, {
    hostName: "卢家博",
  });

  assert.equal(result.hostName, "卢家博");
  assert.equal(result.contextOverridden, true);
});

test("实际数据单可新增断播后的续播段，并保留同一原排班关联", async () => {
  const rows = [
    {
      id: 8,
      revision: 3,
      schedule_entry_id: 1,
      segment_no: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 680,
      context_overridden: true,
      status: "pending",
    },
  ];
  const repository = {
    async getSheet(id) {
      return rows.find((row) => Number(row.id) === Number(id)) || null;
    },
    async listByScheduleEntryId(scheduleEntryId) {
      return rows.filter(
        (row) => Number(row.schedule_entry_id) === Number(scheduleEntryId)
      );
    },
  };
  let actualSegmentInput;
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    actualSegmentRepository: {
      async createActualSegment(input) {
        actualSegmentInput = input;
        const liveSheet = {
          ...rows[0],
          id: 9,
          segment_no: 2,
          start_minute: input.range.start_minute,
          end_minute: input.range.end_minute,
          revision: 1,
        };
        rows.push(liveSheet);
        return { liveSheet, qianchuanSheet: { id: 19 } };
      },
    },
  });

  const result = await service.createActualSegment(8, {
    startMinute: 760,
    endMinute: 900,
    // 数据采集可能刚刷新来源数据单；续播创建应按时段互斥，而非来源版本拒绝。
    expectedRevision: 1,
  });

  assert.equal(result.id, 9);
  assert.equal(result.scheduleEntryId, 1);
  assert.equal(result.segmentNo, 2);
  assert.deepEqual(actualSegmentInput, {
    sourceSheetId: 8,
    range: { start_minute: 760, end_minute: 900 },
  });
});

test("实际数据单续播段拒绝与已有段次重叠", async () => {
  const row = {
    id: 8,
    schedule_entry_id: 1,
    business_date: "2026-06-22",
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    start_minute: 600,
    end_minute: 720,
    context_overridden: true,
    status: "pending",
  };
  const service = createLiveDataSheetService({
    repository: {
      async getSheet() { return row; },
      async listByScheduleEntryId() { return [row]; },
    },
    scheduleRepository: {},
    actualSegmentRepository: {
      async createActualSegment() {
        throw new Error("不应写入重叠段次");
      },
    },
  });

  await assert.rejects(
    () => service.createActualSegment(8, { startMinute: 700, endMinute: 780 }),
    /不能与同一排班的已有数据单重叠/
  );
});

test("只能删除手动新增的续播数据单，并交给续播事务清理派生数据", async () => {
  const primary = {
    id: 8,
    schedule_entry_id: 1,
    segment_no: 1,
    status: "pending",
  };
  const actualSegment = {
    ...primary,
    id: 9,
    segment_no: 2,
  };
  const rows = [primary, actualSegment];
  const deletedInputs = [];
  const service = createLiveDataSheetService({
    repository: {
      async getSheet(id) {
        return rows.find((row) => Number(row.id) === Number(id)) || null;
      },
    },
    scheduleRepository: {},
    actualSegmentRepository: {
      async deleteActualSegment(input) {
        deletedInputs.push(input);
        return actualSegment;
      },
    },
  });

  await assert.rejects(() => service.deleteActualSegment(8), /主数据单不能删除/);
  assert.deepEqual(await service.deleteActualSegment(9), {
    id: 9,
    segmentNo: 2,
    deleted: true,
  });
  assert.deepEqual(deletedInputs, [{ liveDataSheetId: 9 }]);
});

test("修改直播数据单实际时间时，同步调用千川事务写入", async () => {
  const rows = [
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      product_name: "水泵",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
    },
  ];
  const repository = {
    async getSheet(id) { return rows.find((row) => row.id === Number(id)) || null; },
    async listDependents() { return []; },
  };
  let synchronizedContext;
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    actualSegmentRepository: {
      async updateLiveContextAndSyncQianchuan(input) {
        synchronizedContext = input.context;
        Object.assign(rows[0], input.context, { context_overridden: true });
        return { liveSheet: rows[0], qianchuanSheet: { id: 18 } };
      },
    },
  });

  const result = await service.updateContext(8, {
    startMinute: 620,
    endMinute: 700,
    expectedRevision: 4,
  });

  assert.equal(result.startMinute, 620);
  assert.equal(result.endMinute, 700);
  assert.equal(synchronizedContext.expected_revision, 4);
  assert.equal(synchronizedContext.start_minute, 620);
  assert.equal(synchronizedContext.end_minute, 700);
});

test("实际数据单导出只使用实际数据单时段", async () => {
  const service = createLiveDataSheetService({
    repository: {
      async listByDateRange() {
        return [
          {
            id: 8,
            revision: 1,
            schedule_entry_id: 1,
            segment_no: 2,
            business_date: "2026-06-22",
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            start_minute: 760,
            end_minute: 900,
            context_overridden: true,
            status: "pending",
          },
          {
            id: 9,
            revision: 1,
            schedule_entry_id: 1,
            segment_no: 3,
            business_date: "2026-06-22",
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            start_minute: 920,
            end_minute: 960,
            context_overridden: false,
            status: "pending",
          },
          {
            id: 10,
            revision: 1,
            schedule_entry_id: 1,
            segment_no: 4,
            business_date: "2026-06-22",
            room_name: "直播间 1",
            host_name: "曾广钰",
            account_name: "大号",
            start_minute: 980,
            end_minute: 1020,
            context_overridden: true,
            status: "not_started",
          },
        ];
      },
    },
    scheduleRepository: {},
    now: () => new Date("2026-06-22T08:00:00.000Z"),
  });

  const result = await service.exportActual({ startDate: "2026-06-22", endDate: "2026-06-22" });

  assert.match(result.filename, /直播实际数据单_2026-06-22至2026-06-22_全部直播间\.xlsx/);
  assert.ok(Buffer.isBuffer(result.buffer));
  assert.ok(result.buffer.length > 0);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  const worksheet = workbook.getWorksheet("实际直播数据");
  assert.equal(worksheet.getRow(5).getCell(4).value, 2);
  assert.equal(worksheet.getRow(6).getCell(1).value, null);
});

test("打开当天列表时自动刷新旧版 OCR 转化率缓存", async () => {
  const repository = createMemoryRepository([
    {
      id: 8,
      schedule_entry_id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "failed",
      continuation_mode: "auto",
      predecessor_sheet_id: null,
      normalized_metrics: {
        liveRevenue: { value: 5795, kind: "currency" },
        dealPeople: { value: 86, kind: "counter" },
        cumulativeViewers: { value: 1313, kind: "counter" },
        exposureCount: { value: 32600, kind: "counter" },
      },
      calculated_metrics: {
        viewConversionRate: {
          raw: "6.55%",
          value: 6.55,
          kind: "ratio",
        },
      },
      final_metrics: {},
      current_snapshot_id: 9,
      locked_at: new Date(),
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [scheduleRow()];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(result.sheets[0].status, "needs_review");
  assert.equal(
    result.sheets[0].calculatedMetrics.viewConversionRate.value,
    6.5499
  );
  assert.equal(
    result.sheets[0].calculatedMetrics.clickConversionRate,
    undefined
  );
});

test("排班删除后其孤儿数据单（含 schedule_entry_id 为空）应被清理", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: null,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      current_snapshot_id: null,
      continuation_mode: "auto",
      predecessor_sheet_id: null,
    },
    {
      id: 2,
      schedule_entry_id: 99,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 840,
      end_minute: 960,
      status: "pending",
      current_snapshot_id: null,
      continuation_mode: "auto",
      predecessor_sheet_id: null,
    },
    {
      id: 3,
      schedule_entry_id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "小颖",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 960,
      end_minute: 1080,
      status: "pending",
      current_snapshot_id: 1,
      continuation_mode: "auto",
      predecessor_sheet_id: null,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {
      async listEntries() {
        return [
          scheduleRow({ id: 2, start_minute: 960, end_minute: 1080, host_names: ["小颖"] }),
        ];
      },
    },
  });

  const result = await service.ensureDay("2026-06-22");

  assert.equal(repository.rows.length, 1);
  assert.equal(repository.rows[0].id, 3);
  assert.equal(result.sheets.length, 1);
  assert.equal(result.sheets[0].hostName, "小颖");
});

test("可以通过 JSON 直接导入指标而不需要截图", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      schedule_entry_id: 1,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const result = await service.importMetrics(1, {
    metrics: {
      liveRevenue: { value: 5795, kind: "currency" },
      dealPeople: { value: 86, kind: "counter" },
      qianchuanSpend: { value: 1702.56, kind: "currency" },
    },
    productName: "测试商品",
  });

  assert.equal(result.status, "needs_review");
  assert.equal(result.calculatedMetrics.liveRevenue.value, 5795);
  assert.equal(result.calculatedMetrics.paymentRoi.value, 3.4037);
  assert.equal(result.productName, "测试商品");
  assert.equal(repository.rows[0].current_snapshot_id, null);
});

test("上传识别后先进入待确认，确认后解锁等待中的接播数据单", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      predecessor_sheet_id: null,
      continuation_mode: "auto",
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "waiting_predecessor",
      predecessor_sheet_id: 1,
      continuation_mode: "auto",
      normalized_metrics: {
        liveRevenue: { value: 1500, kind: "currency" },
      },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    snapshotService: {
      async uploadSnapshot() {
        return {
          snapshot: {
            id: 9,
            metrics: {
              liveRevenue: { value: 1000, kind: "currency" },
            },
          },
        };
      },
    },
  });

  const recognized = await service.upload(1, {
    file: { buffer: Buffer.from("image") },
    sourceIp: "127.0.0.1",
  });
  assert.equal(recognized.status, "needs_review");
  assert.deepEqual(recognized.finalMetrics, {});

  const confirmed = await service.confirm(1, {
    manualOverrides: { liveRevenue: 980, netRevenue: 950 },
  });
  assert.equal(confirmed.status, "completed");
  assert.equal(confirmed.finalMetrics.liveRevenue.value, 980);
  assert.equal(confirmed.finalMetrics.netRevenue, undefined);
  assert.equal(repository.rows[1].calculated_metrics.liveRevenue.value, 520);
  assert.equal(repository.rows[1].status, "needs_review");
});

test("三主播接播时第三个主播扣减前序 OCR 累计值", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      predecessor_sheet_id: null,
      continuation_mode: "auto",
      normalized_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 900, kind: "currency" },
      },
      manual_overrides: { liveRevenue: 900 },
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "needs_review",
      predecessor_sheet_id: 1,
      continuation_mode: "auto",
      normalized_metrics: {
        liveRevenue: { value: 1300, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 300, kind: "currency" },
      },
      final_metrics: {},
      manual_overrides: {},
    },
    {
      id: 3,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "陈晓",
      account_name: "大号",
      start_minute: 840,
      end_minute: 960,
      status: "waiting_predecessor",
      predecessor_sheet_id: 2,
      continuation_mode: "auto",
      normalized_metrics: {
        liveRevenue: { value: 2200, kind: "currency" },
      },
      calculated_metrics: {},
      final_metrics: {},
      manual_overrides: {},
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  await service.confirm(2, {
    manualOverrides: { liveRevenue: 1400, netRevenue: 380 },
  });

  assert.equal(repository.rows[1].final_metrics.liveRevenue.value, 500);
  assert.equal(repository.rows[2].calculated_metrics.liveRevenue.value, 800);
  assert.equal(repository.rows[2].status, "needs_review");
});

test("人工修正退款金额时按源累计值重算净成交", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "前序",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      predecessor_sheet_id: null,
      normalized_metrics: {
        liveRevenue: { value: 1223, kind: "currency" },
        refundAmount: { value: 1223, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1223, kind: "currency" },
        refundAmount: { value: 1223, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 1223, kind: "currency" },
        refundAmount: { value: 1223, kind: "currency" },
      },
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "当前",
      account_name: "大号",
      start_minute: 720,
      end_minute: 780,
      status: "needs_review",
      predecessor_sheet_id: 1,
      continuation_mode: "auto",
      normalized_metrics: {
        liveRevenue: { value: 1223, kind: "currency" },
        refundAmount: { value: 1289, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 0, kind: "currency" },
        refundAmount: { value: 66, kind: "currency" },
        netRevenue: { value: -66, kind: "currency" },
      },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const confirmed = await service.confirm(2, {
    manualOverrides: { refundAmount: 1223 },
  });

  assert.equal(confirmed.finalMetrics.liveRevenue.value, 0);
  assert.equal(confirmed.finalMetrics.refundAmount.value, 0);
  assert.equal(confirmed.finalMetrics.netRevenue.value, 0);
  assert.equal(repository.rows[1].calculated_metrics.netRevenue.value, 0);
});

test("未开播场次计为已处理，后续场次不再扣减它", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "waiting_predecessor",
      predecessor_sheet_id: 1,
      normalized_metrics: {
        liveRevenue: { value: 1500, kind: "currency" },
      },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const result = await service.markNotStarted(1, {
    reason: "临时停播",
    notes: "设备故障",
  });

  assert.equal(result.status, "not_started");
  assert.equal(repository.rows[1].calculated_metrics.liveRevenue.value, 1500);
  assert.equal(repository.rows[1].status, "needs_review");
});

test("直播数据单重置清零保留截图并刷新后续接播", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      current_snapshot_id: 9,
      product_name: "测试商品",
      normalized_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 980, kind: "currency" },
      },
      manual_overrides: { liveRevenue: 980 },
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "completed",
      predecessor_sheet_id: 1,
      normalized_metrics: {
        liveRevenue: { value: 1500, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 500, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 480, kind: "currency" },
      },
      manual_overrides: {},
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const result = await service.reset(1);

  assert.equal(result.status, "pending");
  assert.equal(result.currentSnapshotId, 9);
  assert.equal(result.productName, "");
  assert.deepEqual(result.rawMetrics, {});
  assert.deepEqual(result.calculatedMetrics, {});
  assert.deepEqual(result.finalMetrics, {});
  assert.deepEqual(result.manualOverrides, {});
  assert.equal(repository.rows[1].status, "waiting_predecessor");
  assert.deepEqual(repository.rows[1].calculated_metrics, {});
  assert.deepEqual(repository.rows[1].final_metrics, {});
});

test("下游已有人工修正时，上游变化仍重算并等待复核", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      status: "needs_review",
      normalized_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
    },
    {
      id: 2,
      business_date: "2026-06-22",
      status: "completed",
      predecessor_sheet_id: 1,
      normalized_metrics: {
        liveRevenue: { value: 1500, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 500, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 480, kind: "currency" },
      },
      manual_overrides: { onlineViewers: 41 },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  await service.confirm(1, {
    manualOverrides: { liveRevenue: 990, netRevenue: 970 },
  });

  assert.equal(repository.rows[1].upstream_changed, true);
  assert.equal(repository.rows[1].status, "needs_review");
  assert.equal(repository.rows[1].calculated_metrics.liveRevenue.value, 510);
  assert.deepEqual(repository.rows[1].final_metrics, {});
  assert.deepEqual(repository.rows[1].manual_overrides, { onlineViewers: 41 });
});

test("直播数据单按直播间账号列出截图，切换已有 OCR 截图时复用缓存", async () => {
  let listInput;
  let rerunCount = 0;
  const repository = createLifecycleRepository([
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
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    snapshotService: {
      async listCandidates(input) {
        listInput = input;
        return [
          {
            id: 10,
            capturedAt: "2026-06-22T12:00:00.000Z",
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "compass_live_dashboard",
            ocrStatus: "recognized",
          },
        ];
      },
      async getSnapshotDetails(snapshotId) {
        return {
          snapshot: {
            id: Number(snapshotId),
            status: "success",
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "compass_live_dashboard",
            metrics: {
              liveRevenue: { value: 1000, kind: "currency" },
            },
            modules: {
              products: {
                card: {
                  title: "测试商品",
                },
              },
            },
          },
        };
      },
      async rerunOcr() {
        rerunCount += 1;
      },
    },
  });

  const candidates = await service.listSnapshots(1, { includeAdjacentDays: true });
  const updated = await service.setCurrentSnapshot(1, { snapshotId: 10 });

  assert.deepEqual(listInput, {
    businessDate: "2026-06-22",
    roomName: "直播间 1",
    accountName: "大号",
    profileType: "compass_live_dashboard",
    includeAdjacentDays: true,
  });
  assert.equal(candidates.snapshots.length, 1);
  assert.equal(repository.rows[0].current_snapshot_id, 10);
  assert.equal(repository.rows[0].product_name, "测试商品");
  assert.equal(updated.calculatedMetrics.liveRevenue.value, 1000);
  assert.equal(rerunCount, 0);
});

test("直播数据单切换未 OCR 截图时只更新当前截图，不沿用旧修正", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      current_snapshot_id: 9,
      raw_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 980, kind: "currency" },
      },
      manual_overrides: {
        liveRevenue: 980,
      },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    snapshotService: {
      async getSnapshotDetails(snapshotId) {
        return {
          snapshot: {
            id: Number(snapshotId),
            status: "pending",
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "compass_live_dashboard",
            metrics: {},
            modules: {},
          },
        };
      },
    },
  });

  const updated = await service.setCurrentSnapshot(1, { snapshotId: 11 });

  assert.equal(updated.currentSnapshotId, 11);
  assert.equal(updated.status, "pending");
  assert.deepEqual(repository.rows[0].raw_metrics, {});
  assert.deepEqual(repository.rows[0].manual_overrides, {});
  assert.deepEqual(repository.rows[0].final_metrics, {});
});

test("直播数据单切回旧截图时恢复该截图对应的人工修正版本", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      current_snapshot_id: 9,
      raw_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      calculated_metrics: {
        liveRevenue: { value: 1000, kind: "currency" },
      },
      final_metrics: {
        liveRevenue: { value: 980, kind: "currency" },
      },
      manual_overrides: {
        liveRevenue: 980,
      },
      snapshot_versions: {},
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    snapshotService: {
      async getSnapshotDetails(snapshotId) {
        if (Number(snapshotId) === 9) {
          return {
            snapshot: {
              id: 9,
              status: "success",
              ocrRequestId: "ocr-old",
              roomName: "直播间 1",
              accountName: "大号",
              profileType: "compass_live_dashboard",
              metrics: {
                liveRevenue: { value: 1000, kind: "currency" },
              },
              modules: {},
            },
          };
        }
        return {
          snapshot: {
            id: 11,
            status: "success",
            ocrRequestId: "ocr-new",
            roomName: "直播间 1",
            accountName: "大号",
            profileType: "compass_live_dashboard",
            metrics: {
              liveRevenue: { value: 1200, kind: "currency" },
            },
            modules: {},
          },
        };
      },
    },
  });

  await service.setCurrentSnapshot(1, { snapshotId: 11 });
  assert.equal(repository.rows[0].current_snapshot_id, 11);
  assert.deepEqual(repository.rows[0].manual_overrides, {});

  const restored = await service.setCurrentSnapshot(1, { snapshotId: 9 });

  assert.equal(restored.currentSnapshotId, 9);
  assert.equal(restored.finalMetrics.liveRevenue.value, 980);
  assert.deepEqual(restored.manualOverrides, { liveRevenue: 980 });
});

test("罗盘结构化导入先校验浏览器容器，人工导入保持兼容", async () => {
  const repository = createLifecycleRepository([
    {
      id: 998,
      business_date: "2026-06-22",
      room_name: "水泵直播间",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      schedule_entry_id: 998,
    },
  ]);
  const checks = [];
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    browserSessionContainerService: {
      async assertCompassSubmission(input) {
        checks.push(input);
        if (input.captureContext?.containerId === "container-wrong") {
          const error = new Error("当前浏览器容器不属于此数据连接");
          error.status = 409;
          error.expose = true;
          throw error;
        }
      },
    },
  });
  const captureContext = {
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };

  await service.importMetrics(998, {
    metrics: { liveRevenue: { value: 100, kind: "currency" } },
    captureContext,
  });
  assert.equal(checks.length, 1);
  assert.equal(checks[0].sheet.id, 998);

  await assert.rejects(
    () =>
      service.importMetrics(998, {
        metrics: { liveRevenue: { value: 101, kind: "currency" } },
        captureContext: { ...captureContext, containerId: "container-wrong" },
      }),
    (error) => error.status === 409
  );

  await service.importMetrics(998, {
    metrics: { liveRevenue: { value: 102, kind: "currency" } },
  });
  assert.equal(checks.length, 2);
});
test("罗盘自动导入按场次键只写一次，并保护已确认的数据单", async () => {
  const repository = createLifecycleRepository([
    {
      id: 31,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      dashboard_import_status: "pending",
    },
    {
      id: 32,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "卢家博",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "completed",
      dashboard_import_status: "pending",
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    browserSessionContainerService: { async assertCompassSubmission() {} },
  });
  const input = {
    submissionKey: "41|room-1|2026-06-22T10:00:00.000Z",
    metrics: { liveRevenue: { value: 100, kind: "currency" } },
    captureContext: { installationId: "install-1", containerId: "container-1", sourceType: "compass", roomName: "直播间 1", accountName: "大号", deviceCredential: "test" },
  };

  const first = await service.importDashboardMetrics(31, input);
  const second = await service.importDashboardMetrics(31, {
    ...input,
    metrics: { liveRevenue: { value: 999, kind: "currency" } },
  });
  const overwritten = await service.importDashboardMetrics(31, {
    ...input,
    submissionKey: "41|room-1|manual",
    forceOverwrite: true,
    metrics: { liveRevenue: { value: 888, kind: "currency" } },
  });
  const protectedResult = await service.importDashboardMetrics(32, {
    ...input,
    forceOverwrite: true,
  });

  assert.equal(first.idempotent, false);
  assert.equal(second.idempotent, true);
  assert.equal(overwritten.overwritten, true);
  assert.equal(repository.rows.find((row) => row.id === 31).raw_metrics.liveRevenue.value, 888);
  assert.equal(protectedResult.protected, true);
  assert.equal(repository.rows.find((row) => row.id === 32).raw_metrics.liveRevenue, undefined);
});
