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
    async getByScheduleEntryIdForUpdate(id) {
      return this.getByScheduleEntryId(id);
    },
    async getByLiveDataSheetId(liveDataSheetId) {
      return rows.find(
        (row) => Number(row.live_data_sheet_id) === Number(liveDataSheetId)
      ) || null;
    },
    async getByLiveDataSheetIdForUpdate(liveDataSheetId) {
      return this.getByLiveDataSheetId(liveDataSheetId);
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
    async bindLiveDataSheet({
      qianchuanDataSheetId,
      liveDataSheetId,
      expectedRevision = null,
      reason,
      actorId = null,
      actorName = null,
    }) {
      const row = rows.find((item) => Number(item.id) === Number(qianchuanDataSheetId));
      if (!row) return { status: "not_found", sheet: null };
      if (
        expectedRevision !== null &&
        expectedRevision !== undefined &&
        Number(row.revision || 1) !== Number(expectedRevision)
      ) {
        return { status: "revision_conflict", actualRevision: Number(row.revision || 1) };
      }
      const existing = rows.find(
        (item) => Number(item.live_data_sheet_id) === Number(liveDataSheetId) && item !== row
      );
      if (existing) return { status: "live_sheet_already_bound", sheet: row };
      row.live_data_sheet_id = Number(liveDataSheetId);
      row.revision = Number(row.revision || 1) + 1;
      row.linkAudit = { reason, actorId, actorName };
      return { status: "bound", sheet: row };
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
    async syncLiveDataSheetContext(id, context) {
      const row = rows.find((item) => Number(item.id) === Number(id));
      Object.assign(row, {
        business_date: context.business_date,
        room_id: context.room_id,
        room_name: context.room_name,
        host_name: context.host_name,
        account_name: context.account_name,
        operator_name: context.operator_name,
        start_minute: context.start_minute,
        end_minute: context.end_minute,
        actual_context: context.actual_context,
        context_overridden: true,
      });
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

test("千川插件目标的 inputSchemaVersion 直接来自 metric registry", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 7,
      business_date: "2026-08-21",
      live_data_sheet_id: 11,
      room_name: "直播间 1",
      status: "pending",
    },
  ]);
  const issued = [];
  const service = createQianchuanDataSheetService({
    pool: { connect() { throw new Error("此路径不应开启事务"); } },
    repository,
    scheduleRepository: {},
    liveDataSheetRepository: {
      async listByIds(ids) {
        return ids.map((id) => ({
          id,
          schedule_entry_id: 1,
          has_actual_input: true,
          occurrence_state: "recorded",
        }));
      },
    },
    inputVersionRepository: {},
    inputVersioningService: {
      async issuePluginToken(input) {
        issued.push(input);
        return "signed-token";
      },
    },
    versionRepository: {},
  });

  const result = await service.listPluginInputTargets("2026-08-21");
  assert.equal(result.targets.length, 1);
  assert.equal(result.targets[0].inputSchemaVersion, "qianchuan-v1");
  assert.equal(issued[0].inputSchemaVersion, "qianchuan-v1");
});

test("千川服务不再提供手工场次编辑入口", () => {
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

  assert.equal(typeof service.updateContext, "undefined");
});

test("新增直播续播会创建独立千川数据单并只绑定新直播段", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
  });
  const liveSheet = {
    id: 11,
    schedule_entry_id: 1,
    room_id: 2,
    room_name_snapshot: "原直播间",
    business_date: "2026-06-22",
    room_name: "实际直播间",
    host_name: "实际主播",
    account_name: "实际账号",
    operator_name: "实际运营",
    start_minute: 720,
    end_minute: 840,
    schedule_context: { scheduleEntryId: 1 },
    source_schedule_revision: 7,
    source_schedule_fingerprint: "schedule:1:7",
  };

  const created = await service.createForLiveActualSegment({ liveSheet });
  const repeated = await service.createForLiveActualSegment({ liveSheet });

  assert.equal(created.id, 1);
  assert.equal(repeated.id, created.id);
  assert.equal(repository.rows.length, 1);
  assert.equal(created.schedule_entry_id, null);
  assert.equal(created.live_data_sheet_id, 11);
  assert.equal(created.room_name_snapshot, "原直播间");
  assert.equal(created.business_date, "2026-06-22");
  assert.equal(created.start_minute, 720);
  assert.equal(created.end_minute, 840);
  assert.deepEqual(created.actual_context, {
    room_id: 2,
    room_name: "实际直播间",
    host_name: "实际主播",
    account_name: "实际账号",
    operator_name: "实际运营",
    start_minute: 720,
    end_minute: 840,
  });
  assert.deepEqual(created.raw_metrics, {});
  assert.equal(created.current_snapshot_id, null);
});

