const assert = require("node:assert/strict");
const test = require("node:test");
const ExcelJS = require("exceljs");

const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");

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
    async createFromSchedule(snapshot) {
      const row = {
        id: nextId,
        status: "pending",
        occurrence_state: "waiting",
        has_actual_input: false,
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
  const rows = initial.map((row) => {
    const normalized = row.normalized_metrics || {};
    const raw = row.raw_metrics || {};
    const hasMetrics = Object.keys(normalized).length > 0 || Object.keys(raw).length > 0;
    const status = String(row.status || "pending");
    return {
      raw_metrics: {},
      normalized_metrics: {},
      calculated_metrics: {},
      final_metrics: {},
      manual_overrides: {},
      calculation_warnings: [],
      upstream_changed: false,
      occurrence_state:
        row.occurrence_state ||
        (status === "not_started" ? "not_started" : status === "completed" ? "recorded" : "waiting"),
      has_actual_input:
        row.has_actual_input === undefined
          ? status === "completed" || hasMetrics
          : row.has_actual_input,
      ...row,
    };
  });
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
      Object.assign(get(id), input, {
        occurrence_state: "waiting",
        has_actual_input: true,
      });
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
        occurrence_state: "waiting",
        has_actual_input: false,
        error_message: null,
        not_started_reason: null,
        confirmed_at: null,
        locked_at: null,
      });
      return get(id);
    },
    async confirmSheet(id, input) {
      const row = get(id);
      if (
        !["waiting", "recorded"].includes(row.occurrence_state) ||
        row.status !== "needs_review"
      ) {
        return null;
      }
      Object.assign(row, {
        ...input,
        status: "completed",
        occurrence_state: "recorded",
        has_actual_input: true,
        confirmed_at: new Date(),
        locked_at: new Date(),
      });
      return get(id);
    },
    async markNotStarted(id, input) {
      Object.assign(get(id), {
        ...input,
        status: "not_started",
        occurrence_state: "not_started",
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
    async listActualTopologyCandidates() {
      return rows.filter(
        (row) =>
          row.occurrence_state === "recorded" ||
          (row.occurrence_state === "waiting" && row.has_actual_input)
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

test("实际主播由服务端档案事务校验并写入名称快照", async () => {
  const sheet = {
    id: 88,
    revision: 3,
    business_date: "2026-08-20",
    room_id: 1,
    room_name: "水泵直播间",
    host_name: "排班主播",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    occurrence_state: "waiting",
    has_actual_input: false,
    actual_context: {},
  };
  const queries = [];
  const client = {
    async query(text, params = []) {
      queries.push({ text, params });
      if (/FROM schedule_streamers/.test(text)) {
        return { rows: [{ id: 42, name: "实际主播" }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const repository = {
    withClient() { return this; },
    async getSheet(id) { return Number(id) === 88 ? sheet : null; },
    async getSheetForUpdate(id) { return Number(id) === 88 ? sheet : null; },
    async listActualTopologyCandidates() { return [sheet]; },
  };
  let savedContext;
  const stop = new Error("stop after identity capture");
  const service = createLiveDataSheetService({
    pool: { async connect() { return client; } },
    repository,
    scheduleRepository: {},
    actualSegmentRepository: {
      async resolveActualContext() { return { room_id: 1 }; },
      async updateLiveContext({ context }) {
        savedContext = context;
        throw stop;
      },
    },
  });

  await assert.rejects(
    () => service.updateContext(88, {
      expectedRevision: 3,
      actualStreamerId: 42,
      actualStreamerName: "客户端伪造名称",
    }),
    (error) => error === stop
  );
  assert.equal(savedContext.actual_streamer_id, 42);
  assert.equal(savedContext.actual_streamer_name_snapshot, "实际主播");
  assert.equal(queries.some(({ text }) => /FROM schedule_streamers/.test(text)), true);
});

test("实际主播档案不存在时不写实际上下文", async () => {
  const sheet = {
    id: 89,
    revision: 1,
    business_date: "2026-08-20",
    room_id: 1,
    room_name: "水泵直播间",
    host_name: "排班主播",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    occurrence_state: "waiting",
    has_actual_input: false,
    actual_context: {},
  };
  const client = {
    async query(text) {
      if (/FROM schedule_streamers/.test(text)) return { rows: [] };
      return { rows: [] };
    },
    release() {},
  };
  const repository = {
    withClient() { return this; },
    async getSheet(id) { return Number(id) === 89 ? sheet : null; },
    async getSheetForUpdate(id) { return Number(id) === 89 ? sheet : null; },
    async listActualTopologyCandidates() { return [sheet]; },
  };
  let updateCalled = false;
  const service = createLiveDataSheetService({
    pool: { async connect() { return client; } },
    repository,
    scheduleRepository: {},
    actualSegmentRepository: {
      async resolveActualContext() { return { room_id: 1 }; },
      async updateLiveContext() { updateCalled = true; },
    },
  });

  await assert.rejects(
    () => service.updateContext(89, { expectedRevision: 1, actualStreamerId: 404 }),
    (error) => error.code === "ACTUAL_STREAMER_NOT_FOUND"
  );
  assert.equal(updateCalled, false);
});

test("编辑实际信息后将已采用输入同步为新的可确认指标版本", async () => {
  const repository = createLifecycleRepository([
    {
      id: 8,
      revision: 4,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 515,
      end_minute: 600,
      status: "waiting_predecessor",
      continuation_mode: "auto",
      predecessor_sheet_id: 1,
      normalized_metrics: {
        liveRevenue: { value: 913, kind: "currency" },
      },
    },
  ]);
  const versionCalls = [];
  const qianchuanSyncCalls = [];
  let currentVersion = {
    id: 1840,
    input_version_id: 23,
    calculation_version: "live-input-v1",
    version_data: {
      status: "waiting_predecessor",
      sourceType: "ocr_manual",
      sourceInputVersionId: 23,
      baseMetrics: {
        liveRevenue: { value: 913, kind: "currency" },
      },
      calculatedMetrics: {},
    },
  };
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion() {
        return currentVersion;
      },
      async appendCurrentVersion(input) {
        versionCalls.push(input);
        currentVersion = {
          id: 1841,
          input_version_id: null,
          version_data: input.versionData,
        };
        const row = repository.rows[0];
        Object.assign(row, {
          current_version_id: 1841,
          status: input.sheetStatus,
        });
        return { version: currentVersion, sheet: row };
      },
    },
    actualSegmentRepository: {
      async updateLiveContext(input) {
        const row = repository.rows[0];
        Object.assign(row, input.context, {
          context_overridden: true,
        });
        return { liveSheet: row, qianchuanSheet: { id: 18 } };
      },
    },
    qianchuanDataSheetService: {
      async syncFromLiveDataSheet(input) {
        qianchuanSyncCalls.push(input);
      },
    },
  });

  const result = await service.saveActualInfo(8, {
    context: { startMinute: 515, endMinute: 600 },
  });

  assert.equal(result.status, "needs_review");
  assert.equal(repository.rows[0].predecessor_sheet_id, 1);
  assert.equal(versionCalls.length, 1);
  assert.equal(versionCalls[0].origin, "system_recalculation");
  assert.equal(versionCalls[0].inputVersionId, null);
  assert.equal(versionCalls[0].causedByMetricVersionId, 1840);
  assert.equal(versionCalls[0].versionData.sourceInputVersionId, 23);
  assert.equal(versionCalls[0].versionData.sourceType, "ocr_manual");
  assert.deepEqual(versionCalls[0].versionData.baseMetrics, {
    liveRevenue: { value: 913, kind: "currency" },
  });
  assert.equal(versionCalls[0].versionData.calculatedMetrics.liveRevenue.value, 913);
  assert.equal(qianchuanSyncCalls.length, 1);
  assert.equal(qianchuanSyncCalls[0].liveSheet.id, 8);
  assert.equal(qianchuanSyncCalls[0].liveSheet.start_minute, 515);
  assert.equal(qianchuanSyncCalls[0].liveSheet.end_minute, 600);
});

test("编辑无指标数据单的实际时间不会误判为指标来源缺失", async () => {
  const repository = createLifecycleRepository([
    {
      id: 8,
      revision: 4,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      occurrence_state: "waiting",
      has_actual_input: false,
    },
  ]);
  const versionCalls = [];
  const qianchuanSyncCalls = [];
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion() {
        return {
          id: 1840,
          version_data: {
            calculationVersion: "historical-sheet-retirement-v1",
          },
        };
      },
      async appendCurrentVersion(input) {
        versionCalls.push(input);
      },
    },
    actualSegmentRepository: {
      async resolveActualContext() {
        return { room_id: 1 };
      },
      async updateLiveContext({ context }) {
        const row = repository.rows[0];
        Object.assign(row, context, {
          context_overridden: true,
          has_actual_input: true,
        });
        return { liveSheet: row };
      },
    },
    qianchuanDataSheetService: {
      async syncFromLiveDataSheet(input) {
        qianchuanSyncCalls.push(input);
      },
    },
  });

  const result = await service.saveActualInfo(8, {
    context: { startMinute: 615, endMinute: 735 },
  });

  assert.equal(result.startMinute, 615);
  assert.equal(result.endMinute, 735);
  assert.equal(versionCalls.length, 0);
  assert.equal(qianchuanSyncCalls.length, 1);
  assert.equal(qianchuanSyncCalls[0].liveSheet.id, 8);
});

test("已有指标输入证据但缺少不可变来源值时仍拒绝实际时间重算", async () => {
  const repository = createLifecycleRepository([
    {
      id: 8,
      revision: 4,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
      occurrence_state: "waiting",
      has_actual_input: false,
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion() {
        return {
          id: 1840,
          input_version_id: 23,
          version_data: {},
        };
      },
    },
    actualSegmentRepository: {
      async resolveActualContext() {
        return { room_id: 1 };
      },
      async updateLiveContext({ context }) {
        const row = repository.rows[0];
        Object.assign(row, context, {
          context_overridden: true,
          has_actual_input: true,
        });
        return { liveSheet: row };
      },
    },
  });

  await assert.rejects(
    () => service.saveActualInfo(8, {
      context: { startMinute: 615, endMinute: 735 },
    }),
    (error) => error?.code === "SHEET_RECALCULATION_VERSION_MISSING"
  );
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
  let qianchuanCreateInput;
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
        return { liveSheet };
      },
    },
    qianchuanDataSheetService: {
      async createForLiveActualSegment(input) {
        qianchuanCreateInput = input;
        return { id: 19 };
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
  assert.equal(result.qianchuanDataSheetId, 19);
  assert.deepEqual(actualSegmentInput, {
    sourceSheetId: 8,
    range: { start_minute: 760, end_minute: 900 },
  });
  assert.equal(qianchuanCreateInput.client, null);
  assert.equal(qianchuanCreateInput.liveSheet.id, 9);
  assert.equal(qianchuanCreateInput.liveSheet.segment_no, 2);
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
        throw new Error("实际直播时段重叠，不能新增场次");
      },
    },
  });

  await assert.rejects(
    () => service.createActualSegment(8, { startMinute: 700, endMinute: 780 }),
    /实际直播时段重叠/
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

test("修改直播数据单实际时间会同步已映射的千川数据单", async () => {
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
  let qianchuanSyncInput;
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    actualSegmentRepository: {
      async updateLiveContext(input) {
        synchronizedContext = input.context;
        Object.assign(rows[0], input.context, { context_overridden: true });
        return { liveSheet: rows[0] };
      },
    },
    qianchuanDataSheetService: {
      async syncFromLiveDataSheet(input) {
        qianchuanSyncInput = input;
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
  assert.equal(qianchuanSyncInput.client, null);
  assert.equal(qianchuanSyncInput.liveSheet.id, 8);
  assert.equal(qianchuanSyncInput.liveSheet.start_minute, 620);
  assert.equal(qianchuanSyncInput.liveSheet.end_minute, 700);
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

test("新截图先以本次来源计算并固化版本，不回退读取旧版本来源", async () => {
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
  ]);
  let currentVersion = {
    id: 7,
    version_data: {
      baseMetrics: { liveRevenue: { value: 1, kind: "currency" } },
    },
  };
  let appended;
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
              dealPeople: { value: 10, kind: "counter" },
            },
          },
        };
      },
    },
    versionRepository: {
      async findCurrentVersion() {
        return currentVersion;
      },
      async appendCurrentVersion(input) {
        appended = input;
        currentVersion = { id: 8, version_data: input.versionData };
        return { version: currentVersion, sheet: repository.rows[0] };
      },
    },
  });

  const imported = await service.upload(1, {
    file: { buffer: Buffer.from("image") },
    sourceIp: "127.0.0.1",
  });

  assert.equal(imported.calculatedMetrics.liveRevenue.value, 1000);
  assert.equal(imported.calculatedMetrics.gmvAverageOrderValue.value, 100);
  assert.equal(appended.versionData.baseMetrics.liveRevenue.value, 1000);
  assert.equal(
    appended.versionData.calculationStates.gmvAverageOrderValue.status,
    "computed"
  );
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

