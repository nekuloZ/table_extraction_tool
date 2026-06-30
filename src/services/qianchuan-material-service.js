const crypto = require("node:crypto");
const {
  buildMaterialSummary,
  normalizeMaterialRecords,
  parseMaterialCsv,
} = require("../domain/qianchuan-materials");

function materialError(message, status = 400) {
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

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function serializeTask(row, token = null) {
  return {
    id: Number(row.id),
    qianchuanDataSheetId: Number(row.qianchuan_data_sheet_id),
    token,
    status: String(row.status || "pending"),
    requestedTabs: row.requested_tabs || row.requestedTabs || [],
    expiresAt: row.expires_at || row.expiresAt,
    completedAt: row.completed_at || row.completedAt || null,
    errorMessage: row.error_message || row.errorMessage || null,
  };
}

function serializeMaterialTask(row) {
  const hasLink = Boolean(row.qianchuan_url);
  const hasBatch =
    row.latest_batch_id !== null && row.latest_batch_id !== undefined;
  const hasCaptureTask =
    row.latest_capture_task_id !== null &&
    row.latest_capture_task_id !== undefined;
  return {
    id: Number(row.id),
    qianchuanDataSheetId: Number(row.id),
    scheduleEntryId:
      row.schedule_entry_id === null || row.schedule_entry_id === undefined
        ? null
        : Number(row.schedule_entry_id),
    liveDataSheetId:
      row.live_data_sheet_id === null || row.live_data_sheet_id === undefined
        ? null
        : Number(row.live_data_sheet_id),
    businessDate: dateText(row.business_date),
    roomName: String(row.room_name || ""),
    hostName: String(row.host_name || ""),
    accountName: String(row.account_name || ""),
    operatorName: String(row.operator_name || ""),
    startMinute: Number(row.start_minute || 0),
    endMinute: Number(row.end_minute || 0),
    qianchuanUrl: row.qianchuan_url || "",
    captureStatus: hasLink
      ? hasBatch
        ? "completed"
        : row.latest_capture_task_status || "pending"
      : "missing_url",
    latestCaptureTaskId: hasCaptureTask
      ? Number(row.latest_capture_task_id)
      : null,
    latestCaptureTaskStatus: row.latest_capture_task_status || "",
    latestCaptureErrorCode: row.latest_capture_error_code || "",
    latestCaptureErrorMessage: row.latest_capture_error_message || "",
    latestCaptureExecutorId:
      row.latest_capture_executor_id === null ||
      row.latest_capture_executor_id === undefined
        ? null
        : Number(row.latest_capture_executor_id),
    latestBatchId: hasBatch ? Number(row.latest_batch_id) : null,
    latestCapturedAt: row.latest_captured_at || null,
    latestSummary: row.latest_summary || {},
    latestTotalItems: Number(row.latest_total_items || 0),
  };
}

function serializeBatch(row) {
  return {
    id: Number(row.id),
    qianchuanDataSheetId: Number(row.qianchuan_data_sheet_id),
    liveDataSheetId:
      row.live_data_sheet_id === null || row.live_data_sheet_id === undefined
        ? null
        : Number(row.live_data_sheet_id),
    captureTaskId:
      row.capture_task_id === null || row.capture_task_id === undefined
        ? null
        : Number(row.capture_task_id),
    executorCaptureTaskId:
      row.executor_capture_task_id === null ||
      row.executor_capture_task_id === undefined
        ? null
        : Number(row.executor_capture_task_id),
    businessDate: dateText(row.business_date),
    roomName: String(row.room_name || ""),
    hostName: String(row.host_name || ""),
    accountName: String(row.account_name || ""),
    operatorName: String(row.operator_name || ""),
    tabType: String(row.tab_type || "video"),
    source: String(row.source || "manual_json"),
    status: String(row.status || "completed"),
    totalItems: Number(row.total_items || 0),
    summary: row.summary || {},
    errorMessage: row.error_message || null,
    createdAt: row.created_at || null,
  };
}

function serializeItem(row) {
  return {
    id: Number(row.id),
    batchId: Number(row.batch_id),
    tabType: String(row.tab_type || "video"),
    materialId: row.material_id || null,
    title: String(row.title || ""),
    impressions: numberOrNull(row.impressions),
    clicks: numberOrNull(row.clicks),
    clickRate: numberOrNull(row.click_rate),
    conversionRate: numberOrNull(row.conversion_rate),
    orders: numberOrNull(row.orders),
    revenue: numberOrNull(row.revenue),
    revenueShare: numberOrNull(row.revenue_share),
    spend: numberOrNull(row.spend),
    spendShare: numberOrNull(row.spend_share),
    payRoi: numberOrNull(row.pay_roi),
    averageOrderValue: numberOrNull(row.average_order_value),
    costPerOrder: numberOrNull(row.cost_per_order),
    thousandImpressionRevenue: numberOrNull(row.thousand_impression_revenue),
    thousandImpressionOrders: numberOrNull(row.thousand_impression_orders),
    netRoi: numberOrNull(row.net_roi),
    oneHourRefundRate: numberOrNull(row.one_hour_refund_rate),
    rawRow: row.raw_row || {},
  };
}

function normalizeTabType(value) {
  const text = String(value || "video").toLowerCase();
  if (["live_room", "live-room", "live", "room", "直播间画面"].includes(text)) {
    return "live_room";
  }
  if (["video", "视频"].includes(text)) return "video";
  return "unknown";
}

function normalizeSource(value, fallback = "manual_json") {
  const source = String(value || fallback);
  if (["manual_json", "manual_csv", "extension"].includes(source)) {
    return source;
  }
  return fallback;
}

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function createToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function normalizeBusinessDate(value, now) {
  if (value) return dateText(value);
  return dateText(now());
}

function normalizeQianchuanUrl(value) {
  const text = String(value || "").trim();
  if (!text) throw materialError("请填写千川推广页链接");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw materialError("千川推广页链接格式不正确");
  }
  if (url.protocol !== "https:") {
    throw materialError("千川推广页链接必须是 https");
  }
  if (
    url.hostname !== "qianchuan.jinritemai.com" ||
    !url.pathname.startsWith("/uni-prom/detail")
  ) {
    throw materialError(
      "千川推广页链接必须来自 qianchuan.jinritemai.com/uni-prom/detail"
    );
  }
  if (!url.searchParams.get("adId")) {
    throw materialError("千川推广页链接必须包含 adId");
  }
  return url.toString();
}

