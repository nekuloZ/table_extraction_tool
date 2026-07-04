export const QIANCHUAN_DETAIL_GROUPS = [
  {
    key: "performance",
    title: "成交与消耗",
    emptyText: "上传截图后显示成交指标",
    editable: true,
  },
  { key: "orders", title: "订单与退款", emptyText: "上传截图后显示订单指标" },
  { key: "audience", title: "流量与粉丝", emptyText: "上传截图后显示流量指标" },
  { key: "engagement", title: "互动指标", emptyText: "上传截图后显示互动指标" },
  { key: "efficiency", title: "效率指标", emptyText: "数据完整后自动计算" },
];

export function isQianchuanSheetEditable(sheet = {}) {
  return sheet.status !== "processing";
}

export function canConfirmQianchuanSheet(sheet = {}) {
  return (
    isQianchuanSheetEditable(sheet) &&
    Object.keys(sheet.normalizedMetrics || {}).length > 0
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
    groups: QIANCHUAN_DETAIL_GROUPS,
    hasSnapshot: Boolean(sheet.currentSnapshotId),
    editable: isQianchuanSheetEditable(sheet),
    canConfirm: canConfirmQianchuanSheet(sheet),
    footerHint: qianchuanFooterHintForStatus(sheet.status),
    confirmLabel: qianchuanConfirmLabelForStatus(sheet.status),
    confirmDisabled: !canConfirmQianchuanSheet(sheet) || uploading,
  };
}