test("已确认场次补录后回到待确认时可再次确认", async () => {
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      occurrence_state: "recorded",
      has_actual_input: true,
      raw_metrics: {
        liveRevenue: { value: 876, kind: "currency" },
        dealItems: { value: 2, kind: "number" },
        dealPeople: { value: 2, kind: "number" },
        refundAmount: { value: 0, kind: "currency" },
        qianchuanSpend: { value: 110.64, kind: "currency" },
        cumulativeViewers: { value: 434, kind: "number" },
        exposureCount: { value: 4131, kind: "number" },
      },
    },
  ]);
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const confirmed = await service.confirm(1);

  assert.equal(confirmed.status, "completed");
  assert.equal(confirmed.occurrenceState, "recorded");
  assert.equal(repository.rows[0].final_metrics.liveRevenue.value, 876);
});

test("确认插件数据时从前序不可变基础指标扣减累计值", async () => {
  const predecessorMetrics = {
    liveRevenue: { value: 5553, kind: "currency" },
    dealItems: { value: 69, kind: "number" },
    dealPeople: { value: 69, kind: "number" },
    refundAmount: { value: 456.07, kind: "currency" },
    qianchuanSpend: { value: 1693.77, kind: "currency" },
    cumulativeViewers: { value: 2054, kind: "number" },
    exposureCount: { value: 37100, kind: "number" },
    onlineViewers: { value: 9, kind: "number" },
  };
  const currentMetrics = {
    liveRevenue: { value: 11112, kind: "currency" },
    dealItems: { value: 139, kind: "number" },
    dealPeople: { value: 136, kind: "number" },
    refundAmount: { value: 832.57, kind: "currency" },
    qianchuanSpend: { value: 2933.64, kind: "currency" },
    cumulativeViewers: { value: 3276, kind: "number" },
    exposureCount: { value: 64300, kind: "number" },
    onlineViewers: { value: 7, kind: "number" },
  };
  const repository = createLifecycleRepository([
    {
      id: 1,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "前序主播",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      status: "completed",
      raw_metrics: { liveRevenue: { value: 1 } },
    },
    {
      id: 2,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "当前主播",
      account_name: "大号",
      start_minute: 720,
      end_minute: 840,
      status: "needs_review",
      continuation_mode: "manual_yes",
      predecessor_sheet_id: 1,
      raw_metrics: currentMetrics,
    },
  ]);
  let persistedVersion;
  const service = createLiveDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion({ sheetId }) {
        return Number(sheetId) === 1
          ? { id: 71, version_data: { baseMetrics: predecessorMetrics } }
          : { id: 72, version_data: { baseMetrics: currentMetrics } };
      },
      async appendCurrentVersion(input) {
        persistedVersion = input;
        return {
          version: { id: 73, version_data: input.versionData },
          sheet: repository.rows[1],
        };
      },
    },
  });

  const confirmed = await service.confirm(2);

  assert.equal(confirmed.finalMetrics.liveRevenue.value, 5559);
  assert.equal(confirmed.finalMetrics.qianchuanSpend.value, 1239.87);
  assert.equal(repository.rows[1].calculated_metrics.liveRevenue.value, 5559);
  assert.equal(repository.rows[1].calculated_metrics.qianchuanSpend.value, 1239.87);
  assert.equal(persistedVersion.versionData.calculatedMetrics.liveRevenue.value, 5559);
  assert.equal(persistedVersion.versionData.calculatedMetrics.qianchuanSpend.value, 1239.87);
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
      room_name: "直播间 1",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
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
      room_name: "直播间 1",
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
  await assert.rejects(
    () => service.setCurrentSnapshot(1, { snapshotId: 10 }),
    /输入版本服务未启用/
  );

  assert.deepEqual(listInput, {
    businessDate: "2026-06-22",
    roomName: "直播间 1",
    accountName: "大号",
    profileType: "compass_live_dashboard",
    includeAdjacentDays: true,
  });
  assert.equal(candidates.snapshots.length, 1);
  assert.equal(repository.rows[0].current_snapshot_id, null);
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

  await assert.rejects(
    () => service.setCurrentSnapshot(1, { snapshotId: 11 }),
    /输入版本服务未启用/
  );
  assert.equal(repository.rows[0].current_snapshot_id, 9);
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

  await assert.rejects(
    () => service.setCurrentSnapshot(1, { snapshotId: 11 }),
    /输入版本服务未启用/
  );
  assert.equal(repository.rows[0].current_snapshot_id, 9);
  assert.deepEqual(repository.rows[0].manual_overrides, { liveRevenue: 980 });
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