function extractRecords(input = {}) {
  if (Array.isArray(input.records)) return input.records;
  if (Array.isArray(input.rows)) return input.rows;
  if (Array.isArray(input.data)) return input.data;
  if (input.csvText) return parseMaterialCsv(input.csvText);
  return [];
}

function payloadTabs(input = {}) {
  if (Array.isArray(input.tabs)) return input.tabs;
  return [
    {
      tabType: input.tabType,
      records: input.records,
      rows: input.rows,
      data: input.data,
      csvText: input.csvText,
      rawPayload: input,
    },
  ];
}

function createQianchuanMaterialService({
  repository,
  ensureDataSheets = async () => {},
  now = () => new Date(),
}) {
  async function getRequiredSheet(id) {
    const sheetId = Number(id);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      throw materialError("请选择有效的千川数据单");
    }
    const sheet = await repository.getQianchuanSheet(sheetId);
    if (!sheet) throw materialError("千川数据单不存在", 404);
    return sheet;
  }

  async function saveImportedMaterials(input = {}) {
    const sheet = await getRequiredSheet(input.qianchuanDataSheetId);
    const tabType = normalizeTabType(input.tabType);
    const rawRecords = extractRecords(input);
    const items = normalizeMaterialRecords(rawRecords, { tabType });

    if (!items.length) {
      throw materialError("没有可保存的素材数据");
    }

    const source = normalizeSource(
      input.source,
      input.csvText ? "manual_csv" : "manual_json"
    );
    const summary = buildMaterialSummary(items);
    const result = await repository.createBatchWithItems({
      qianchuanDataSheetId: Number(sheet.id),
      liveDataSheetId: sheet.live_data_sheet_id,
      captureTaskId: input.captureTaskId || null,
      executorCaptureTaskId: input.executorCaptureTaskId || null,
      businessDate: dateText(sheet.business_date),
      roomName: sheet.room_name,
      hostName: sheet.host_name,
      accountName: sheet.account_name,
      operatorName: sheet.operator_name,
      tabType,
      source,
      summary,
      items,
      rawPayload: input.rawPayload || {
        importedAt: now().toISOString(),
        rawRecordCount: rawRecords.length,
      },
    });

    return {
      batch: serializeBatch(result.batch),
      items: result.items.map(serializeItem),
    };
  }

  return {
    async listCaptureTasks(value) {
      const businessDate = normalizeBusinessDate(value, now);
      await ensureDataSheets(businessDate);
      const rows = await repository.listCaptureTasksByBusinessDate(businessDate);
      return {
        businessDate,
        tasks: rows.map(serializeMaterialTask),
      };
    },

    async listBySheetId(qianchuanDataSheetId) {
      await getRequiredSheet(qianchuanDataSheetId);
      const result = await repository.listBySheetId(qianchuanDataSheetId);
      return {
        batches: result.batches.map(serializeBatch),
        items: result.items.map(serializeItem),
      };
    },

    async saveMaterialLink(input = {}) {
      const roomName = String(input.roomName || "").trim();
      const accountName = String(input.accountName || "").trim();
      const qianchuanUrl = normalizeQianchuanUrl(input.qianchuanUrl);
      if (!roomName || !accountName) {
        throw materialError("直播间和账号不能为空");
      }
      const row = await repository.upsertMaterialLink({
        roomName,
        accountName,
        qianchuanUrl,
      });
      return {
        id: Number(row.id),
        roomName: row.room_name,
        accountName: row.account_name,
        qianchuanUrl: row.qianchuan_url,
        updatedAt: row.updated_at,
      };
    },

    async createCaptureTask(input = {}) {
      const sheet = await getRequiredSheet(input.qianchuanDataSheetId);
      const link = await repository.getMaterialLink({
        roomName: sheet.room_name,
        accountName: sheet.account_name,
      });
      if (!link?.qianchuan_url) {
        throw materialError("请先配置该直播间和账号对应的千川推广页链接");
      }
      const token = createToken();
      const requestedTabs = Array.isArray(input.tabs)
        ? input.tabs.map(normalizeTabType)
        : ["live_room", "video"];
      const ttlMinutes = Number(input.ttlMinutes || 120);
      const expiresAt = new Date(
        now().getTime() + Math.max(10, ttlMinutes) * 60 * 1000
      );
      const row = await repository.createCaptureTask({
        qianchuanDataSheetId: Number(sheet.id),
        tokenHash: hashToken(token),
        requestedTabs,
        expiresAt,
      });
      return {
        ...serializeTask(row, token),
        qianchuanUrl: link.qianchuan_url,
        sheet: serializeMaterialTask({
          ...sheet,
          qianchuan_url: link.qianchuan_url,
        }),
        uploadPath: `/api/qianchuan-materials/tasks/${token}/upload`,
      };
    },

    async importMaterials(input = {}) {
      return saveImportedMaterials(input);
    },

    async uploadByToken(token, input = {}) {
      if (!token) throw materialError("缺少抓取任务 token", 401);
      const task = await repository.getCaptureTaskByTokenHash(hashToken(token));
      if (!task) throw materialError("抓取任务不存在或 token 无效", 404);
      if (new Date(task.expires_at).getTime() < now().getTime()) {
        throw materialError("抓取任务已过期，请重新生成", 410);
      }
      if (!["pending", "completed"].includes(task.status)) {
        throw materialError("抓取任务不可继续上传，请重新生成", 409);
      }

      try {
        const batches = [];
        for (const tab of payloadTabs(input)) {
          const saved = await saveImportedMaterials({
            ...tab,
            qianchuanDataSheetId: Number(task.qianchuan_data_sheet_id),
            captureTaskId: Number(task.id),
            source: "extension",
            rawPayload: tab.rawPayload || tab,
          });
          batches.push(saved.batch);
        }
        const updatedTask = await repository.markCaptureTaskCompleted(task.id);
        return {
          task: serializeTask(updatedTask),
          batches,
        };
      } catch (error) {
        await repository.markCaptureTaskFailed(task.id, error.message);
        throw error;
      }
    },
  };
}

module.exports = {
  createQianchuanMaterialService,
  materialError,
};
