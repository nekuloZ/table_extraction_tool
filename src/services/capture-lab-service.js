const TRIGGER_TYPES = new Set(["manual", "scheduled", "initial"]);
const RUN_STATUSES = new Set(["succeeded", "failed"]);

function labError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeUrl(value) {
  const text = normalizeText(value);
  if (!text) throw labError("缺少采集页面地址");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw labError("采集页面地址格式不正确");
  }
  return url.toString();
}

function normalizeTriggerType(value) {
  const type = normalizeText(value || "manual");
  return TRIGGER_TYPES.has(type) ? type : "manual";
}

function normalizeStatus(value) {
  const status = normalizeText(value || "failed");
  return RUN_STATUSES.has(status) ? status : "failed";
}

function positiveIntegerOrNull(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.round(number);
}

function serializeRun(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    pageUrl: row.page_url || "",
    pageTitle: row.page_title || "",
    triggerType: row.trigger_type || "manual",
    status: row.status || "failed",
    intervalMs:
      row.interval_ms === null || row.interval_ms === undefined
        ? null
        : Number(row.interval_ms),
    durationMs:
      row.duration_ms === null || row.duration_ms === undefined
        ? null
        : Number(row.duration_ms),
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
    tabs: row.tabs || [],
    summary: row.summary || {},
    errorCode: row.error_code || "",
    errorMessage: row.error_message || "",
    rawPayload: row.raw_payload || {},
    createdAt: row.created_at || null,
  };
}

function tabRecordCount(tab) {
  if (Number.isFinite(Number(tab?.recordCount))) return Number(tab.recordCount);
  if (Array.isArray(tab?.records)) return tab.records.length;
  return 0;
}

function tabFieldCompleteness(tab) {
  const value = Number(tab?.fieldCompleteness);
  if (Number.isFinite(value)) return Math.max(0, Math.min(1, value));
  return null;
}

function buildSummary({ tabs = [], status, durationMs }) {
  const tabSummaries = tabs.map((tab) => ({
    tabType: normalizeText(tab.tabType || "unknown") || "unknown",
    status: normalizeStatus(tab.status || (tabRecordCount(tab) > 0 ? "succeeded" : "failed")),
    recordCount: tabRecordCount(tab),
    fieldCompleteness: tabFieldCompleteness(tab),
    errorMessage: normalizeText(tab.errorMessage),
  }));
  const fieldValues = tabSummaries
    .map((tab) => tab.fieldCompleteness)
    .filter((value) => value !== null);
  return {
    status,
    tabCount: tabSummaries.length,
    succeededTabs: tabSummaries.filter((tab) => tab.status === "succeeded").length,
    failedTabs: tabSummaries.filter((tab) => tab.status === "failed").length,
    totalRecords: tabSummaries.reduce((sum, tab) => sum + tab.recordCount, 0),
    durationMs: durationMs || null,
    averageFieldCompleteness: fieldValues.length
      ? Number(
          (
            fieldValues.reduce((sum, value) => sum + value, 0) /
            fieldValues.length
          ).toFixed(4)
        )
      : null,
    tabs: tabSummaries,
  };
}

function createCaptureLabService({ repository }) {
  return {
    async recordRun(input = {}) {
      const pageUrl = normalizeUrl(input.pageUrl);
      const tabs = Array.isArray(input.tabs) ? input.tabs : [];
      const durationMs = positiveIntegerOrNull(input.durationMs);
      const status = normalizeStatus(
        input.status ||
          (tabs.length && tabs.every((tab) => tabRecordCount(tab) > 0)
            ? "succeeded"
            : "failed")
      );
      const summary = buildSummary({ tabs, status, durationMs });
      const row = await repository.createRun({
        pageUrl,
        pageTitle: normalizeText(input.pageTitle),
        triggerType: normalizeTriggerType(input.triggerType),
        status,
        intervalMs: positiveIntegerOrNull(input.intervalMs),
        durationMs,
        startedAt: input.startedAt || null,
        finishedAt: input.finishedAt || null,
        tabs,
        summary,
        errorCode: normalizeText(input.errorCode),
        errorMessage: normalizeText(input.errorMessage),
        rawPayload: input.rawPayload || input,
      });
      return serializeRun(row);
    },

    async listRuns(input = {}) {
      const limit = Math.min(
        200,
        Math.max(1, positiveIntegerOrNull(input.limit) || 50)
      );
      return (await repository.listRuns({ limit })).map(serializeRun);
    },

    async getRun(id) {
      const runId = Number(id);
      if (!Number.isInteger(runId) || runId <= 0) {
        throw labError("采集实验记录 ID 不正确");
      }
      const row = await repository.getRun(runId);
      if (!row) throw labError("采集实验记录不存在", 404);
      return serializeRun(row);
    },
  };
}

module.exports = {
  createCaptureLabService,
  labError,
};
