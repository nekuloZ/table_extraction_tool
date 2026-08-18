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
