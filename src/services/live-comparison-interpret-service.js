const {
  deriveMetrics,
  numericValue,
} = require("../domain/live-data-sheet-metrics");
const {
  isAdditiveMetric,
  buildMetricsSchema,
  getAllComparisonMetricKeys,
} = require("../domain/comparison-metric-schema");

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "netRevenue",
];

const TEMPLATE_CONFIG = {
  daily: {
    groupBy: "hostName",
    sortBy: "netRevenue",
    showTotalCard: true,
    dateMode: "range",
  },
  hostRace: {
    groupBy: "hostName",
    sortBy: "netRevenueRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  accountRace: {
    groupBy: "accountName",
    sortBy: "netRevenueRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  weekOverWeek: {
    groupBy: "weekLabel",
    sortBy: "startMinute",
    showTotalCard: false,
    dateMode: "weekOverWeek",
  },
};

const AUDIENCES = new Set(["boss", "operator", "host"]);

function interpretError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeDate(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw interpretError("date 格式应为 YYYY-MM-DD");
  }
  return date;
}

function addDays(dateStr, days) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function durationMinutes(sheet) {
  return Number(sheet.end_minute ?? sheet.endMinute) -
    Number(sheet.start_minute ?? sheet.startMinute);
}

function getField(sheet, snake, camel) {
  return sheet[snake] ?? sheet[camel];
}

