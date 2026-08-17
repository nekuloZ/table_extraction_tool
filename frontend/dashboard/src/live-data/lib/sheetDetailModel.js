export const SHEET_DETAIL_LOCKED_STATUSES = new Set([
  "processing",
  "waiting_predecessor",
  "not_started",
]);

export function findPredecessorSheet(sheets = [], sheet = {}) {
  const predecessorId = Number(sheet?.predecessorSheetId);
  if (!Number.isFinite(predecessorId)) return null;
  return (
    (sheets || []).find((item) => Number(item.id) === predecessorId) || null
  );
}

export function listCalculationWarnings(sheet = {}) {
  if (!Array.isArray(sheet.calculationWarnings)) return [];
  return sheet.calculationWarnings.filter(
    (warning) => warning && typeof warning.message === "string"
  );
}

export function calculateDurationHours(sheet = {}) {
  const startMinute = Number(sheet.startMinute);
  const endMinute = Number(sheet.endMinute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) return 0;
  return Math.max(0, endMinute - startMinute) / 60;
}

export function formatDurationHours(hours) {
  const number = Number(hours);
  if (!Number.isFinite(number)) return "0 小时";
  return `${number.toLocaleString("zh-CN", {
    maximumFractionDigits: 2,
  })} 小时`;
}

function workflowCapability(workflow, key, fallback) {
  return typeof workflow?.[key] === "boolean" ? workflow[key] : fallback;
}

export function isSheetEditable(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canRecordInput",
      !sheet.isScheduleOrphaned &&
        !sheet.readOnlyReason &&
        !SHEET_DETAIL_LOCKED_STATUSES.has(sheet.status)
    ) || workflowCapability(workflow, "canAdopt", false)
  );
}

export function canConfirmSheet(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canConfirm",
      isSheetEditable(sheet, workflow) &&
        (sheet.completionBlockers || []).length === 0 &&
        Object.keys(sheet.calculatedMetrics || {}).length > 0
    )
  );
}

export function hasResettableSheetData(sheet = {}) {
  return (
    sheet.status !== "pending" ||
    [
      "rawMetrics",
      "normalizedMetrics",
      "calculatedMetrics",
      "finalMetrics",
    ].some((field) => Object.keys(sheet[field] || {}).length > 0)
  );
}

export function canResetSheet(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canReset",
      !sheet.isScheduleOrphaned &&
        !sheet.readOnlyReason &&
        sheet.status !== "processing" &&
        hasResettableSheetData(sheet)
    )
  );
}

export function footerHintForStatus(status) {
  if (status === "waiting_predecessor") return "前序数据确认后会自动计算";
  if (status === "completed") return "已完成，可再次修正";
  return "确认后计入当天完成进度";
}

export function confirmLabelForStatus(status) {
  return status === "completed" ? "保存修正" : "确认并完成";
}

export function feedbackMessage(mode, message) {
  return { mode, message };
}

export function feedbackFromError(error, fallbackMessage) {
  return feedbackMessage("error", error?.message || fallbackMessage);
}

export function buildSheetDetailState({
  sheet,
  sheets = [],
  statusMeta = {},
  uploading = false,
  workflow = null,
}) {
  if (!sheet) {
    return { empty: true };
  }

  const status = statusMeta[sheet.status] || statusMeta.pending || {
    label: sheet.status || "待上传",
    tone: "neutral",
  };
  const calculationWarnings = listCalculationWarnings(sheet);
  const durationHours = calculateDurationHours(sheet);

  return {
    empty: false,
    status,
    isScheduleOrphaned: Boolean(sheet.isScheduleOrphaned),
    isReadOnly: Boolean(sheet.isScheduleOrphaned || sheet.readOnlyReason),
    readOnlyReason: sheet.readOnlyReason || null,
    predecessor: findPredecessorSheet(sheets, sheet),
    hasSnapshot: Boolean(sheet.currentSnapshotId),
    editable: isSheetEditable(sheet, workflow),
    canRecordInput: workflowCapability(workflow, "canRecordInput", isSheetEditable(sheet)),
    canConfirm: canConfirmSheet(sheet, workflow),
    durationHours,
    durationLabel: formatDurationHours(durationHours),
    hasCalculationNotice:
      Boolean(sheet.upstreamChanged) || calculationWarnings.length > 0,
    calculationWarnings,
    footerHint: footerHintForStatus(sheet.status),
    confirmLabel: confirmLabelForStatus(sheet.status),
    notStartedDisabled:
      uploading || Boolean(sheet.isScheduleOrphaned || sheet.readOnlyReason) || sheet.status === "processing",
    resetDisabled: uploading || !canResetSheet(sheet, workflow),
  };
}
