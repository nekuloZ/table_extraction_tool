import { QIANCHUAN_SHEET_DETAIL_GROUPS } from "./metrics.js";

export const QIANCHUAN_DETAIL_GROUPS = QIANCHUAN_SHEET_DETAIL_GROUPS;

export function qianchuanReadOnlyCopy({ isScheduleOrphaned, readOnlyReason } = {}) {
  if (
    isScheduleOrphaned ||
    readOnlyReason === "SCHEDULE_DELETED" ||
    readOnlyReason === "SOURCE_SCHEDULE_DELETED"
  ) {
    return {
      label: "直播场次已删除",
      message: "绑定直播场次已删除，仅可查看历史数据。",
    };
  }
  if (readOnlyReason === "MISSING_LIVE_SOURCE") {
    return {
      label: "缺少直播场次",
      message: "未找到绑定直播场次，仅可查看历史数据。",
    };
  }
  return {
    label: "历史只读",
    message: "该数据单仅可查看历史数据。",
  };
}

function workflowCapability(workflow, key, fallback) {
  return typeof workflow?.[key] === "boolean" ? workflow[key] : fallback;
}

export function isQianchuanSheetEditable(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canRecordInput",
      !sheet.isScheduleOrphaned && !sheet.readOnlyReason && sheet.status !== "processing"
    ) || workflowCapability(workflow, "canAdopt", false)
  );
}

export function canConfirmQianchuanSheet(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canConfirm",
      isQianchuanSheetEditable(sheet, workflow) &&
        (sheet.completionBlockers || []).length === 0 &&
        Object.keys(sheet.normalizedMetrics || {}).length > 0
    )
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

export function canResetQianchuanSheet(sheet = {}, workflow = null) {
  return (
    workflowCapability(
      workflow,
      "canReset",
      !sheet.isScheduleOrphaned &&
        !sheet.readOnlyReason &&
        sheet.status !== "processing" &&
        hasResettableQianchuanSheetData(sheet)
    )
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
  workflow = null,
}) {
  if (!sheet) return { empty: true };

  const isScheduleOrphaned = Boolean(sheet.isScheduleOrphaned);
  const readOnlyReason = sheet.readOnlyReason || null;
  const isReadOnly = Boolean(isScheduleOrphaned || readOnlyReason);

  return {
    empty: false,
    status: statusMeta[sheet.status] || statusMeta.pending || {
      label: sheet.status || "待上传",
      tone: "neutral",
    },
    isScheduleOrphaned,
    isReadOnly,
    readOnlyReason,
    readOnlyCopy: qianchuanReadOnlyCopy({ isScheduleOrphaned, readOnlyReason }),
    groups: QIANCHUAN_DETAIL_GROUPS,
    hasSnapshot: Boolean(sheet.currentSnapshotId),
    editable: isQianchuanSheetEditable(sheet, workflow),
    canRecordInput: workflowCapability(
      workflow,
      "canRecordInput",
      isQianchuanSheetEditable(sheet)
    ),
    canConfirm: canConfirmQianchuanSheet(sheet, workflow),
    footerHint: qianchuanFooterHintForStatus(sheet.status),
    confirmLabel: qianchuanConfirmLabelForStatus(sheet.status),
    confirmDisabled: !canConfirmQianchuanSheet(sheet, workflow) || uploading,
    resetDisabled: uploading || !canResetQianchuanSheet(sheet, workflow),
  };
}