function getActiveMetrics(sheet) {
  const finalMetrics = getField(sheet, "final_metrics", "finalMetrics") || {};
  const calculatedMetrics =
    getField(sheet, "calculated_metrics", "calculatedMetrics") || {};
  const normalizedMetrics =
    getField(sheet, "normalized_metrics", "normalizedMetrics") || {};

  const result = {};
  for (const key of BASE_METRIC_KEYS) {
    for (const source of [finalMetrics, calculatedMetrics, normalizedMetrics]) {
      const value = numericValue(source[key]?.value);
      if (Number.isFinite(value)) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}

function isInterpretableSheet(sheet) {
  const status = String(getField(sheet, "status", "status") || "");
  if (status !== "completed") return false;
  const metrics = getActiveMetrics(sheet);
  return Object.keys(metrics).length > 0;
}

function isContinuation(sheet) {
  const predecessorId = getField(sheet, "predecessor_sheet_id", "predecessorSheetId");
  return Number.isInteger(predecessorId) && predecessorId > 0;
}

function resolveDateRange(template, params) {
  const config = TEMPLATE_CONFIG[template];
  if (!config) throw interpretError(`template 无效: ${template}`);

  if (config.dateMode === "single") {
    const date = normalizeDate(params.date);
    return { startDate: date, endDate: date, dates: [date] };
  }

  if (config.dateMode === "weekOverWeek") {
    const date = normalizeDate(params.date);
    const previous = addDays(date, -7);
    return { startDate: previous, endDate: date, dates: [previous, date] };
  }

  // range
  const endDate = normalizeDate(params.endDate || params.date);
  const startDate = normalizeDate(
    params.startDate || (params.date ? params.date : addDays(endDate, -6))
  );
  if (startDate > endDate) {
    throw interpretError("startDate 不能晚于 endDate");
  }
  const dates = [];
  let current = startDate;
  while (current <= endDate) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return { startDate, endDate, dates };
}

async function fetchSheets(repository, template, params) {
  const { dates } = resolveDateRange(template, params);

  if (dates.length === 1) {
    return repository.listByBusinessDate(dates[0]);
  }

  if (!repository.listByDateRange) {
    const all = [];
    for (const date of dates) {
      const rows = await repository.listByBusinessDate(date);
      all.push(...rows);
    }
    return all;
  }

  return repository.listByDateRange(dates[0], dates[dates.length - 1]);
}

function groupKeyForTemplate(sheet, template, params = {}, multiRoom = false) {
  const config = TEMPLATE_CONFIG[template];
  if (template === "weekOverWeek") {
    const sheetDate = String(getField(sheet, "business_date", "businessDate") || "");
    const baseDate = normalizeDate(params.date);
    const previousDate = addDays(baseDate, -7);
    if (sheetDate === baseDate) return "本周";
    if (sheetDate === previousDate) return "上周";
    return "其他周";
  }

  const roomName = String(getField(sheet, "room_name", "roomName") || "").trim();
  const withRoom = (name) =>
    multiRoom && roomName ? `${name} · ${roomName}` : name;

  if (config.groupBy === "hostName") {
    return withRoom(String(getField(sheet, "host_name", "hostName") || "未填写").trim());
  }
  if (config.groupBy === "accountName") {
    return withRoom(String(getField(sheet, "account_name", "accountName") || "未填写").trim());
  }
  return "默认分组";
}

function groupTypeForTemplate(template) {
  const config = TEMPLATE_CONFIG[template];
  if (config.groupBy === "hostName") return "host";
  if (config.groupBy === "accountName") return "account";
  if (config.groupBy === "weekLabel") return "week";
  return "unknown";
}

function filterSheets(sheets, template, params) {
  const roomName = String(params.roomName || "").trim();
  const accountName = String(params.accountName || "").trim();
  const hostName = String(params.hostName || "").trim();

  return sheets.filter((sheet) => {
    if (roomName && String(getField(sheet, "room_name", "roomName") || "") !== roomName) {
      return false;
    }
    if (accountName && accountName !== "all") {
      if (String(getField(sheet, "account_name", "accountName") || "") !== accountName) {
        return false;
      }
    }
    if (hostName && hostName !== "all") {
      if (String(getField(sheet, "host_name", "hostName") || "") !== hostName) {
        return false;
      }
    }
    return true;
  });
}

function aggregateGroup(sheets, template) {
  const sums = {};
  let totalDurationMinutes = 0;

  for (const sheet of sheets) {
    totalDurationMinutes += durationMinutes(sheet);
    const metrics = getActiveMetrics(sheet);
    for (const [key, metric] of Object.entries(metrics)) {
      if (isAdditiveMetric(key)) {
        sums[key] = (sums[key] || 0) + numericValue(metric.value);
      }
    }
  }

  // Re-derive metrics from aggregated base values
  const base = Object.fromEntries(
    Object.entries(sums).map(([key, value]) => [key, { value }])
  );
  const derived = deriveMetrics(base, { durationMinutes: totalDurationMinutes });

  return {
    metrics: { ...base, ...derived },
    sheets,
    sheetIds: sheets.map((s) => Number(s.id)),
    sheetCount: sheets.length,
    totalDurationMinutes,
    continuationCount: sheets.filter(isContinuation).length,
  };
}

function formatMetricValue(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (unit === "currency") return Math.round(value * 100) / 100;
  if (unit === "ratio") return Math.round(value * 10000) / 10000;
  if (unit === "multiple") return Math.round(value * 100) / 100;
  return Math.round(value);
}

function normalizeSheetDate(value) {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  const iso = text.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString().slice(0, 10);
}

function buildSheetOutput(sheet) {
  return {
    id: Number(sheet.id),
    businessDate: normalizeSheetDate(getField(sheet, "business_date", "businessDate")),
    roomName: String(getField(sheet, "room_name", "roomName") || ""),
    hostName: String(getField(sheet, "host_name", "hostName") || ""),
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    startMinute: Number(getField(sheet, "start_minute", "startMinute")),
    endMinute: Number(getField(sheet, "end_minute", "endMinute")),
    metrics: getActiveMetrics(sheet),
    isContinuation: isContinuation(sheet),
  };
}

function buildGroupOutput(key, aggregate, rank, schemaMap) {
  const metrics = {};
  for (const [metricKey, metric] of Object.entries(aggregate.metrics)) {
    const schema = schemaMap[metricKey];
    metrics[metricKey] = {
      value: formatMetricValue(metric.value, schema?.unit),
      unit: schema?.unit || "counter",
    };
  }

  return {
    id: `${aggregate.groupType || "group"}-${key}`,
    label: key,
    type: aggregate.groupType,
    rank,
    sheetCount: aggregate.sheetCount,
    sheetIds: aggregate.sheetIds,
    sheets: (aggregate.sheets || []).map(buildSheetOutput),
    totalDurationMinutes: aggregate.totalDurationMinutes,
    continuationCount: aggregate.continuationCount,
    metrics,
    flags: [],
  };
}

function sortGroups(groups, template) {
  const config = TEMPLATE_CONFIG[template];
  const sortKey = config.sortBy;
  if (!sortKey) return groups;

  return [...groups].sort((left, right) => {
    const leftValue = left.metrics[sortKey]?.value ?? null;
    const rightValue = right.metrics[sortKey]?.value ?? null;
    if (leftValue === null && rightValue === null) return 0;
    if (leftValue === null) return 1;
    if (rightValue === null) return -1;
    return rightValue - leftValue;
  });
}

function calculateAverage(groups, metricKey) {
  const values = groups
    .map((g) => g.metrics[metricKey]?.value)
    .filter((v) => Number.isFinite(v));
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function detectAnomalies(groups, schemaMap) {
  const facts = [];

  for (const metricKey of Object.keys(schemaMap)) {
    const schema = schemaMap[metricKey];
    const sorted = [...groups]
      .map((g, index) => ({ group: g, value: g.metrics[metricKey]?.value, index }))
      .filter((item) => Number.isFinite(item.value))
      .sort((left, right) => right.value - left.value);

    if (sorted.length > 0) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[0].group.label,
        groupType: sorted[0].group.type,
        rank: 1,
        value: sorted[0].value,
      });
    }

    if (sorted.length > 1) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[sorted.length - 1].group.label,
        groupType: sorted[sorted.length - 1].group.type,
        rank: sorted.length,
        value: sorted[sorted.length - 1].value,
      });
    }

    const average = calculateAverage(groups, metricKey);
    if (average === null || sorted.length < 2) continue;

    for (const item of sorted) {
      const deviation = average === 0
        ? (item.value > 0 ? Infinity : 0)
        : (item.value - average) / average;

      if (Math.abs(deviation) >= 0.3) {
        facts.push({
          type: "anomaly",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0 ? "significantlyAboveAverage" : "significantlyBelowAverage",
        });
      } else if (Math.abs(deviation) >= 0.1) {
        facts.push({
          type: "deviation",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0 ? "aboveAverage" : "belowAverage",
        });
      }
    }
  }

  return facts;
}

