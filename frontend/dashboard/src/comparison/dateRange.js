import { addDays } from "./utils";

function getWeekRange(date) {
  const value = new Date(`${date}T12:00:00Z`);
  const day = value.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;
  return {
    startDate: addDays(date, -daysSinceMonday),
    endDate: addDays(date, 6 - daysSinceMonday),
  };
}

function getMonthRange(date) {
  const value = new Date(`${date}T12:00:00Z`);
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth() + 1;
  return {
    startDate: new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10),
    endDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

export function resolveDateRange(params = {}) {
  const type = params.dateRangeType || "realtime";
  const date = params.date || "";
  const yesterday = addDays(date, -1);

  if (["realtime", "naturalDay"].includes(type)) {
    return { startDate: date, endDate: date };
  }
  if (type === "last1Day") return { startDate: yesterday, endDate: yesterday };
  if (type === "last7") return { startDate: addDays(yesterday, -6), endDate: yesterday };
  if (type === "last30") return { startDate: addDays(yesterday, -29), endDate: yesterday };
  if (type === "last90") return { startDate: addDays(yesterday, -89), endDate: yesterday };
  if (type === "naturalWeek") return getWeekRange(date);
  if (type === "naturalMonth") return getMonthRange(date);
  if (type === "lastWeek") {
    const { startDate } = getWeekRange(date);
    return { startDate: addDays(startDate, -7), endDate: addDays(startDate, -1) };
  }
  if (type === "lastMonth") {
    const value = new Date(`${date}T12:00:00Z`);
    const year = value.getUTCFullYear();
    const month = value.getUTCMonth();
    return {
      startDate: new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10),
      endDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    };
  }
  return {
    startDate: params.startDate || date,
    endDate: params.endDate || params.startDate || date,
  };
}

// 所有对比范围都是纯日期闭区间；基准期紧邻当前范围且长度完全一致。
export function resolveComparisonBaseline({ startDate, endDate } = {}) {
  const start = String(startDate || "");
  const end = String(endDate || "");
  const startAt = Date.parse(`${start}T00:00:00Z`);
  const endAt = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) {
    return null;
  }
  const days = Math.floor((endAt - startAt) / 86_400_000) + 1;
  return {
    startDate: addDays(start, -days),
    endDate: addDays(end, -days),
  };
}
