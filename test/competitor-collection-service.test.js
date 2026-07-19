const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createCompetitorCollectionService,
} = require("../src/services/competitor-collection-service");

function createMemoryRepository() {
  let nextAccountId = 1;
  let nextTargetId = 1;
  let nextRunId = 1;
  const accounts = new Map();
  const targets = new Map();
  const runs = new Map();
  let sourceReady = true;
  let realtimeConnectionExists = false;

  return {
    accounts,
    targets,
    runs,
    setSourceReady(value) {
      sourceReady = value;
    },
    setRealtimeConnectionExists(value) {
      realtimeConnectionExists = value;
    },
    async listCollectionAccessAccounts() {
      return Array.from(accounts.values());
    },
    async getCollectionAccessAccount(id) {
      return accounts.get(Number(id)) || null;
    },
    async createCollectionAccessAccount(input) {
      const row = {
        id: nextAccountId,
        name: input.name,
        status: input.status,
        categories: input.categories,
      };
      nextAccountId += 1;
      accounts.set(row.id, row);
      return row;
    },
    async updateCollectionAccessAccount(id, input) {
      const existing = accounts.get(Number(id));
      if (!existing) return null;
      const row = { ...existing, ...input };
      accounts.set(row.id, row);
      return row;
    },
    async getCollectionBrowserConnection(input) {
      return {
        source_type: input.sourceType,
        room_name: input.roomName,
        account_name: input.accountName,
        container_id: "competitor-container",
        owner_device_id: "device-1",
        device_status: "authorized",
        realtime_connection_exists: realtimeConnectionExists,
      };
    },
    async listCollectionWatchTargets({ includeDeleted = false } = {}) {
      return Array.from(targets.values()).filter((target) => includeDeleted || !target.deleted_at);
    },
    async getCollectionWatchTarget(id, { includeDeleted = false } = {}) {
      const row = targets.get(Number(id)) || null;
      return row && (includeDeleted || !row.deleted_at) ? row : null;
    },
    async createCollectionWatchTarget(input) {
      const row = {
        id: nextTargetId,
        douyin_account_id: input.douyinAccountId,
        target_kind: input.targetKind,
        primary_category: input.primaryCategory,
        access_account_id: input.accessAccountId,
        access_account_name: accounts.get(input.accessAccountId)?.name || "",
        source_type: input.sourceType,
        device_id: input.deviceId,
        container_id: input.containerId,
        connection_source_type: input.browserConnection.sourceType,
        connection_room_name: input.browserConnection.roomName,
        connection_account_name: input.browserConnection.accountName,
      };
      nextTargetId += 1;
      targets.set(row.id, row);
      return row;
    },
    async updateCollectionWatchTarget(id, input) {
      const existing = targets.get(Number(id));
      if (!existing || existing.deleted_at) return null;
      const row = {
        ...existing,
        douyin_account_id: input.douyinAccountId,
        target_kind: input.targetKind,
        primary_category: input.primaryCategory,
        access_account_id: input.accessAccountId,
        access_account_name: accounts.get(input.accessAccountId)?.name || "",
        source_type: input.sourceType,
        device_id: input.deviceId,
        container_id: input.containerId,
        connection_source_type: input.browserConnection.sourceType,
        connection_room_name: input.browserConnection.roomName,
        connection_account_name: input.browserConnection.accountName,
      };
      targets.set(row.id, row);
      return row;
    },
    async softDeleteCollectionWatchTarget(id) {
      const target = targets.get(Number(id));
      if (!target || target.deleted_at) return false;
      target.deleted_at = new Date("2026-07-19T00:00:00.000Z");
      for (const run of runs.values()) {
        if (run.watch_target_id === target.id && run.status === "queued") {
          run.status = "cancelled";
        }
      }
      return true;
    },
    async listCollectionRuns() {
      return Array.from(runs.values());
    },
    async getCollectionTargetAvailability() {
      return { ready: sourceReady };
    },
    async createScheduledCollectionRuns({ scheduledFor, businessDate }) {
      const created = [];
      for (const target of targets.values()) {
        if (target.deleted_at) continue;
        const run = {
          id: nextRunId,
          watch_target_id: target.id,
          trigger_type: "scheduled",
          scheduled_for: scheduledFor,
          business_date: businessDate,
          status: "queued",
        };
        nextRunId += 1;
        runs.set(run.id, run);
        created.push(run);
      }
      return created;
    },
    async createManualCollectionRun({ watchTargetId, scheduledFor, businessDate }) {
      const run = {
        id: nextRunId,
        watch_target_id: watchTargetId,
        trigger_type: "manual",
        scheduled_for: scheduledFor,
        business_date: businessDate,
        status: "queued",
      };
      nextRunId += 1;
      runs.set(run.id, run);
      return run;
    },
    async claimNextCollectionRun({ deviceId, sourceType, roomName, accountName }) {
      const target = Array.from(targets.values()).find(
        (item) =>
          !item.deleted_at &&
          item.device_id === deviceId &&
          item.connection_source_type === sourceType &&
          item.connection_room_name === roomName &&
          item.connection_account_name === accountName
      );
      const run = Array.from(runs.values()).find(
        (item) => item.status === "queued" && item.watch_target_id === target?.id
      );
      if (!run) return null;
      run.status = "claimed";
      run.executor_device_id = deviceId;
      return run;
    },
    async completeCollectionRun({ runId, deviceId, resultSnapshot }) {
      const run = runs.get(runId);
      if (!run || run.executor_device_id !== deviceId) return null;
      run.status = "succeeded";
      run.result_snapshot = resultSnapshot;
      return run;
    },
    async failCollectionRun({ runId, deviceId, status, errorCode, errorMessage }) {
      const run = runs.get(runId);
      if (!run || run.executor_device_id !== deviceId) return null;
      run.status = status;
      run.error_code = errorCode;
      run.error_message = errorMessage;
      const target = targets.get(run.watch_target_id);
      return { ...run, ...target };
    },
    async pauseCollectionSourceQueue({ accessAccountId, deviceId, containerId }) {
      for (const run of runs.values()) {
        const target = targets.get(run.watch_target_id);
        if (
          run.status === "queued" &&
          target?.access_account_id === accessAccountId &&
          target.device_id === deviceId &&
          target.container_id === containerId
        ) {
          run.status = "login_required";
        }
      }
    },
  };
}