function generateQuestions(groups, facts, audience) {
  const questions = [];

  if (audience === "boss") {
    const topNetRevenue = facts.find(
      (f) => f.type === "rank" && f.metric === "netRevenue" && f.rank === 1
    );
    if (topNetRevenue) {
      const group = groups.find((g) => g.label === topNetRevenue.group);
      const roi = group?.metrics?.netRevenueRoi?.value;
      questions.push(
        `${topNetRevenue.group} 净成交最高（¥${topNetRevenue.value}），净成交 ROI 为 ${roi ?? "未知"}，可重点关注其效率。`
      );
    }
  }

  if (audience === "operator") {
    const anomalies = facts.filter((f) => f.type === "anomaly");
    for (const a of anomalies) {
      questions.push(
        `${a.group} 的 ${a.metricLabel} 为 ${a.value}，比组内均值 ${Math.round(a.benchmark * 100) / 100} 偏离 ${a.deviation}，建议核实。`
      );
    }
    if (anomalies.length === 0) {
      questions.push("当前分组内没有显著异常指标，可关注排名变化趋势。");
    }
  }

  if (audience === "host") {
    // Host perspective requires hostName param to be meaningful
    questions.push("请结合具体主播名查看个人在组内的排名和关键指标差异。");
  }

  return questions;
}

function buildSummary(groups) {
  const summary = {};
  const additiveKeys = [
    "liveRevenue",
    "netRevenue",
    "qianchuanSpend",
    "dealPeople",
    "dealItems",
    "refundAmount",
    "cumulativeViewers",
    "exposureCount",
  ];

  for (const key of additiveKeys) {
    const value = groups.reduce((sum, g) => sum + (g.metrics[key]?.value || 0), 0);
    summary[key] = Number.isFinite(value) ? value : null;
  }

  // Derived summary metrics
  const totalNetRevenue = summary.netRevenue || 0;
  const totalSpend = summary.qianchuanSpend || 0;
  const totalLiveRevenue = summary.liveRevenue || 0;

  if (totalSpend > 0) {
    summary.netRevenueRoi = Math.round((totalNetRevenue / totalSpend) * 100) / 100;
    summary.paymentRoi = Math.round((totalLiveRevenue / totalSpend) * 100) / 100;
  }
  if (totalLiveRevenue > 0 && summary.refundAmount) {
    summary.returnRate = Math.round((summary.refundAmount / totalLiveRevenue) * 10000) / 100;
  }
  if (summary.cumulativeViewers > 0 && summary.dealPeople) {
    summary.viewConversionRate =
      Math.round((summary.dealPeople / summary.cumulativeViewers) * 10000) / 100;
  }
  if (summary.dealPeople > 0) {
    summary.gmvAverageOrderValue =
      Math.round((summary.liveRevenue / summary.dealPeople) * 100) / 100;
    summary.averageOrderValue =
      Math.round((summary.netRevenue / summary.dealPeople) * 100) / 100;
  }

  return summary;
}

