const assert = require("node:assert/strict");
const test = require("node:test");

const { createCaptureService } = require("../src/services/capture-service");
const {
  createQianchuanMaterialService,
} = require("../src/services/qianchuan-material-service");

function createMemoryMaterialRepository() {
  const sheet = {
    id: 7,
    live_data_sheet_id: 17,
    business_date: "2026-06-29",
    room_name: "水泵直播间",
    host_name: "龚健浩",
    account_name: "小号",
    operator_name: "陈豪",
    start_minute: 360,
    end_minute: 600,
  };
  const link = {
    qianchuan_url:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
  };
  const batches = [];
  const items = [];
  const tabSnapshots = [];
  let nextBatchId = 1;
  let nextItemId = 1;
  let nextTabSnapshotId = 1;

  return {
    batches,
    items,
    tabSnapshots,

    async getQianchuanSheet(id) {
      return Number(id) === sheet.id ? sheet : null;
    },

    async getMaterialLink({ roomName, accountName }) {
      return roomName === sheet.room_name && accountName === sheet.account_name
        ? link
        : null;
    },

    async listCaptureTasksByBusinessDate(businessDate) {
      if (businessDate !== sheet.business_date) return [];
      return [
        {
          ...sheet,
          qianchuan_url: link.qianchuan_url,
          latest_batch_id: batches[0]?.id || null,
          latest_summary: batches[0]?.summary || {},
          latest_total_items: batches[0]?.total_items || 0,
        },
      ];
    },

    async listBySheetId() {
      return { batches, tabSnapshots, assetSnapshots: items, items };
    },

    async createBatchWithSnapshots(input) {
      const batch = {
        id: nextBatchId,
        qianchuan_data_sheet_id: input.qianchuanDataSheetId,
        live_data_sheet_id: input.liveDataSheetId,
        capture_task_id: input.captureTaskId,
        executor_capture_task_id: input.executorCaptureTaskId,
        business_date: input.businessDate,
        room_name: input.roomName,
        host_name: input.hostName,
        account_name: input.accountName,
        operator_name: input.operatorName,
        tab_type: input.tabType,
        source: input.source,
        status: "completed",
        total_items: input.totalItems || input.assetSnapshots?.length || 0,
        summary: input.summary,
        raw_payload: input.rawPayload,
        captured_at: input.capturedAt,
        created_at: new Date("2026-06-29T09:00:00.000Z"),
      };
      nextBatchId += 1;
      batches.push(batch);

      const savedTabSnapshots = (input.tabSnapshots || []).map((snapshot) => {
        const row = {
          id: nextTabSnapshotId,
          batch_id: batch.id,
          tab_type: snapshot.tabType,
          title: snapshot.title,
          total_items: snapshot.totalItems,
          impressions: snapshot.impressions,
          clicks: snapshot.clicks,
          revenue: snapshot.revenue,
          spend: snapshot.spend,
          pay_roi: snapshot.payRoi,
          raw_summary: snapshot.rawSummary,
          raw_row: snapshot.rawRow,
          business_date: batch.business_date,
          room_name: batch.room_name,
          host_name: batch.host_name,
          account_name: batch.account_name,
          operator_name: batch.operator_name,
          captured_at: batch.captured_at || batch.created_at,
          batch_summary: batch.summary,
        };
        nextTabSnapshotId += 1;
        tabSnapshots.push(row);
        return row;
      });

      const savedItems = (input.assetSnapshots || []).map((item) => {
        const row = {
          id: nextItemId,
          batch_id: batch.id,
          tab_type: item.tabType,
          asset_type: item.assetType,
          material_id: item.materialId,
          title: item.title,
          impressions: item.impressions,
          clicks: item.clicks,
          revenue: item.revenue,
          spend: item.spend,
          pay_roi: item.payRoi,
          raw_row: item.rawRow,
          business_date: batch.business_date,
          room_name: batch.room_name,
          host_name: batch.host_name,
          account_name: batch.account_name,
          operator_name: batch.operator_name,
          captured_at: batch.captured_at || batch.created_at,
          batch_summary: batch.summary,
        };
        nextItemId += 1;
        items.push(row);
        return row;
      });

      return {
        batch,
        tabSnapshots: savedTabSnapshots,
        assetSnapshots: savedItems,
        items: savedItems,
      };
    },

    async createBatchWithItems(input) {
      const batch = {
        id: nextBatchId,
        qianchuan_data_sheet_id: input.qianchuanDataSheetId,
        live_data_sheet_id: input.liveDataSheetId,
        capture_task_id: input.captureTaskId,
        executor_capture_task_id: input.executorCaptureTaskId,
        business_date: input.businessDate,
        room_name: input.roomName,
        host_name: input.hostName,
        account_name: input.accountName,
        operator_name: input.operatorName,
        tab_type: input.tabType,
        source: input.source,
        status: "completed",
        total_items: input.items.length,
        summary: input.summary,
        raw_payload: input.rawPayload,
        created_at: new Date("2026-06-29T09:00:00.000Z"),
      };
      nextBatchId += 1;
      batches.push(batch);

      const savedItems = input.items.map((item) => {
        const row = {
          id: nextItemId,
          batch_id: batch.id,
          tab_type: item.tabType,
          material_id: item.materialId,
          title: item.title,
          impressions: item.impressions,
          clicks: item.clicks,
          revenue: item.revenue,
          spend: item.spend,
          pay_roi: item.payRoi,
          raw_row: item.rawRow,
        };
        nextItemId += 1;
        items.push(row);
        return row;
      });
      return { batch, items: savedItems };
    },
  };
}

