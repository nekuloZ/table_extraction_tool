const {
  deriveMetrics,
  numericValue,
} = require("../domain/live-data-sheet-metrics");
const {
  isAdditiveMetric,
  buildMetricsSchema,
  getAllComparisonMetricKeys,
} = require("../domain/comparison-metric-schema");
const {
  AUDIENCES,
  TEMPLATE_CONFIG,
  isQianchuanTemplate,
} = require("./comparison/template-registry");
const {
  detectAnomalies,
  generateQuestions,
} = require("./comparison/insights");
const {
  buildSheetOutput,
  durationMinutes,
  getActiveMetrics,
  getField,
  isContinuation,
  isInterpretableSheet,
  joinLiveAndQianchuanSheets,
  normalizeSheetDate,
} = require("./comparison/sheet-metric-reader");
const {
  aggregateQianchuanGroup,
  buildQianchuanDailyTrends,
  buildQianchuanSummary,
} = require("./comparison/qianchuan-operator-metrics");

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

function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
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
  if (config.groupBy === "hostTimeSlot") {
    const hostName = String(getField(sheet, "host_name", "hostName") || "未填写").trim();
    const startMinute = Number(getField(sheet, "start_minute", "startMinute") ?? 0);
    const endMinute = Number(getField(sheet, "end_minute", "endMinute") ?? 0);
    const timeSlot = `${formatMinutes(startMinute)}-${formatMinutes(endMinute)}`;
    return `${hostName} · ${timeSlot}`;
  }
  return "默认分组";
}

