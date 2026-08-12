import { addDays, monthStart, weekStart } from "../../lib/date.js";

export function buildMonthGridDays(value) {
  const start = weekStart(monthStart(value));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function isDateInMonth(date, value) {
  return date.slice(0, 7) === monthStart(value).slice(0, 7);
}

export function groupEntriesByScheduleDate(entries = []) {
  return entries.reduce((groups, entry) => {
    const date = String(entry.scheduleDate || "");
    if (!date) return groups;
    const current = groups.get(date) || [];
    current.push(entry);
    groups.set(date, current);
    return groups;
  }, new Map());
}

const SHARE_STATUS_WEIGHT = {
  sent: 1,
  pending: 2,
  sending: 2,
  partial: 3,
  failed: 4,
  unknown: 4,
};

export function groupShareRecordsByScheduleDate(records = []) {
  return records.reduce((groups, record) => {
    const date = String(record.scheduleDate || "");
    if (!date) return groups;

    const status = String(record.status || "unknown").toLowerCase();
    const pendingCount = Number(record.deliverySummary?.pending);
    const current = groups.get(date) || {
      status: "",
      pendingCount: 0,
      recordCount: 0,
    };
    const shouldReplaceStatus =
      !current.status ||
      (SHARE_STATUS_WEIGHT[status] || 4) >=
        (SHARE_STATUS_WEIGHT[current.status] || 4);

    groups.set(date, {
      status: shouldReplaceStatus ? status : current.status,
      pendingCount:
        current.pendingCount +
        (Number.isFinite(pendingCount)
          ? pendingCount
          : ["pending", "sending"].includes(status)
            ? 1
            : 0),
      recordCount: current.recordCount + 1,
    });
    return groups;
  }, new Map());
}

export function shareStatusLabel(summary) {
  if (!summary?.status) return "未外发";
  const labels = {
    pending: "待投递",
    sending: "发送中",
    sent: "已发送",
    failed: "外发失败",
    partial: "部分成功",
    unknown: "状态未确认",
  };
  return labels[summary.status] || "状态未确认";
}