function createMemoryCaptureRepository() {
  const executors = [];
  const tasks = [];
  const artifacts = [];
  let nextExecutorId = 1;
  let nextTaskId = 1;
  let nextArtifactId = 1;

  return {
    async getMaterialTargetAccountId() { return 41; },
    executors,
    tasks,
    artifacts,

    async listExecutors() {
      return executors;
    },

    async createExecutor(input) {
      const row = {
        id: nextExecutorId,
        name: input.name,
        executor_type: input.executorType,
        room_name: input.roomName,
        account_name: input.accountName,
        page_kind: input.pageKind,
        capabilities: input.capabilities,
        secret_hash: input.secretHash,
        device_id: input.deviceId,
        connection_id: input.connectionId,
        authorized_account_id: 41,
        status: "idle",
        last_seen_url: input.lastSeenUrl,
        last_seen_title: input.lastSeenTitle,
        heartbeat_at: new Date("2026-06-29T08:00:00.000Z"),
        updated_at: new Date("2026-06-29T08:00:00.000Z"),
      };
      nextExecutorId += 1;
      executors.push(row);
      return row;
    },

    async getExecutorByCredential({ executorId, secretHash }) {
      return (
        executors.find(
          (executor) =>
            Number(executor.id) === Number(executorId) &&
            executor.secret_hash === secretHash
        ) || null
      );
    },

    async updateExecutorHeartbeat(input) {
      const executor = executors.find(
        (item) => Number(item.id) === Number(input.executorId)
      );
      Object.assign(executor, {
        status: input.status,
        last_seen_url: input.lastSeenUrl,
        last_seen_title: input.lastSeenTitle,
        last_error_code: input.lastErrorCode,
        heartbeat_at: new Date("2026-06-29T08:01:00.000Z"),
        updated_at: new Date("2026-06-29T08:01:00.000Z"),
      });
      return executor;
    },

    async findMatchingExecutor({ executorType, roomName, accountName }) {
      return (
        executors.find(
          (executor) =>
            executor.executor_type === executorType &&
            executor.room_name === roomName &&
            executor.account_name === accountName
        ) || null
      );
    },

    async createTask(input) {
      const existing = tasks.find(
        (task) => task.idempotency_key === input.idempotencyKey
      );
      if (existing) return existing;
      const row = {
        id: nextTaskId,
        target_type: input.targetType,
        target_id: input.targetId,
        target_account_id: 41,
        executor_id: input.executorId,
        business_date: input.businessDate,
        room_name: input.roomName,
        account_name: input.accountName,
        host_name: input.hostName,
        capture_method: input.captureMethod,
        trigger_type: input.triggerType,
        status: input.status,
        run_after: new Date("2026-06-29T08:00:00.000Z"),
        expires_at: input.expiresAt,
        idempotency_key: input.idempotencyKey,
        attempt_count: 0,
        payload: input.payload,
        updated_at: new Date("2026-06-29T08:00:00.000Z"),
      };
      nextTaskId += 1;
      tasks.push(row);
      return row;
    },

    async listTasks() {
      return tasks;
    },

    async getTask(id) {
      return tasks.find((task) => Number(task.id) === Number(id)) || null;
    },

    async claimNextTask(executorId) {
      const task = tasks.find(
        (item) =>
          Number(item.executor_id) === Number(executorId) &&
          ["pending", "assigned"].includes(item.status)
      );
      if (!task) return null;
      task.status = "running";
      task.attempt_count += 1;
      return task;
    },

    async markTaskCompleted(id) {
      const task = await this.getTask(id);
      task.status = "succeeded";
      return task;
    },

    async markTaskFailed({ id, errorCode, errorMessage }) {
      const task = await this.getTask(id);
      task.status = "failed";
      task.error_code = errorCode;
      task.error_message = errorMessage;
      return task;
    },

    async createArtifact(input) {
      const row = {
        id: nextArtifactId,
        capture_task_id: input.captureTaskId,
        executor_id: input.executorId,
        artifact_type: input.artifactType,
        raw_payload: input.rawPayload,
      };
      nextArtifactId += 1;
      artifacts.push(row);
      return row;
    },
  };
}

