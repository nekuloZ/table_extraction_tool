const crypto = require("node:crypto");
const { hashBrowserSessionCredential } = require("../domain/browser-session-device");

const EXECUTOR_TYPES = new Set([
  "live_console",
  "qianchuan_detail",
  "qianchuan_material",
]);
const TARGET_TYPES = new Set([
  "live_data_sheet",
  "qianchuan_data_sheet",
  "qianchuan_material_sheet",
]);
const TASK_STATUSES = new Set([
  "pending",
  "assigned",
  "running",
  "succeeded",
  "failed",
  "expired",
  "cancelled",
]);

function captureError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret)).digest("hex");
}

function createSecret() {
  return crypto.randomBytes(32).toString("base64url");
}

function normalizeText(value) {
  return String(value || "").trim();
}

function deviceProof(input) {
  const deviceId = normalizeText(input.deviceId);
  const credential = normalizeText(input.deviceCredential);
  if (!deviceId || !credential) throw captureError("设备凭据不完整，请在已授权电脑重新登记执行器", 401);
  return { deviceId, deviceCredentialHash: hashBrowserSessionCredential(credential) };
}

function normalizeExecutorType(value) {
  const type = normalizeText(value);
  if (!EXECUTOR_TYPES.has(type)) {
    throw captureError("执行器类型不正确");
  }
  return type;
}

function normalizeTargetType(value) {
  const type = normalizeText(value);
  if (!TARGET_TYPES.has(type)) {
    throw captureError("采集目标类型不正确");
  }
  return type;
}