test("主场实际信息只创建新的父子千川单，不会重新绑定遗留排班千川单", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 4,
      schedule_entry_id: 1,
      live_data_sheet_id: null,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "原直播间",
      host_name: "原主播",
      account_name: "原账号",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      raw_metrics: { qianchuanGmv: { value: 10000, kind: "currency" } },
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
  });

  const synchronized = await service.syncFromLiveDataSheet({
    liveSheet: {
      id: 11,
      schedule_entry_id: 1,
      segment_no: 1,
      has_actual_input: true,
      business_date: "2026-06-22",
      room_id: 2,
      room_name: "实际直播间",
      host_name: "实际主播",
      account_name: "实际账号",
      operator_name: "实际运营",
      start_minute: 600,
      end_minute: 660,
    },
  });

  assert.equal(synchronized.live_data_sheet_id, 11);
  assert.equal(synchronized.id, 2);
  assert.equal(repository.rows[0].live_data_sheet_id, null);
  assert.equal(repository.rows[0].end_minute, 720);
  assert.deepEqual(repository.rows[0].raw_metrics, {
    qianchuanGmv: { value: 10000, kind: "currency" },
  });
});

test("续播创建自己的千川子单，不会占用遗留排班千川单", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      schedule_entry_id: 1,
      live_data_sheet_id: null,
      business_date: "2026-06-22",
      room_name: "直播间 1",
      host_name: "主播",
      account_name: "账号",
      start_minute: 600,
      end_minute: 720,
    },
  ]);
  const service = createQianchuanDataSheetService({ repository, scheduleRepository: {} });

  const synchronized = await service.syncFromLiveDataSheet({
    liveSheet: {
      id: 11,
      schedule_entry_id: 1,
      segment_no: 2,
      has_actual_input: true,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "主播",
      account_name: "账号",
      operator_name: "运营",
      start_minute: 720,
      end_minute: 840,
    },
  });

  assert.equal(synchronized.live_data_sheet_id, 11);
  assert.equal(synchronized.schedule_entry_id, null);
  assert.equal(repository.rows[0].live_data_sheet_id, null);
});

test("直播实际信息同步已关联千川上下文，只重算派生指标并追加版本", async () => {
  const rawMetrics = {
    qianchuanGmv: { value: 10000, kind: "currency" },
    qianchuanSpend: { value: 2000, kind: "currency" },
  };
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 4,
      live_data_sheet_id: 11,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "原直播间",
      host_name: "原主播",
      account_name: "原账号",
      operator_name: "原运营",
      start_minute: 600,
      end_minute: 720,
      status: "needs_review",
      raw_metrics: rawMetrics,
      normalized_metrics: {
        qianchuanHourlyGmv: { value: 5000, kind: "currency" },
      },
      final_metrics: {},
    },
  ]);
  const appended = [];
  const currentVersion = {
    id: 71,
    input_version_id: 33,
    calculation_version: "qianchuan-input-v1",
    version_data: {
      baseMetrics: rawMetrics,
      calculatedMetrics: {
        qianchuanHourlyGmv: { value: 5000, kind: "currency" },
      },
      sourceInputVersionId: 33,
      sourceType: "plugin_auto",
    },
  };
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion() { return currentVersion; },
      async appendCurrentVersion(input) {
        appended.push(input);
        return { sheet: repository.rows[0] };
      },
    },
  });

  await service.syncFromLiveDataSheet({
    liveSheet: {
      id: 11,
      business_date: "2026-06-22",
      room_id: 2,
      room_name: "实际直播间",
      host_name: "实际主播",
      account_name: "实际账号",
      operator_name: "实际运营",
      start_minute: 660,
      end_minute: 720,
    },
  });

  assert.deepEqual(repository.rows[0].raw_metrics, rawMetrics);
  assert.equal(repository.rows[0].room_name, "实际直播间");
  assert.equal(repository.rows[0].host_name, "实际主播");
  assert.equal(repository.rows[0].start_minute, 660);
  assert.equal(repository.rows[0].end_minute, 720);
  assert.equal(repository.rows[0].normalized_metrics.qianchuanHourlyGmv.value, 10000);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].origin, "system_recalculation");
  assert.equal(appended[0].versionData.recalculationReason, "sync_live_actual_context");
  assert.equal(appended[0].versionData.sourceType, "plugin_auto");
  assert.deepEqual(appended[0].versionData.baseMetrics, rawMetrics);
});