test("执行器可以领取素材任务并上传到对应素材数据单", async () => {
  const materialRepository = createMemoryMaterialRepository();
  const captureRepository = createMemoryCaptureRepository();
  const qianchuanMaterialService = createQianchuanMaterialService({
    repository: materialRepository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });
  const captureService = createCaptureService({
    repository: captureRepository,
    qianchuanMaterialRepository: materialRepository,
    qianchuanMaterialService,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  const executor = await captureService.registerExecutor({
    deviceId: "fixture-device", deviceCredential: "fixture-device-proof", connectionId: 1,
    name: "水泵小号素材执行器",
    executorType: "qianchuan_material",
    roomName: "水泵直播间",
    accountName: "小号",
    pageKind: "qianchuan_material",
  });
  assert.ok(executor.secret);

  const task = await captureService.requestMaterialCapture({
    qianchuanDataSheetId: 7,
  });
  assert.equal(task.status, "assigned");
  assert.equal(task.executorId, executor.id);

  const claimed = await captureService.claimTask({
    deviceId: "fixture-device", deviceCredential: "fixture-device-proof",
    executorId: executor.id,
    secret: executor.secret,
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    pageTitle: "巨量千川",
  });
  assert.equal(claimed.id, task.id);
  assert.equal(claimed.qianchuanUrl.includes("adId=1862258135453860"), true);

  const result = await captureService.uploadTask({
    deviceId: "fixture-device", deviceCredential: "fixture-device-proof",
    taskId: task.id,
    executorId: executor.id,
    secret: executor.secret,
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    pageTitle: "巨量千川",
    payload: {
      tabs: [
        {
          tabType: "video",
          materialContext: { roomName: "foreign-room", accountName: "foreign-account" },
          captureTaskId: 999,
          records: [
            {
              title: "水泵素材",
              materialId: "7644889236895678498",
              impressions: "1,000",
              clicks: "20",
              revenue: "500",
              spend: "100",
            },
          ],
        },
      ],
    },
  });

  assert.equal(result.task.status, "succeeded");
  assert.equal(materialRepository.batches.length, 1);
  assert.equal(materialRepository.batches[0].executor_capture_task_id, task.id);
  assert.equal(materialRepository.batches[0].account_name, "小号");
  assert.equal(materialRepository.batches[0].capture_task_id, null);
  assert.equal(materialRepository.items[0].material_id, "7644889236895678498");
  assert.equal(captureRepository.artifacts.length, 1);
});
