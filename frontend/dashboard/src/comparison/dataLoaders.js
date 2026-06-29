import {
  fetchInterpret,
  fetchSheetsByDate,
  adaptInterpretGroup,
} from "./api";
import { addDays, dateRange } from "./utils";
import { activeMetrics, metricValue } from "./metrics";

function getYesterday(date) {
  return addDays(date, -1);
}

function getWeekRange(date) {
  const d = new Date(`${date}T12:00:00Z`);
  const day = d.getUTCDay(); // 0 = Sunday
  const daysSinceMonday = (day + 6) % 7; // Monday = 0, Sunday = 6
  const monday = addDays(date, -daysSinceMonday);
  const sunday = addDays(date, 6 - daysSinceMonday);
  return { startDate: monday, endDate: sunday };
}

function getPreviousNaturalWeekRange(date) {
  const { startDate } = getWeekRange(date);
  return { startDate: addDays(startDate, -7), endDate: addDays(startDate, -1) };
}

function getMonthRange(date) {
  const d = new Date(`${date}T12:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const start = new Date(Date.UTC(year, month - 1, 1))
    .toISOString()
    .slice(0, 10);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { startDate: start, endDate: end };
}

function getPreviousNaturalMonthRange(date) {
  const d = new Date(`${date}T12:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const start = new Date(Date.UTC(year, month - 1, 1))
    .toISOString()
    .slice(0, 10);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { startDate: start, endDate: end };
}

export function resolveDateRange(params) {
  const type = params.dateRangeType || "realtime";
  const date = params.date || "";
  const yesterday = getYesterday(date);

  if (type === "realtime") {
    return { startDate: date, endDate: date };
  }
  if (type === "last1Day") {
    return { startDate: yesterday, endDate: yesterday };
  }
  if (type === "naturalDay") {
    return { startDate: date, endDate: date };
  }
  if (type === "last7") {
    return { startDate: addDays(yesterday, -6), endDate: yesterday };
  }
  if (type === "last30") {
    return { startDate: addDays(yesterday, -29), endDate: yesterday };
  }
  if (type === "last90") {
    return { startDate: addDays(yesterday, -89), endDate: yesterday };
  }
  if (type === "naturalWeek") {
    return getWeekRange(date);
  }
  if (type === "naturalMonth") {
    return getMonthRange(date);
  }
  if (type === "lastWeek") {
    return getPreviousNaturalWeekRange(date);
  }
  if (type === "lastMonth") {
    return getPreviousNaturalMonthRange(date);
  }
  return {
    startDate: params.startDate || date,
    endDate: params.endDate || date,
  };
}

function buildOperatorParams(params) {
  const { startDate, endDate } = resolveDateRange(params);
  return { startDate, endDate };
}

function buildFilteredOperatorParams(params, filters = {}) {
  const { startDate, endDate } = resolveDateRange(params);
  return { startDate, endDate, ...filters };
}

export function loadHostComparisonData(params) {
  return fetchInterpret("qianchuanOperator", buildOperatorParams(params), "operator");
}

export function loadSlotComparisonData(params) {
  return fetchInterpret(
    "qianchuanOperatorSlot",
    buildOperatorParams(params),
    "operator"
  );
}

export async function loadHostDetailData(hostName, params) {
  const { startDate, endDate } = resolveDateRange(params);
  const result = await fetchInterpret(
    "qianchuanOperator",
    { startDate, endDate, hostName },
    "operator"
  );

  const groups = (result.groups || []).map(adaptInterpretGroup);
  const hostGroup = groups.find((g) => g.hostName === hostName) || groups[0] || null;

  const sessions = [];
  const dates = dateRange(startDate, endDate);
  const sessionResults = await Promise.all(dates.map((date) => fetchSheetsByDate(date)));
  sessionResults.forEach((sheets) => {
    for (const sheet of sheets) {
      if ((sheet.hostName || "") !== hostName) continue;
      const metrics = activeMetrics(sheet);
      const durationMinutesValue =
        Number(sheet.endMinute ?? sheet.end_minute) -
        Number(sheet.startMinute ?? sheet.start_minute);
      const startMinute = Number(sheet.startMinute ?? sheet.start_minute ?? 0);
      const endMinute = Number(sheet.endMinute ?? sheet.end_minute ?? 0);
      const pad = (n) => String(n).padStart(2, "0");
      const timeRange = `${pad(Math.floor(startMinute / 60) % 24)}:${pad(startMinute % 60)}-${pad(Math.floor(endMinute / 60) % 24)}:${pad(endMinute % 60)}`;
      sessions.push({
        businessDate: sheet.businessDate,
        roomName: sheet.roomName || "—",
        accountName: sheet.accountName || "—",
        startMinute,
        endMinute,
        timeRange,
        liveRevenue: metricValue(metrics, "liveRevenue"),
        qianchuanSpend: metricValue(metrics, "qianchuanSpend"),
        paymentRoi: metricValue(metrics, "paymentRoi"),
        qianchuanPaymentRoi: metricValue(metrics, "qianchuanPaymentRoi"),
        returnRate: metricValue(metrics, "returnRate"),
        cumulativeViewers: metricValue(metrics, "cumulativeViewers"),
        dealPeople: metricValue(metrics, "dealPeople"),
        gmvAverageOrderValue: metricValue(metrics, "gmvAverageOrderValue"),
        durationHours: durationMinutesValue / 60,
      });
    }
  });

  return { hostGroup, sessions };
}

// Legacy loaders kept for other views.
export function buildBossParams(params) {
  const date = params.date;
  const type = params.dateRangeType || "single";
  let startDate = date;
  let endDate = date;

  if (type === "last7") {
    startDate = addDays(date, -6);
    endDate = date;
  } else if (type === "last30") {
    startDate = addDays(date, -29);
    endDate = date;
  } else if (type === "custom") {
    startDate = params.startDate || date;
    endDate = params.endDate || date;
  }

  const result = { startDate, endDate };
  if (params.roomName) result.roomName = params.roomName;
  return result;
}

export function buildHostParams(params, forAccount = false) {
  const { startDate, endDate } = resolveDateRange(params);
  const result = { startDate, endDate };
  if (forAccount) {
    result.hostName = params.hostName;
    if (params.accountName) result.accountName = params.accountName;
  }
  return result;
}

export async function loadBossData(params) {
  return fetchInterpret("daily", buildBossParams(params), "boss");
}

export async function loadOperatorData(params) {
  return fetchInterpret("qianchuanOperator", buildOperatorParams(params), "operator");
}

export async function loadModuleComparisonData(params) {
  return fetchInterpret("qianchuanOperator", buildOperatorParams(params), "operator");
}

export async function loadHostData(params) {
  const [accountData, hostData] = await Promise.all([
    fetchInterpret("accountRace", buildHostParams(params, true), "host"),
    fetchInterpret("hostRace", buildHostParams(params, false), "operator"),
  ]);

  const { startDate, endDate } = resolveDateRange(params);

  const accountGroups = accountData.groups || [];
  const hostGroups = (hostData.groups || []).map(adaptInterpretGroup);

  const hostRelatedGroups = hostGroups.filter((g) =>
    g.label.startsWith(`${params.hostName} ·`)
  );

  const hostGroup = (() => {
    if (!hostRelatedGroups.length) return null;
    const sum = (key) =>
      hostRelatedGroups
        .map((g) => g[key])
        .filter(Number.isFinite)
        .reduce((a, b) => a + b, 0);
    const liveRevenue = sum("liveRevenue");
    const qianchuanSpend = sum("qianchuanSpend");
    const refundAmount = sum("refundAmount");
    const dealPeople = sum("dealPeople");
    return {
      metrics: {
        liveRevenue: { value: liveRevenue },
        qianchuanSpend: { value: qianchuanSpend },
        refundAmount: { value: refundAmount },
        dealPeople: { value: dealPeople },
        paymentRoi: {
          value: qianchuanSpend ? liveRevenue / qianchuanSpend : null,
        },
        returnRate: {
          value: liveRevenue ? refundAmount / liveRevenue : null,
        },
        gmvAverageOrderValue: {
          value: dealPeople ? liveRevenue / dealPeople : null,
        },
      },
    };
  })();

  const peerAverage = {};
  for (const key of ["liveRevenue", "paymentRoi", "returnRate", "gmvAverageOrderValue"]) {
    const values = hostGroups.map((g) => g[key]).filter(Number.isFinite);
    peerAverage[key] = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  }

  const dates = dateRange(startDate, endDate);
  const trendResults = await Promise.all(
    dates.map(async (date) => {
      try {
        const daily = await fetchInterpret(
          "daily",
          { date, hostName: params.hostName },
          "boss"
        );
        const group = (daily.groups || []).find((g) => g.label === params.hostName);
        return {
          date,
          liveRevenue: group?.metrics?.liveRevenue?.value ?? null,
          paymentRoi: group?.metrics?.paymentRoi?.value ?? null,
          returnRate: group?.metrics?.returnRate?.value ?? null,
        };
      } catch (e) {
        return { date, liveRevenue: null, paymentRoi: null, returnRate: null };
      }
    })
  );

  const sessionResults = await Promise.all(dates.map((date) => fetchSheetsByDate(date)));
  const sessions = [];
  sessionResults.forEach((sheets) => {
    for (const sheet of sheets) {
      if ((sheet.hostName || "") !== params.hostName) continue;
      const metrics = activeMetrics(sheet);
      const durationMinutesValue =
        Number(sheet.endMinute ?? sheet.end_minute) -
        Number(sheet.startMinute ?? sheet.start_minute);
      sessions.push({
        businessDate: sheet.businessDate,
        roomName: sheet.roomName || "—",
        accountName: sheet.accountName || "—",
        liveRevenue: metricValue(metrics, "liveRevenue"),
        paymentRoi: metricValue(metrics, "paymentRoi"),
        durationHours: durationMinutesValue / 60,
      });
    }
  });

  return {
    accountGroups,
    hostGroup,
    peerAverage,
    trend: trendResults,
    sessions,
  };
}