test("千川服务不提供人工关联直播数据单能力，避免删除后的数据被重新激活", () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 4,
      schedule_entry_id: 1,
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

  assert.equal(typeof service.bindLiveDataSheet, "undefined");
});

test("千川服务不提供人工关联候选", () => {
  const repository = createMemoryRepository([{ id: 1, revision: 1, schedule_entry_id: 1 }]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
  });

  assert.equal(typeof service.listLiveDataSheetLinkCandidates, "undefined");
});

test("千川业务列表隐藏未开播和无父直播单的历史记录", async () => {
  const repository = createMemoryRepository([
    {
      id: 1,
      revision: 1,
      business_date: "2026-06-22",
      live_data_sheet_id: 11,
      room_id: 1,
      room_name: "直播间 1",
      host_name: "主播 A",
      account_name: "小号",
      start_minute: 600,
      end_minute: 720,
      status: "pending",
    },
    {
      id: 2,
      revision: 1,
      business_date: "2026-06-22",
      live_data_sheet_id: 12,
      room_id: 1,
      room_name: "直播间 1",
      host_name: "主播 B",
      account_name: "小号",
      start_minute: 720,
      end_minute: 840,
      status: "not_started",
    },
    {
      id: 3,
      revision: 1,
      business_date: "2026-06-22",
      live_data_sheet_id: null,
      room_id: 1,
      room_name: "直播间 1",
      host_name: "历史主播",
      account_name: "小号",
      start_minute: 840,
      end_minute: 960,
      status: "pending",
    },
  ]);
  const service = createQianchuanDataSheetService({
    repository,
    scheduleRepository: {},
    liveDataSheetRepository: {
      async listByIds(ids) {
        return ids.map((id) => ({
          id,
          schedule_entry_id: 1,
          has_actual_input: true,
          occurrence_state: "recorded",
        }));
      },
    },
  });

  const day = await service.listDay("2026-06-22");

  assert.deepEqual(day.sheets.map((sheet) => sheet.id), [1]);
  assert.equal(day.sheets[0].isScheduleOrphaned, false);
  assert.equal(day.historyCount, 0);
});

test("已绑定直播场次但尚未输入的千川子单可以接收指标", async () => {
  const repository = createMemoryRepository([
    {
      id: 4,
      revision: 1,
      schedule_entry_id: null,
      live_data_sheet_id: 11,
      business_date: "2026-06-22",
      room_id: 1,
      room_name: "直播间 1",
      host_name: "主播 A",
      account_name: "小号",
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

  const result = await service.importMetrics(4, {
    metrics: {
      qianchuanGmv: { value: 10000, kind: "currency" },
      qianchuanSpend: { value: 2000, kind: "currency" },
    },
  });

  assert.equal(result.isScheduleOrphaned, false);
  assert.equal(result.status, "needs_review");
  assert.equal(result.normalizedMetrics.qianchuanGmv.value, 10000);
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

test("千川接播只扣减已确认千川前序的自身累计值", async () => {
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

test("千川接播在前序千川未确认时等待前序", async () => {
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
  assert.deepEqual(sheet.normalized_metrics, {});
});

test("确认千川前序会重算同一实际链的后续千川单", async () => {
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

test("千川第三场按最近已确认千川前序扣减累计值", async () => {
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

test("千川接播的 ROI 与转化率基于扣减后的本场累计值计算", async () => {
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
  assert.equal(sheet.normalized_metrics.qianchuanHourlyGmv.value, 3000);
  assert.equal(sheet.normalized_metrics.qianchuanHourlySpend.value, 100);
  assert.equal(sheet.normalized_metrics.qianchuanHourlyViewers.value, 250);
});

test("遗留 waiting_predecessor 状态不再阻止千川确认", async () => {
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

  const confirmed = await service.confirm(2);
  assert.equal(confirmed.status, "completed");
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

test("千川人工修正保留本场原值并重新计算派生指标", async () => {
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
  assert.deepEqual(row.manual_overrides, {});
  assert.equal(updated.finalMetrics.qianchuanNetRevenue.value, 4615);
});

test("千川人工修正会重算同一实际链的后续场次", async () => {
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
  assert.deepEqual(dependent.final_metrics, {});
});

test("千川服务不再提供手工接播设置入口", async () => {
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

  assert.equal(typeof service.setContinuation, "undefined");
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

test("千川历史截图重跑后必须进入候选输入流程", async () => {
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
  await assert.rejects(
    () => service.rerunSnapshotOcr(1, 21),
    (error) => error.code === "SHEET_INPUT_VERSIONING_UNAVAILABLE"
  );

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
  assert.equal(repository.rows[0].current_snapshot_id, null);
});