function createBrowserSessionService() {
  const calls = [];
  return {
    calls,
    async acquireConnectionLease(input) {
      calls.push(input);
      return { deviceId: "device-1" };
    },
  };
}

function targetInput(accountId, overrides = {}) {
  return {
    douyinAccountId: "douyin-competitor-1",
    targetKind: "enterprise",
    primaryCategory: "智能家居",
    accessAccountId: accountId,
    deviceId: "device-1",
    containerId: "competitor-container",
    browserConnection: {
      sourceType: "compass",
      roomName: "competitor-source:1:device-1:competitor-container",
      accountName: "access-account:1",
    },
    ...overrides,
  };
}

test("同行采集目标要求企业主品类匹配访问账号，达人固定走 Buyin", async () => {
  const repository = createMemoryRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: createBrowserSessionService(),
  });
  const account = await service.createAccessAccount({
    name: "抖店账号 A",
    categories: ["智能家居", "3C数码家电"],
  });

  const enterprise = await service.createWatchTarget(targetInput(account.id));
  assert.equal(enterprise.sourceType, "compass");
  assert.equal(enterprise.primaryCategory, "智能家居");

  const creator = await service.createWatchTarget(
    targetInput(account.id, {
      douyinAccountId: "douyin-creator-1",
      targetKind: "creator",
      primaryCategory: "",
      browserConnection: {
        sourceType: "buyin",
        roomName: "competitor-source:1:device-1:competitor-container",
        accountName: "access-account:1",
      },
    })
  );
  assert.equal(creator.sourceType, "buyin");
  assert.equal(creator.primaryCategory, "");

  await assert.rejects(
    service.createWatchTarget(targetInput(account.id, { primaryCategory: "汽车用品" })),
    /未配置同行目标的主品类/
  );
});

test("实时直播数据容器不能绑定同行目标", async () => {
  const repository = createMemoryRepository();
  repository.setRealtimeConnectionExists(true);
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: createBrowserSessionService(),
  });
  const account = await service.createAccessAccount({
    name: "抖店账号 A",
    categories: ["智能家居"],
  });

  await assert.rejects(
    service.createWatchTarget(targetInput(account.id)),
    (error) => error.code === "realtime_container_reserved"
  );
});

test("手动补抓只在固定来源在线且租约有效时创建独立任务", async () => {
  const repository = createMemoryRepository();
  const browserSessionContainerService = createBrowserSessionService();
  const now = () => new Date("2026-07-19T00:10:00.000Z");
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService, now });
  const account = await service.createAccessAccount({
    name: "抖店账号 A",
    categories: ["智能家居"],
  });
  const target = await service.createWatchTarget(targetInput(account.id));

  repository.setSourceReady(false);
  await assert.rejects(service.createManualRun(target.id), /未在线或没有有效采集租约/);

  repository.setSourceReady(true);
  const run = await service.createManualRun(target.id);
  assert.equal(run.triggerType, "manual");
  assert.equal(run.status, "queued");
  assert.equal(run.businessDate, "2026-07-19");
});

test("采集终端领取、完成与登录失效仅影响自身固定来源", async () => {
  const repository = createMemoryRepository();
  const browserSessionContainerService = createBrowserSessionService();
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService });
  const account = await service.createAccessAccount({
    name: "抖店账号 A",
    categories: ["智能家居"],
  });
  const first = await service.createWatchTarget(targetInput(account.id));
  const second = await service.createWatchTarget(
    targetInput(account.id, { douyinAccountId: "douyin-competitor-2" })
  );
  await service.createManualRun(first.id);
  await service.createManualRun(second.id);

  const context = {
    installationId: "install-1",
    deviceCredential: "credential-1",
    connection: {
      sourceType: "compass",
      roomName: "competitor-source:1:device-1:competitor-container",
      accountName: "access-account:1",
      containerId: "competitor-container",
    },
  };
  const claimed = await service.claimNextRun(context);
  assert.equal(claimed.status, "claimed");
  assert.equal(browserSessionContainerService.calls.length, 1);

  const failed = await service.failRun(claimed.id, {
    ...context,
    status: "login_required",
    errorCode: "login_expired",
  });
  assert.equal(failed.status, "login_required");
  assert.equal(repository.runs.get(2).status, "login_required");
});
