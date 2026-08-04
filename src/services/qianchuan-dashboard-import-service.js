const crypto = require("crypto");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("../domain/qianchuan-metric-definitions");

const DERIVED_METRIC_KEYS = new Set([
  "qianchuanProductClickRate",
  "qianchuanFanConversionRate",
  "qianchuanAverageOrderValue",
  "qianchuanNetAverageOrderValue",
]);

const RAW_METRIC_KEYS = Object.keys(QIANCHUAN_METRIC_DEFINITION_MAP).filter(
  (key) => !DERIVED_METRIC_KEYS.has(key)
);

function importError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function stableMetrics(metrics = {}) {
  return Object.keys(metrics)
    .sort()
    .reduce((result, key) => {
      result[key] = {
        value: metrics[key]?.value,
        raw: String(metrics[key]?.raw || ""),
      };
      return result;
    }, {});
}

function submissionKeyFor(scheduleEntryId, value = "") {
  const provided = String(value || "").trim();
  if (provided) return provided;
  const id = Number(scheduleEntryId);
  if (!Number.isInteger(id) || id <= 0) {
    throw importError("千川结构化导入缺少有效排班标识", 400);
  }
  return `schedule:${id}`;
}

function fingerprintFor(scheduleEntryId, metrics) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ scheduleEntryId: Number(scheduleEntryId), metrics: stableMetrics(metrics) }))
    .digest("hex");
}

function normalizeMetrics(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw importError("千川结构化指标格式不正确");
  }
  const metrics = {};
  for (const key of Object.keys(input)) {
    if (!RAW_METRIC_KEYS.includes(key)) {
      throw importError(`千川结构化导入不接受字段：${key}`);
    }
    const source = input[key] || {};
    const value = Number(source.value);
    if (!Number.isFinite(value)) {
      throw importError(`千川字段 ${key} 缺少有效数值`);
    }
    const definition = QIANCHUAN_METRIC_DEFINITION_MAP[key];
    metrics[key] = {
      value,
      raw: String(source.raw ?? value),
      sourceLabel: String(source.sourceLabel || definition.label),
      kind: definition.kind,
    };
  }
  const missing = RAW_METRIC_KEYS.filter((key) => !metrics[key]);
  if (missing.length) {
    throw importError(`千川全屏数据不完整，缺少 ${missing.length} 个字段`, 422);
  }
  return metrics;
}

function objectValue(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value;
}

function sanitizePageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && url.hostname === "qianchuan.jinritemai.com"
      ? url.origin + url.pathname
      : "";
  } catch {
    return "";
  }
}

function captureContext(input = {}) {
  const context = objectValue(input);
  return {
    liveRoomId: String(context.liveRoomId || ""),
    anchorId: String(context.anchorId || ""),
    advertiserId: String(context.advertiserId || ""),
  };
}

function captureEvidence(row = {}) {
  const metrics = objectValue(row.metrics);
  const trend = objectValue(row.trend);
  const actionLog = objectValue(row.action_log);
  return {
    id: Number(row.id),
    fingerprint: String(row.fingerprint || ""),
    source: String(row.source || "qianchuan_dashboard"),
    status: String(row.status || ""),
    capturedAt: row.captured_at || null,
    importedAt: row.imported_at || null,
    errorMessage: row.error_message || null,
    metricsCount: Object.keys(metrics).length,
    trend: {
      availability: String(trend.availability || "not_captured"),
      pointCount: Array.isArray(trend.rows) ? trend.rows.length : 0,
      receivedAt: trend.receivedAt || null,
      rows: Array.isArray(trend.rows) ? trend.rows : [],
      totals: objectValue(trend.totals),
    },
    actionLog: {
      availability: String(actionLog.availability || "not_captured"),
      eventCount: Array.isArray(actionLog.rows) ? actionLog.rows.length : 0,
      receivedAt: actionLog.receivedAt || null,
    },
    context: captureContext(row.capture_context),
  };
}

function normalizeCapture(input = {}) {
  const capture = input && typeof input === "object" ? input : {};
  if (capture.source && capture.source !== "qianchuan_dashboard") {
    throw importError("结构化导入数据源不正确");
  }
  return {
    source: "qianchuan_dashboard",
    capturedAt: capture.capturedAt || new Date().toISOString(),
    pageUrl: sanitizePageUrl(capture.pageUrl || capture.page?.url || ""),
    context: {
      ...captureContext(capture.context),
      // 浏览器容器归属只作为审计证据，绝不包含 Cookie 或请求鉴权信息。
      captureContext: capture.captureContext && typeof capture.captureContext === "object"
        ? capture.captureContext
        : null,
    },
    scope: objectValue(capture.scope),
    trend: objectValue(capture.trend),
    actionLog: objectValue(capture.actionLog),
  };
}

function assertSheetScope(sheet, capture) {
  const expectedRoom = String(sheet.room_name || "").trim();
  const expectedAccount = String(sheet.account_name || "").trim();
  const receivedRoom = String(capture.scope.roomName || "").trim();
  const receivedAccount = String(capture.scope.accountName || "").trim();
  if (!receivedRoom || receivedRoom !== expectedRoom) {
    throw importError("千川大屏直播间与目标数据单不一致", 409);
  }
  if (!receivedAccount || receivedAccount !== expectedAccount) {
    throw importError("千川大屏账号与目标数据单不一致", 409);
  }
}

