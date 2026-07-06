const crypto = require("node:crypto");
const { normalizeTabType } = require("./qianchuan-material-import");

function materialTaskError(message, status = 400) {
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

function serializeCaptureTask(row, token = null) {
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

function serializeMaterialLink(row) {
  return {
    id: Number(row.id),
    roomName: row.room_name,
    accountName: row.account_name,
    qianchuanUrl: row.qianchuan_url,
    updatedAt: row.updated_at,
  };
}

function hashCaptureToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function createCaptureToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function normalizeBusinessDate(value, now) {
  if (value) return dateText(value);
  return dateText(now());
}

function normalizeQianchuanUrl(value) {
  const text = String(value || "").trim();
  if (!text) throw materialTaskError("请填写千川推广页链接");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw materialTaskError("千川推广页链接格式不正确");
  }
  if (url.protocol !== "https:") {
    throw materialTaskError("千川推广页链接必须是 https");
  }
  if (
    url.hostname !== "qianchuan.jinritemai.com" ||
    !url.pathname.startsWith("/uni-prom/detail")
  ) {
    throw materialTaskError(
      "千川推广页链接必须来自 qianchuan.jinritemai.com/uni-prom/detail"
    );
  }
  if (!url.searchParams.get("adId")) {
    throw materialTaskError("千川推广页链接必须包含 adId");
  }
  return url.toString();
}

function normalizeMaterialLinkInput(input = {}) {
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  const qianchuanUrl = normalizeQianchuanUrl(input.qianchuanUrl);
  if (!roomName || !accountName) {
    throw materialTaskError("直播间和账号不能为空");
  }
  return {
    roomName,
    accountName,
    qianchuanUrl,
  };
}

function assertMaterialLinkConfigured(link) {
  if (!link?.qianchuan_url) {
    throw materialTaskError("请先配置该直播间和账号对应的千川推广页链接");
  }
}

function buildCaptureTaskDraft({ input = {}, sheet, now }) {
  const token = createCaptureToken();
  const requestedTabs = Array.isArray(input.tabs)
    ? input.tabs.map(normalizeTabType)
    : ["live_room", "video", "aigc"];
  const ttlMinutes = Number(input.ttlMinutes || 120);
  const expiresAt = new Date(
    now().getTime() + Math.max(10, ttlMinutes) * 60 * 1000
  );
  return {
    token,
    repositoryInput: {
      qianchuanDataSheetId: Number(sheet.id),
      tokenHash: hashCaptureToken(token),
      requestedTabs,
      expiresAt,
    },
  };
}

function buildCaptureTaskResponse({ row, token, link, sheet }) {
  return {
    ...serializeCaptureTask(row, token),
    qianchuanUrl: link.qianchuan_url,
    sheet: serializeMaterialTask({
      ...sheet,
      qianchuan_url: link.qianchuan_url,
    }),
    uploadPath: `/api/qianchuan-materials/tasks/${token}/upload`,
  };
}

function assertCaptureTaskUploadable(task, now) {
  if (!task) throw materialTaskError("抓取任务不存在或 token 无效", 404);
  if (new Date(task.expires_at).getTime() < now().getTime()) {
    throw materialTaskError("抓取任务已过期，请重新生成", 410);
  }
  if (!["pending", "completed"].includes(task.status)) {
    throw materialTaskError("抓取任务不可继续上传，请重新生成", 409);
  }
}

module.exports = {
  assertCaptureTaskUploadable,
  assertMaterialLinkConfigured,
  buildCaptureTaskDraft,
  buildCaptureTaskResponse,
  hashCaptureToken,
  normalizeBusinessDate,
  normalizeMaterialLinkInput,
  serializeCaptureTask,
  serializeMaterialLink,
  serializeMaterialTask,
};