function groupTypeForTemplate(template) {
  const config = TEMPLATE_CONFIG[template];
  if (config.groupBy === "hostName") return "host";
  if (config.groupBy === "accountName") return "account";
  if (config.groupBy === "weekLabel") return "week";
  if (config.groupBy === "hostTimeSlot") return "hostTimeSlot";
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

function buildAvailableAccountScope(sheets) {
  const accountNames = [];
  const accountNamesByRoom = new Map();
  const seenAccounts = new Set();

  for (const sheet of sheets) {
    const accountName = String(
      getField(sheet, "account_name", "accountName") || ""
    ).trim();
    const roomName = String(
      getField(sheet, "room_name", "roomName") || ""
    ).trim();
    if (!accountName) continue;

    if (!seenAccounts.has(accountName)) {
      seenAccounts.add(accountName);
      accountNames.push(accountName);
    }
    if (!roomName) continue;
    if (!accountNamesByRoom.has(roomName)) {
      accountNamesByRoom.set(roomName, []);
    }
    const roomAccounts = accountNamesByRoom.get(roomName);
    if (!roomAccounts.includes(accountName)) {
      roomAccounts.push(accountName);
    }
  }

  return {
    accountNames,
    accountNamesByRoom: Object.fromEntries(accountNamesByRoom),
  };
}

function aggregateGroup(sheets, template) {
  const sums = {};
  let totalDurationMinutes = 0;
  let latestOnlineViewers = null;
  let latestOnlineSortKey = -Infinity;

  for (const sheet of sheets) {
    totalDurationMinutes += durationMinutes(sheet);
    const metrics = getActiveMetrics(sheet);
    for (const [key, metric] of Object.entries(metrics)) {
      if (isAdditiveMetric(key)) {
        sums[key] = (sums[key] || 0) + numericValue(metric.value);
      }
    }
    const onlineViewers = numericValue(metrics.onlineViewers?.value);
    const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
    const dateTime = Date.parse(
      `${normalizeSheetDate(getField(sheet, "business_date", "businessDate"))}T00:00:00Z`
    );
    const sortKey =
      (Number.isFinite(dateTime) ? Math.floor(dateTime / 60_000) : 0) +
      (Number.isFinite(endMinute) ? endMinute : 0);
    if (Number.isFinite(onlineViewers) && sortKey >= latestOnlineSortKey) {
      latestOnlineViewers = onlineViewers;
      latestOnlineSortKey = sortKey;
    }
  }

  // Re-derive metrics from aggregated base values
  const base = Object.fromEntries(
    Object.entries(sums).map(([key, value]) => [key, { value }])
  );
  if (Number.isFinite(latestOnlineViewers)) {
    base.onlineViewers = { value: latestOnlineViewers };
  }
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

function latestOutputSheetMetric(groups, key) {
  let latestValue = null;
  let latestSortKey = -Infinity;

  for (const group of groups || []) {
    for (const sheet of group.sheets || []) {
      const value = numericValue(sheet.metrics?.[key]?.value);
      const dateTime = Date.parse(`${sheet.businessDate || ""}T00:00:00Z`);
      const sortKey =
        (Number.isFinite(dateTime) ? Math.floor(dateTime / 60_000) : 0) +
        (Number.isFinite(Number(sheet.endMinute)) ? Number(sheet.endMinute) : 0);
      if (Number.isFinite(value) && sortKey >= latestSortKey) {
        latestValue = value;
        latestSortKey = sortKey;
      }
    }
  }

  return latestValue;
}

function formatMetricValue(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (unit === "currency") return Math.round(value * 100) / 100;
  if (unit === "ratio") return Math.round(value * 10000) / 10000;
  if (unit === "multiple") return Math.round(value * 100) / 100;
  return Math.round(value);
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

  const sheets = (aggregate.sheets || []).map(buildSheetOutput);
  const roomNames = [...new Set(sheets.map((s) => s.roomName).filter(Boolean))];
  const accountNames = [...new Set(sheets.map((s) => s.accountName).filter(Boolean))];
  const startMinutes = sheets.map((s) => s.startMinute).filter(Number.isFinite);
  const endMinutes = sheets.map((s) => s.endMinute).filter(Number.isFinite);

  return {
    id: `${aggregate.groupType || "group"}-${key}`,
    label: key,
    type: aggregate.groupType,
    rank,
    sheetCount: aggregate.sheetCount,
    sheetIds: aggregate.sheetIds,
    sheets,
    roomName: roomNames[0] || "",
    roomNames,
    accountName: accountNames[0] || "",
    accountNames,
    startMinute: startMinutes.length ? Math.min(...startMinutes) : null,
    endMinute: endMinutes.length ? Math.max(...endMinutes) : null,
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

function buildSummary(groups, template) {
  const isQianchuan = isQianchuanTemplate(template);
  if (isQianchuan) return buildQianchuanSummary(groups);

  const summary = {};
  const additiveKeys = [
    "liveRevenue",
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

  // Derived summary metrics for legacy templates
  const totalSpend = summary.qianchuanSpend || 0;
  const totalLiveRevenue = summary.liveRevenue || 0;

  if (totalSpend > 0) {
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
  }
  summary.onlineViewers = latestOutputSheetMetric(groups, "onlineViewers");

  return summary;
}

function createLiveComparisonInterpretService({
  repository,
  liveRepository,
  qianchuanRepository,
  now = () => new Date(),
} = {}) {
  const liveDataRepository = liveRepository || repository;
  if (!liveDataRepository) {
    throw new Error("live-comparison-interpret-service 需要 liveRepository 或 repository");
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

      const isQianchuan = isQianchuanTemplate(template);
      const dataSource = isQianchuan ? "qianchuan_data_sheets" : "live_data_sheets";
      const requireQianchuanData = isQianchuan;
      if (isQianchuan && !qianchuanRepository) {
        throw interpretError("qianchuanOperator 模板需要 qianchuanRepository");
      }

      const allLiveSheets = await fetchSheets(liveDataRepository, template, params);
      let allSheets = allLiveSheets;
      if (isQianchuan) {
        const allQianchuanSheets = await fetchSheets(
          qianchuanRepository,
          template,
          params
        );
        allSheets = joinLiveAndQianchuanSheets(allLiveSheets, allQianchuanSheets);
      }
      if (requireQianchuanData) {
        allSheets = allSheets.filter((sheet) => sheet.hasQianchuanData === true);
      }
      const availableAccountScope = buildAvailableAccountScope(
        filterSheets(allSheets, template, params)
      );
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

      const interpretableSheets = isQianchuan
        ? allSheets.filter(
            (s) =>
              isInterpretableSheet(s, (sheet) => sheet.combinedMetrics || {})
          )
        : allSheets.filter((s) => isInterpretableSheet(s));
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
        const aggregate = isQianchuan
          ? aggregateQianchuanGroup(sheets)
          : aggregateGroup(sheets, template);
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
          ? buildSummary(groups, template)
          : null;

      const dailyTrends = isQianchuan
        ? buildQianchuanDailyTrends(filteredSheets)
        : undefined;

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
          dataSource,
          generatedAt: now().toISOString(),
          timezone: "Asia/Shanghai",
          metricSource: "final_metrics",
          metricSourceNote:
            isQianchuan
              ? "千川数据源：只展示 completed 千川数据单；指标只来自千川数据单 final_metrics"
              : "直播数据源：只使用 completed 直播数据单的 final_metrics；不要求存在千川数据单",
          requireQianchuanData,
          ...availableAccountScope,
          groupCount: groups.length,
          totalSheets: allSheets.length,
          interpretableSheets: interpretableSheets.length,
          filteredSheets: filteredSheets.length,
          excludedSheets,
        },
        summary,
        dailyTrends,
        groups,
        metricsSchema: schemaMap,
        insights: {
          facts,
          questions,
        },
        rawSheets: options.includeRawSheets
          ? filteredSheets.map((sheet) => ({
              id: Number(sheet.id),
              qianchuanSheetId: sheet.qianchuanSheetId ?? null,
              liveDataSheetId: sheet.liveDataSheetId ?? null,
              businessDate: normalizeSheetDate(getField(sheet, "business_date", "businessDate")),
              roomName: String(getField(sheet, "room_name", "roomName") || ""),
              hostName: String(getField(sheet, "host_name", "hostName") || ""),
              accountName: String(getField(sheet, "account_name", "accountName") || ""),
              startMinute: Number(getField(sheet, "start_minute", "startMinute")),
              endMinute: Number(getField(sheet, "end_minute", "endMinute")),
              metrics: isQianchuan
                ? sheet.combinedMetrics || {}
                : getActiveMetrics(sheet),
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