function serializeCapture(row = {}) {
  return {
    id: Number(row.id),
    sheetId: Number(row.qianchuan_data_sheet_id),
    fingerprint: String(row.fingerprint || ""),
    submissionKey: String(row.submission_key || ""),
    status: String(row.status || ""),
    capturedAt: row.captured_at || null,
    importedAt: row.imported_at || null,
    errorMessage: row.error_message || null,
  };
}

function createQianchuanDashboardImportService({
  qianchuanDataSheetService,
  qianchuanDataSheetRepository,
  captureRepository,
  browserSessionContainerService,
}) {
  if (!qianchuanDataSheetService || !qianchuanDataSheetRepository || !captureRepository) {
    throw new Error("千川大屏结构化导入服务缺少依赖");
  }

  return {
    async listSheetEvidence(sheetId) {
      if (!captureRepository.listBySheetId) {
        throw new Error("千川结构化采集证据查询未启用");
      }
      const rows = await captureRepository.listBySheetId(sheetId);
      return rows.map(captureEvidence);
    },

    async importSheet(sheetOrId, input = {}) {
      const sheet = sheetOrId && typeof sheetOrId === "object"
        ? sheetOrId
        : await qianchuanDataSheetRepository.getSheet(sheetOrId);
      if (!sheet) {
        throw importError("目标千川数据单不存在", 404);
      }
      if (sheet.status === "completed") {
        return {
          capture: null,
          sheet: await qianchuanDataSheetService.get(sheet.id),
          idempotent: true,
          protected: true,
        };
      }
      const metrics = normalizeMetrics(input.metrics);
      const capture = normalizeCapture(input.capture);
      assertSheetScope(sheet, capture);
      if (!browserSessionContainerService) {
        throw importError("千川结构化导入缺少浏览器会话校验服务", 503);
      }
      await browserSessionContainerService.assertQianchuanSubmission({
        captureContext: capture.context.captureContext,
        sheet,
      });
      const scheduleEntryId = Number(sheet.schedule_entry_id ?? sheet.scheduleEntryId);
      const submissionKey = submissionKeyFor(scheduleEntryId, input.submissionKey);
      const baseFingerprint =
        String(input.fingerprint || "").trim() || fingerprintFor(scheduleEntryId, metrics);
      const fingerprint = input.forceOverwrite === true
        ? `${baseFingerprint}:manual:${submissionKey}`
        : baseFingerprint;

      let record = await captureRepository.create({
        sheetId: sheet.id,
        fingerprint,
        submissionKey,
        source: capture.source,
        capturedAt: capture.capturedAt,
        pageUrl: capture.pageUrl,
        context: capture.context,
        metrics,
        trend: capture.trend,
        actionLog: capture.actionLog,
      });
      let ownsImport = Boolean(record);
      if (!record && captureRepository.findBySheetAndSubmissionKey) {
        record = await captureRepository.findBySheetAndSubmissionKey(sheet.id, submissionKey);
      }
      if (!record) {
        record = await captureRepository.findBySheetAndFingerprint(sheet.id, fingerprint);
      }
      if (!record) throw new Error("无法创建千川结构化采集记录");
      if (record.status === "imported") {
        return {
          capture: serializeCapture(record),
          sheet: await qianchuanDataSheetService.get(sheet.id),
          idempotent: true,
        };
      }
      if (record.status === "failed") {
        const retried = await captureRepository.retry(record.id);
        if (retried) {
          record = retried;
          ownsImport = true;
        } else {
          record = captureRepository.findBySheetAndSubmissionKey
            ? await captureRepository.findBySheetAndSubmissionKey(sheet.id, submissionKey)
            : await captureRepository.findBySheetAndFingerprint(sheet.id, fingerprint);
        }
      }
      if (!record) throw new Error("无法读取千川结构化采集记录");
      if (!ownsImport || record.status !== "processing") {
        return {
          capture: serializeCapture(record),
          sheet: await qianchuanDataSheetService.get(sheet.id),
          idempotent: record.status === "imported",
          pending: record.status === "processing",
        };
      }

      try {
        const importedSheet = await qianchuanDataSheetService.importMetrics(sheet.id, {
          metrics,
          rejectCompleted: true,
        });
        const importedCapture = await captureRepository.markImported(record.id);
        return {
          capture: serializeCapture(importedCapture),
          sheet: importedSheet,
          idempotent: false,
        };
      } catch (error) {
        await captureRepository.markFailed(record.id, error.message || "千川结构化导入失败");
        throw error;
      }
    },

    async importSchedule(scheduleEntryId, input = {}) {
      const sheet = await qianchuanDataSheetRepository.getByScheduleEntryId(scheduleEntryId);
      if (!sheet) {
        throw importError("当前排班尚未生成千川数据单", 409);
      }
      return this.importSheet(sheet, input);
    },
  };
}

module.exports = {
  DERIVED_METRIC_KEYS,
  RAW_METRIC_KEYS,
  createQianchuanDashboardImportService,
  fingerprintFor,
  importError,
  normalizeMetrics,
  normalizeCapture,
  sanitizePageUrl,
  submissionKeyFor,
  captureEvidence,
};
