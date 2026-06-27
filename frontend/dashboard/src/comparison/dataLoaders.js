import {
  fetchInterpret,
  fetchSheetsByDate,
  adaptInterpretGroup,
} from "./api";
import { addDays, dateRange } from "./utils";
import { activeMetrics, metricValue } from "./metrics";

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

function resolveDateRange(params) {
  const type = params.dateRangeType || "single";
  const date = params.date;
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

  return { startDate, endDate };
}

export function buildOperatorParams(params) {
  const { startDate, endDate } = resolveDateRange(params);
  const result = { startDate, endDate };
  if (params.roomName) result.roomName = params.roomName;
  if (params.hostName) result.hostName = params.hostName;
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

  // hostRace groups are labeled like "主播 · 直播间", aggregate all rooms for this host.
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

  // Peer average across all host+room rows.
  const peerAverage = {};
  for (const key of ["liveRevenue", "paymentRoi", "returnRate", "gmvAverageOrderValue"]) {
    const values = hostGroups.map((g) => g[key]).filter(Number.isFinite);
    peerAverage[key] = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  }

  // Daily trend for the selected host.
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

  // Session details per date.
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