function createLiveComparisonInterpretService({ repository, now = () => new Date() } = {}) {
  if (!repository) {
    throw new Error("live-comparison-interpret-service 需要 repository");
  }

  return {
    async interpret({ template, params = {}, audience = "operator", options = {} } = {}) {
      params = params || {};
      options = options || {};
      console.log("[interpret] request", { template, params, audience });
      if (!template || typeof template !== "string") {
        throw interpretError("缺少 template");
      }
      if (!TEMPLATE_CONFIG[template]) {
        throw interpretError(`template 无效: ${template}`);
      }
      if (!AUDIENCES.has(audience)) {
        throw interpretError("audience 必须是 boss/operator/host 之一");
      }

      const allSheets = await fetchSheets(repository, template, params);
      const excludedSheets = {
        pending: 0,
        needsReview: 0,
        notStarted: 0,
        processing: 0,
        other: 0,
      };

      for (const sheet of allSheets) {
        const status = String(getField(sheet, "status", "status") || "");
        if (status === "completed") continue;
        const camelStatus = snakeToCamel(status);
        if (camelStatus in excludedSheets) excludedSheets[camelStatus] += 1;
        else excludedSheets.other += 1;
      }

      const interpretableSheets = allSheets.filter(isInterpretableSheet);
      const filteredSheets = filterSheets(interpretableSheets, template, params);

      const distinctRooms = new Set(
        filteredSheets.map((sheet) => String(getField(sheet, "room_name", "roomName") || "").trim())
      );
      distinctRooms.delete("");
      const multiRoom =
        distinctRooms.size > 1 && !String(params.roomName || "").trim();

      const groupMap = new Map();
      for (const sheet of filteredSheets) {
        const key = groupKeyForTemplate(sheet, template, params, multiRoom);
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(sheet);
      }

      const groupType = groupTypeForTemplate(template);
      const aggregates = [];
      for (const [key, sheets] of groupMap) {
        const aggregate = aggregateGroup(sheets, template);
        aggregate.groupType = groupType;
        aggregate.label = key;
        aggregates.push(aggregate);
      }

      const schemaMap = buildMetricsSchema(getAllComparisonMetricKeys());
      let groups = aggregates.map((agg, index) =>
        buildGroupOutput(agg.label, agg, index + 1, schemaMap)
      );
      groups = sortGroups(groups, template);

      // Re-assign ranks after sorting
      groups.forEach((group, index) => {
        group.rank = index + 1;
      });

      const facts = detectAnomalies(groups, schemaMap);
      const questions = generateQuestions(groups, facts, audience);

      // Attach flags to groups based on facts
      for (const fact of facts) {
        const group = groups.find((g) => g.label === fact.group);
        if (!group) continue;
        if (fact.type === "rank" && fact.rank === 1) {
          group.flags.push(`highest${capitalize(fact.metric)}`);
        }
        if (fact.type === "rank" && fact.rank === groups.length) {
          group.flags.push(`lowest${capitalize(fact.metric)}`);
        }
        if (fact.type === "anomaly" || fact.type === "deviation") {
          group.flags.push(fact.direction);
        }
      }

      const summary =
        TEMPLATE_CONFIG[template].showTotalCard && groups.length > 0
          ? buildSummary(groups)
          : null;

      console.log("[interpret] success", {
        template,
        groupCount: groups.length,
        factCount: facts.length,
      });

      return {
        metadata: {
          template,
          params,
          audience,
          generatedAt: now().toISOString(),
          timezone: "Asia/Shanghai",
          metricSource: "final_metrics",
          metricSourceNote:
            "仅使用已确认数据单的 final_metrics；未确认场次已排除",
          groupCount: groups.length,
          totalSheets: allSheets.length,
          interpretableSheets: interpretableSheets.length,
          filteredSheets: filteredSheets.length,
          excludedSheets,
        },
        summary,
        groups,
        metricsSchema: schemaMap,
        insights: {
          facts,
          questions,
        },
        rawSheets: options.includeRawSheets
          ? filteredSheets.map((sheet) => ({
              id: Number(sheet.id),
              businessDate: normalizeSheetDate(getField(sheet, "business_date", "businessDate")),
              roomName: String(getField(sheet, "room_name", "roomName") || ""),
              hostName: String(getField(sheet, "host_name", "hostName") || ""),
              accountName: String(getField(sheet, "account_name", "accountName") || ""),
              startMinute: Number(getField(sheet, "start_minute", "startMinute")),
              endMinute: Number(getField(sheet, "end_minute", "endMinute")),
              metrics: getActiveMetrics(sheet),
              isContinuation: isContinuation(sheet),
            }))
          : undefined,
      };
    },
  };
}

function capitalize(str) {
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

function snakeToCamel(str) {
  return String(str).replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

module.exports = {
  createLiveComparisonInterpretService,
  TEMPLATE_CONFIG,
};