function serializeExecutor(row, secret = null) {
  if (!row) return null;
  return {
    id: Number(row.id),
    secret,
    deviceId: String(row.device_id || ""),
    connectionId: row.connection_id == null ? null : Number(row.connection_id),
    name: String(row.name || ""),
    executorType: String(row.executor_type || ""),
    roomName: String(row.room_name || ""),
    accountName: String(row.account_name || ""),
    pageKind: String(row.page_kind || ""),
    capabilities: row.capabilities || [],
    status: String(row.status || "offline"),
    lastSeenUrl: row.last_seen_url || "",
    lastSeenTitle: row.last_seen_title || "",
    lastErrorCode: row.last_error_code || "",
    heartbeatAt: row.heartbeat_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function serializeTask(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    targetType: String(row.target_type || ""),
    targetId: Number(row.target_id),
    executorId:
      row.executor_id === null || row.executor_id === undefined
        ? null
        : Number(row.executor_id),
    executorName: row.executor_name || "",
    businessDate: dateText(row.business_date),
    roomName: String(row.room_name || ""),
    accountName: String(row.account_name || ""),
    hostName: String(row.host_name || ""),
    captureMethod: String(row.capture_method || ""),
    triggerType: String(row.trigger_type || ""),
    status: String(row.status || "pending"),
    runAfter: row.run_after || null,
    expiresAt: row.expires_at || null,
    attemptCount: Number(row.attempt_count || 0),
    errorCode: row.error_code || "",
    errorMessage: row.error_message || "",
    payload: row.payload || {},
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function materialTaskKey(sheetId, triggerType, now) {
  if (triggerType === "scheduled") return `material:${sheetId}:scheduled`;
  return `material:${sheetId}:manual:${now().toISOString()}`;
}

function taskExpiry(now, hours = 12) {
  return new Date(now().getTime() + hours * 60 * 60 * 1000);
}

function captureTabs(input = {}) {
  if (Array.isArray(input.tabs) && input.tabs.length) return input.tabs;
  return ["live_room", "video", "aigc"];
}

function createCaptureService({
  repository,
  qianchuanMaterialRepository,
  qianchuanMaterialService,
  now = () => new Date(),
}) {
  async function requireExecutor(input) {
    const { executorId, secret } = input;
    const proof = deviceProof(input);
    const id = Number(executorId);
    if (!Number.isInteger(id) || id <= 0 || !secret) {
      throw captureError("执行器凭证不完整", 401);
    }
    const executor = await repository.getExecutorByCredential({
      executorId: id,
      secretHash: hashSecret(secret),
      ...proof,
    });
    if (!executor) throw captureError("执行器凭据、设备授权或连接归属无效；旧执行器需重新登记", 401);
    return executor;
  }

  async function getMaterialContext(qianchuanDataSheetId) {
    const sheetId = Number(qianchuanDataSheetId);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      throw captureError("请选择有效的千川数据单");
    }
    const sheet = await qianchuanMaterialRepository.getQianchuanSheet(sheetId);
    if (!sheet) throw captureError("千川数据单不存在", 404);
    const link = await qianchuanMaterialRepository.getMaterialLink({
      roomName: sheet.room_name,
      accountName: sheet.account_name,
    });
    if (!link?.qianchuan_url) {
      throw captureError("请先配置该直播间和账号对应的千川推广页链接");
    }
    return { sheet, qianchuanUrl: link.qianchuan_url };
  }

  async function createMaterialTask({ qianchuanDataSheetId, triggerType }) {
    const { sheet, qianchuanUrl } = await getMaterialContext(
      qianchuanDataSheetId
    );
    const executor = await repository.findMatchingExecutor({
      executorType: "qianchuan_material",
      roomName: sheet.room_name,
      accountName: sheet.account_name,
      accountId: await repository.getMaterialTargetAccountId(sheet.id),
    });
    const tabs = ["live_room", "video", "aigc"];
    const task = await repository.createTask({
      targetType: "qianchuan_material_sheet",
      targetId: Number(sheet.id),
      executorId: executor?.id || null,
      businessDate: dateText(sheet.business_date),
      roomName: sheet.room_name,
      accountName: sheet.account_name,
      hostName: sheet.host_name,
      captureMethod: "js",
      triggerType,
      status: executor ? "assigned" : "pending",
      expiresAt: taskExpiry(now),
      idempotencyKey: materialTaskKey(sheet.id, triggerType, now),
      payload: {
        qianchuanUrl,
        tabs,
        sheet: {
          id: Number(sheet.id),
          roomName: sheet.room_name,
          accountName: sheet.account_name,
          hostName: sheet.host_name,
          businessDate: dateText(sheet.business_date),
          startMinute: Number(sheet.start_minute || 0),
          endMinute: Number(sheet.end_minute || 0),
        },
      },
    });
    return serializeTask({
      ...task,
      executor_name: executor?.name || "",
    });
  }

  function taskForExecutor(row) {
    const task = serializeTask(row);
    if (!task) return null;
    return {
      ...task,
      qianchuanUrl: task.payload?.qianchuanUrl || "",
      tabs: captureTabs(task.payload),
      sheet: task.payload?.sheet || {},
    };
  }

  return {
    async listExecutors() {
      return (await repository.listExecutors()).map((row) =>
        serializeExecutor(row)
      );
    },

    async registerExecutor(input = {}) {
      const proof = deviceProof(input);
      const connectionId = Number(input.connectionId);
      if (!Number.isSafeInteger(connectionId) || connectionId <= 0) {
        throw captureError("请选择明确的数据连接 ID");
      }
      const executorType = normalizeExecutorType(input.executorType);
      const roomName = normalizeText(input.roomName);
      const accountName = normalizeText(input.accountName);
      const pageKind = normalizeText(input.pageKind || executorType);
      if (!roomName || !accountName) {
        throw captureError("执行器必须绑定直播间和账号");
      }
      const secret = createSecret();
      const row = await repository.createExecutor({
        name:
          normalizeText(input.name) ||
          `${roomName} · ${accountName} · ${executorType}`,
        executorType,
        roomName,
        accountName,
        pageKind,
        capabilities: Array.isArray(input.capabilities)
          ? input.capabilities
          : ["js_capture"],
        secretHash: hashSecret(secret),
        ...proof,
        connectionId,
        lastSeenUrl: input.pageUrl,
        lastSeenTitle: input.pageTitle,
      });
      if (!row) throw captureError("设备未授权或数据连接不属于当前电脑", 403);
      return serializeExecutor(row, secret);
    },

    async heartbeat(input = {}) {
      const executor = await requireExecutor(input);
      const status = normalizeText(input.status || "idle");
      const row = await repository.updateExecutorHeartbeat({
        executorId: executor.id,
        status: ["online", "idle", "running", "blocked", "error"].includes(status)
          ? status
          : "idle",
        lastSeenUrl: input.pageUrl,
        lastSeenTitle: input.pageTitle,
        lastErrorCode: input.errorCode,
      });
      return serializeExecutor(row);
    },

    async claimTask(input = {}) {
      const executor = await requireExecutor(input);
      await repository.updateExecutorHeartbeat({
        executorId: executor.id,
        status: "online",
        lastSeenUrl: input.pageUrl,
        lastSeenTitle: input.pageTitle,
        lastErrorCode: null,
      });
      const task = await repository.claimNextTask(executor.id);
      return taskForExecutor(task);
    },

    async listTasks(filters = {}) {
      const targetType = filters.targetType
        ? normalizeTargetType(filters.targetType)
        : "";
      const rows = await repository.listTasks({
        businessDate: filters.businessDate ? dateText(filters.businessDate) : "",
        targetType,
      });
      return rows.map(serializeTask);
    },

    async ensureMaterialTasksForDate(value) {
      const businessDate = dateText(value || now());
      const rows =
        await qianchuanMaterialRepository.listCaptureTasksByBusinessDate(
          businessDate
        );
      const tasks = [];
      for (const row of rows) {
        if (!row.qianchuan_url || row.latest_batch_id) continue;
        tasks.push(
          await createMaterialTask({
            qianchuanDataSheetId: row.id,
            triggerType: "scheduled",
          })
        );
      }
      return tasks;
    },

    async requestMaterialCapture(input = {}) {
      return createMaterialTask({
        qianchuanDataSheetId: input.qianchuanDataSheetId,
        triggerType: "manual",
      });
    },

    async uploadTask(input = {}) {
      const executor = await requireExecutor(input);
      const task = await repository.getTask(input.taskId);
      if (!task) throw captureError("采集任务不存在", 404);
      if (Number(task.executor_id) !== Number(executor.id)) {
        throw captureError("该任务不属于当前执行器", 403);
      }
      if (!task.target_account_id || Number(task.target_account_id) !== Number(executor.authorized_account_id)) {
        throw captureError("采集目标不属于执行器的已绑定账号", 403);
      }
      if (task.status !== "running") {
        throw captureError("采集任务状态不允许上传", 409);
      }

      try {
        await repository.createArtifact({
          captureTaskId: Number(task.id),
          executorId: Number(executor.id),
          artifactType: "json",
          rawPayload: input.payload || {},
        });

        if (task.target_type === "qianchuan_material_sheet") {
          if (!Array.isArray(input.payload?.tabs) || !input.payload.tabs.length) {
            throw captureError("素材采集结果为空", 422);
          }
          const batches = [];
          for (const tab of input.payload?.tabs || []) {
            const saved = await qianchuanMaterialService.importMaterials({
              ...tab,
              // Scope is server-owned; a tab cannot override it or borrow another protocol's task.
              materialContext: null,
              captureTaskId: null,
              qianchuanDataSheetId: Number(task.target_id),
              executorCaptureTaskId: Number(task.id),
              source: "extension",
              rawPayload: tab.rawPayload || tab,
            });
            batches.push(saved.batch);
          }
          const updated = await repository.markTaskCompleted(task.id);
          await repository.updateExecutorHeartbeat({
            executorId: executor.id,
            status: "idle",
            lastSeenUrl: input.pageUrl,
            lastSeenTitle: input.pageTitle,
            lastErrorCode: null,
          });
          return {
            task: serializeTask(updated),
            batches,
          };
        }

        throw captureError("暂不支持该采集目标上传", 422);
      } catch (error) {
        await repository.markTaskFailed({
          id: task.id,
          errorCode: error.code || "upload_failed",
          errorMessage: error.message || "上传失败",
        });
        await repository.updateExecutorHeartbeat({
          executorId: executor.id,
          status: "error",
          lastSeenUrl: input.pageUrl,
          lastSeenTitle: input.pageTitle,
          lastErrorCode: error.code || "upload_failed",
        });
        throw error;
      }
    },

    async failTask(input = {}) {
      const executor = await requireExecutor(input);
      const task = await repository.getTask(input.taskId);
      if (!task) throw captureError("采集任务不存在", 404);
      if (Number(task.executor_id) !== Number(executor.id)) {
        throw captureError("该任务不属于当前执行器", 403);
      }
      if (!task.target_account_id || Number(task.target_account_id) !== Number(executor.authorized_account_id)) {
        throw captureError("采集目标不属于执行器的已绑定账号", 403);
      }
      const updated = await repository.markTaskFailed({
        id: task.id,
        errorCode: normalizeText(input.errorCode || "capture_failed"),
        errorMessage: normalizeText(input.errorMessage || "采集失败"),
      });
      await repository.updateExecutorHeartbeat({
        executorId: executor.id,
        status: "error",
        lastSeenUrl: input.pageUrl,
        lastSeenTitle: input.pageTitle,
        lastErrorCode: input.errorCode || "capture_failed",
      });
      return serializeTask(updated);
    },
  };
}

module.exports = {
  captureError,
  createCaptureService,
};
