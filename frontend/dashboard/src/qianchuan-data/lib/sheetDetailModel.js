import { QIANCHUAN_SHEET_DETAIL_GROUPS } from "./metrics.js";

export const QIANCHUAN_DETAIL_GROUPS = QIANCHUAN_SHEET_DETAIL_GROUPS;

export function isQianchuanSheetEditable(sheet = {}) {
  return !sheet.isScheduleOrphaned && !sheet.readOnlyReason && sheet.status !== "processing";
}

export function canConfirmQianchuanSheet(sheet = {}) {
  return (
    isQianchuanSheetEditable(sheet) &&
    (sheet.completionBlockers || []).length === 0 &&
    Object.keys(sheet.normalizedMetrics || {}).length > 0
  );
}

export function hasResettableQianchuanSheetData(sheet = {}) {
  return (
    sheet.status !== "pending" ||
    [
      "rawMetrics",
      "normalizedMetrics",
      "finalMetrics",
    ].some((field) => Object.keys(sheet[field] || {}).length > 0)
  );
}

export function canResetQianchuanSheet(sheet = {}) {
  return (
    !sheet.isScheduleOrphaned &&
    !sheet.readOnlyReason &&
    sheet.status !== "processing" &&
    hasResettableQianchuanSheetData(sheet)
  );
}

export function qianchuanFooterHintForStatus(status) {
  return status === "completed"
    ? "已完成，可再次修正"
    : "确认后计入当天完成进度";
}

export function qianchuanConfirmLabelForStatus(status) {
  return status === "completed" ? "保存修正" : "确认并完成";
}

export function qianchuanFeedbackMessage(mode, message) {
  return { mode, message };
}

export function qianchuanFeedbackFromError(error, fallbackMessage) {
  return qianchuanFeedbackMessage(
    "error",
    error?.message || fallbackMessage
  );
}

export function buildQianchuanSheetDetailState({
  sheet,
  statusMeta = {},
  uploading = false,
}) {
  if (!sheet) return { empty: true };

  return {
    empty: false,
    status: statusMeta[sheet.status] || statusMeta.pending || {
      label: sheet.status || "待上传",
      tone: "neutral",
    },
    isScheduleOrphaned: Boolean(sheet.isScheduleOrphaned),
    isReadOnly: Boolean(sheet.isScheduleOrphaned || sheet.readOnlyReason),
    readOnlyReason: sheet.readOnlyReason || null,
    groups: QIANCHUAN_DETAIL_GROUPS,
    hasSnapshot: Boolean(sheet.currentSnapshotId),
    editable: isQianchuanSheetEditable(sheet),
    canConfirm: canConfirmQianchuanSheet(sheet),
    footerHint: qianchuanFooterHintForStatus(sheet.status),
    confirmLabel: qianchuanConfirmLabelForStatus(sheet.status),
    confirmDisabled: !canConfirmQianchuanSheet(sheet) || uploading,
    resetDisabled: uploading || !canResetQianchuanSheet(sheet),
  };
}
