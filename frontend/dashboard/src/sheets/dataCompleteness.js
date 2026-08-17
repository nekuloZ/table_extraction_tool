import { daysBetween, shanghaiDate, shanghaiMinuteOfDay } from "../lib/date.js";

export const PLUGIN_INPUT_GRACE_MINUTES = 30;

function itemMap(integrity) {
  return new Map(
    Array.isArray(integrity?.items)
      ? integrity.items.map((item) => [Number(item.sheetId), item])
      : []
  );
}

export function isPluginInputOverdue(sheet, businessDate, now = new Date()) {
  const endMinute = Number(sheet?.endMinute);
  if (!Number.isFinite(endMinute) || !businessDate) return false;
  const currentMinute =
    daysBetween(businessDate, shanghaiDate(now)) * 1440 + shanghaiMinuteOfDay(now);
  return currentMinute >= endMinute + PLUGIN_INPUT_GRACE_MINUTES;
}

function deadlineAt(businessDate, minute) {
  const base = new Date(`${businessDate}T00:00:00+08:00`).getTime();
  return base + (Number(minute) + PLUGIN_INPUT_GRACE_MINUTES) * 60_000;
}

export function nextPluginInputDeadline({ integrity, sheets = [], businessDate, now = new Date() } = {}) {
  const items = itemMap(integrity);
  const current = now.getTime();
  const deadlines = sheets
    .filter((sheet) => items.get(Number(sheet.id))?.inputState === "missing")
    .map((sheet) => deadlineAt(businessDate, sheet.endMinute))
    .filter((deadline) => Number.isFinite(deadline) && deadline > current)
    .sort((left, right) => left - right);
  return deadlines[0] || null;
}

export function buildDataCompletenessModel({
  integrity,
  sheets = [],
  businessDate,
  unresolvedInputCount = 0,
  now = new Date(),
} = {}) {
  if (!integrity || integrity.state === "unavailable") {
    return {
      state: "unavailable",
      items: [],
      message: "完整性暂不可用；刷新后再核对数据单。",
      itemBySheetId: new Map(),
    };
  }

  const itemBySheetId = itemMap(integrity);
  const overdueMissingIds = sheets
    .filter((sheet) => itemBySheetId.get(Number(sheet.id))?.inputState === "missing")
    .filter((sheet) => isPluginInputOverdue(sheet, businessDate, now))
    .map((sheet) => Number(sheet.id));
  const pendingCandidateIds = sheets
    .filter((sheet) => (itemBySheetId.get(Number(sheet.id))?.pendingCandidateCount || 0) > 0)
    .map((sheet) => Number(sheet.id));
  const needsReviewIds = sheets
    .filter((sheet) => itemBySheetId.get(Number(sheet.id))?.needsReview)
    .map((sheet) => Number(sheet.id));
  const waitingPredecessorIds = sheets
    .filter((sheet) => itemBySheetId.get(Number(sheet.id))?.waitingPredecessor)
    .map((sheet) => Number(sheet.id));

  const items = [
    {
      id: "missing_input",
      label: "待输入",
      detail: "场次结束超过 30 分钟，仍未收到插件输入",
      tone: "warning",
      sheetIds: overdueMissingIds,
    },
    {
      id: "unresolved_plugin",
      label: "待归属",
      detail: "插件输入尚未归属到稳定数据单",
      tone: "warning",
      count: Number(unresolvedInputCount) || 0,
      sheetIds: [],
      action: "unresolved_plugin",
    },
    {
      id: "pending_candidate",
      label: "待采用",
      detail: "已有候选输入，等待核对并采用",
      tone: "warning",
      sheetIds: pendingCandidateIds,
    },
    {
      id: "needs_review",
      label: "待确认",
      detail: "输入已到达，等待确认数据单",
      tone: "info",
      sheetIds: needsReviewIds,
    },
    {
      id: "waiting_predecessor",
      label: "等待前序",
      detail: "接播数据等待前一场完成",
      tone: "muted",
      sheetIds: waitingPredecessorIds,
    },
  ]
    .map((item) => ({ ...item, count: item.count ?? item.sheetIds.length }))
    .filter((item) => item.count > 0);

  return {
    state: integrity.state || "partial",
    items,
    message: items.length ? "" : "当前范围无待办，数据已核对。",
    itemBySheetId,
  };
}

export function sheetIdsForCompletenessFilter(model, filterId) {
  if (!filterId || !model || filterId === "unresolved_plugin") return null;
  return model.items.find((item) => item.id === filterId)?.sheetIds || [];
}
