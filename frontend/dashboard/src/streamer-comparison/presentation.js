import {
  METRIC_META,
  formatMetric,
  metricFieldsForSource,
  metricGroupsForSource,
} from "@/comparison/comparisonMetricSchema";
import { filterStreamersForRoomId } from "@/lib/streamers";

export function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function roomIdOf(room) {
  const value = Number(room?.slotIndex ?? room?.slot_index);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function selectedIdsFromSearch(search) {
  return [...new Set(
    String(search.get("streamerIds") || "")
      .split(",")
      .map(positiveInteger)
      .filter(Boolean)
  )].slice(0, 4);
}

export function comparisonMode(search) {
  return search.get("mode") === "self" ? "self" : "inter";
}

export function comparisonDimension(search) {
  return ["overview", "account", "session", "slot"].includes(search.get("dimension"))
    ? search.get("dimension")
    : "overview";
}

export function minuteLabel(value) {
  if (!Number.isFinite(Number(value))) return "--:--";
  const normalized = ((Number(value) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

export function timeRange(startMinute, endMinute) {
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}${Number(endMinute) >= 1440 ? " 次日" : ""}`;
}

export function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "--";
  return `${(value / 60).toFixed(value % 60 ? 1 : 0)} 小时`;
}

export function roomStreamerCandidates(streamers, room) {
  return room ? filterStreamersForRoomId(streamers, room) : [];
}

function candidateById(candidates) {
  return new Map(
    (candidates || [])
      .map((item) => [positiveInteger(item?.id), item])
      .filter(([id]) => id)
  );
}

function profileById(data) {
  return new Map(
    (data?.selectedProfiles || data?.roster || [])
      .map((item) => [positiveInteger(item?.streamerId), item])
      .filter(([id]) => id)
  );
}

export function selectionRows({ candidates, data, selectedIds }) {
  const candidatesById = candidateById(candidates);
  const profilesById = profileById(data);
  return (selectedIds || []).map((streamerId) => {
    const profile = profilesById.get(streamerId);
    const candidate = candidatesById.get(streamerId);
    if (profile) return { ...profile, noData: false };
    return {
      streamerId,
      name: candidate?.name || `主播 #${streamerId}`,
      sessionCount: 0,
      durationMinutes: 0,
      coverage: {},
      metrics: {},
      noData: true,
    };
  });
}

function signedMetricValue(value, kind, key) {
  const formatted = formatMetric({ value: Math.abs(value), kind }, key);
  return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatted}`;
}

function selfMetricValue(row, key, kind) {
  const current = row.metrics?.[key];
  const baseline = row.baselineMetrics?.[key];
  const comparison = row.comparisonMetrics?.[key];
  const currentText = Number.isFinite(current?.value) ? formatMetric(current, key) : row.sessionCount > 0 ? "待补录" : "无场次";
  const baselineText = Number.isFinite(baseline?.value) ? formatMetric(baseline, key) : row.baselineSessionCount > 0 ? "待补录" : "无场次";
  if (!Number.isFinite(current?.value) || !Number.isFinite(baseline?.value)) {
    return {
      type: "comparison",
      current: currentText,
      baseline: baselineText,
      delta: "不可计算",
      relative: "不可计算",
    };
  }
  if (!Number.isFinite(comparison?.delta)) {
    return {
      type: "comparison",
      current: currentText,
      baseline: baselineText,
      delta: "不可计算",
      relative: "不可计算",
    };
  }
  const absolute = kind === "percent"
    ? `${signedMetricValue(comparison.delta, "percent", key).replace("%", "")} 个百分点`
    : signedMetricValue(comparison.delta, kind, key);
  const relative = Number.isFinite(comparison.changeRate)
    ? signedMetricValue(comparison.changeRate, "percent", key)
    : "不可计算";
  return {
    type: "comparison",
    current: currentText,
    baseline: baselineText,
    delta: absolute,
    relative,
  };
}

function metricGroupLabel(source, key) {
  return metricGroupsForSource(source)
    .find((group) => group.fields.includes(key))?.label || "其他指标";
}

function metricColumn(source, key, mode = "inter") {
  const [label, kind, origin] = METRIC_META[key] || [key, "counter", ""];
  return {
    key,
    label,
    width: mode === "self" ? 252 : 150,
    comparisonLayout: mode === "self" ? "comparison" : undefined,
    group: metricGroupLabel(source, key),
    align: "right",
    title: `${label} · ${origin}`,
    sortValue: (row) => row.metrics?.[key]?.value ?? row.baselineMetrics?.[key]?.value,
    format: (_, row) => row.noData
      ? "当前范围无场次"
      : mode === "self"
        ? selfMetricValue(row, key, kind)
        : formatMetric(row.metrics?.[key], key),
    getCellClassName: (_, row) => row.noData
      ? "text-ed-warning text-xs"
      : "font-mono text-sm font-semibold",
    mono: false,
    kind,
  };
}

export function metricColumns(source, mode = "inter") {
  return metricFieldsForSource(source).map((key) => metricColumn(source, key, mode));
}

function chainLabel(chain = {}) {
  const names = (chain.hostSessions || [])
    .map((session) => session.hostName || "身份待确认")
    .filter(Boolean);
  const display = [...new Set(names)].join(" → ") || "直播链待确认";
  return `${display} · ${timeRange(chain.startMinute, chain.endMinute)}`;
}

function historyRows(history = []) {
  return history.map((item) => ({
    ...item,
    name: item.hostName || item.name,
    chainLabel: chainLabel(item.chain),
    sheetCount: item.evidenceSegments?.length || item.sourceSheetIds?.length || 0,
  }));
}

function rowFilter(rows, { key, label, getValue, getLabel, compare }) {
  const optionsByValue = new Map();
  for (const row of rows || []) {
    const value = getValue(row);
    if (value === null || value === undefined || value === "") continue;
    const normalized = String(value);
    if (!optionsByValue.has(normalized)) {
      optionsByValue.set(normalized, {
        value: normalized,
        label: String(getLabel(row, value) || normalized),
      });
    }
  }
  const options = [...optionsByValue.values()].sort(compare || ((left, right) =>
    left.label.localeCompare(right.label, "zh-CN")
  ));
  if (options.length < 2) return null;
  return { key, label, options, getValue };
}

function tableFilters(rows, { dimension, mode }) {
  const filters = [];
  const streamer = rowFilter(rows, {
    key: "streamer",
    label: "主播",
    getValue: (row) => row.streamerId,
    getLabel: (row, value) => row.name || `主播 #${value}`,
  });
  if (streamer) filters.push(streamer);

  if (dimension !== "overview") {
    const account = rowFilter(rows, {
      key: "account",
      label: "账号",
      getValue: (row) => row.accountKey || row.accountName,
      getLabel: (row) => row.accountName || "未标注账号",
    });
    if (account) filters.push(account);
  }

  if (mode === "self") {
    const period = rowFilter(rows, {
      key: "period",
      label: "比较周期",
      getValue: (row) => row.period,
      getLabel: (_row, value) => value === "baseline" ? "上一周期" : "当前范围",
      compare: (left, right) => (left.value === "current" ? -1 : 1) - (right.value === "current" ? -1 : 1),
    });
    if (period) filters.push(period);
  }

  if (dimension === "slot") {
    const slot = rowFilter(rows, {
      key: "slot",
      label: "开播时段",
      getValue: (row) => row.slotStartMinute,
      getLabel: (row) => row.slot,
      compare: (left, right) => Number(left.value) - Number(right.value),
    });
    if (slot) filters.push(slot);
  }

  if (dimension === "session") {
    const date = rowFilter(rows, {
      key: "businessDate",
      label: "日期",
      getValue: (row) => row.businessDate,
      getLabel: (_row, value) => value,
      compare: (left, right) => right.value.localeCompare(left.value),
    });
    if (date) filters.push(date);
  }

  return filters;
}

function identityColumn(mode) {
  if (mode !== "self") {
    return {
      key: "name",
      label: "主播",
      group: "比较范围",
      width: 136,
      fixed: true,
      fixedLocked: true,
      fixedOrder: 0,
    };
  }
  return {
    key: "comparisonContext",
    label: "主播 / 周期",
    group: "比较范围",
    width: 248,
    fixed: true,
    fixedLocked: true,
    fixedOrder: 0,
    truncate: false,
    sortable: false,
    format: (_, row) => ({
      type: "context",
      primary: row.name || `主播 #${row.streamerId}`,
      secondary: row.comparisonPeriodLabel || "当前范围 vs 上一周期",
    }),
  };
}

function pairedValue(current, baseline, format) {
  const currentText = current === null || current === undefined ? "无场次" : format(current);
  const baselineText = baseline === null || baseline === undefined ? "无场次" : format(baseline);
  return { type: "pair", current: currentText, baseline: baselineText };
}

function comparisonPeriodLabel(comparison) {
  const current = comparison?.currentRange;
  const baseline = comparison?.baselineRange;
  if (!current?.startDate || !current?.endDate || !baseline?.startDate || !baseline?.endDate) {
    return "当前范围 vs 上一周期";
  }
  return `${current.startDate}–${current.endDate} vs ${baseline.startDate}–${baseline.endDate}`;
}

function withComparisonPeriod(rows, mode, data) {
  if (mode !== "self") return rows;
  const label = comparisonPeriodLabel(data?.comparison);
  return (rows || []).map((row) => ({ ...row, comparisonPeriodLabel: label }));
}

function summaryColumns(mode, source) {
  const identity = identityColumn(mode);
  return [
    ...(identity ? [identity] : []),
    {
      key: "sessionCount",
      label: "历史场次",
      group: "比较范围",
      width: mode === "self" ? 198 : 104,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => row.noData
        ? "无场次"
        : mode === "self"
          ? pairedValue(value, row.baselineSessionCount, (count) => `${count} 场`)
          : `${value || 0} 场`,
    },
    {
      key: "durationMinutes",
      label: "直播时长",
      group: "比较范围",
      width: mode === "self" ? 210 : 112,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => row.noData
        ? "--"
        : mode === "self"
          ? pairedValue(value, row.baselineDurationMinutes, formatDuration)
          : formatDuration(value),
    },
    ...metricColumns(source, mode),
  ];
}

function alignmentLabel(value) {
  return {
    account_id: "账号 ID 对齐",
    fallback_room_name: "直播间 + 账号名对齐",
    identity_incomplete: "身份不完整，未强行对齐",
    identity_conflict: "身份冲突，未合并",
  }[value] || "待核对";
}

function accountColumns(mode, source) {
  const identity = identityColumn(mode);
  return [
    ...(identity ? [identity] : []),
    { key: "accountName", label: "账号", group: "比较范围", width: 150, fixed: true, fixedLocked: true, fixedOrder: 1 },
    ...(mode === "self" ? [{ key: "alignmentStatus", label: "账号对齐", group: "比较范围", width: 168, format: alignmentLabel }] : []),
    {
      key: "sessionCount",
      label: "历史场次",
      group: "比较范围",
      width: mode === "self" ? 198 : 104,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => mode === "self"
        ? pairedValue(value, row.baselineSessionCount, (count) => `${count} 场`)
        : `${value || 0} 场`,
    },
    {
      key: "durationMinutes",
      label: "直播时长",
      group: "比较范围",
      width: mode === "self" ? 210 : 112,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => mode === "self"
        ? pairedValue(value, row.baselineDurationMinutes, formatDuration)
        : formatDuration(value),
    },
    ...metricColumns(source, mode),
  ];
}

function slotColumns(mode, source) {
  const identity = identityColumn(mode);
  return [
    ...(identity ? [identity] : []),
    {
      key: "slot",
      label: "开播时段",
      group: "比较范围",
      width: 136,
      fixed: true,
      fixedLocked: true,
      fixedOrder: 1,
      sortValue: (row) => row.slotStartMinute,
    },
    {
      key: "sessionCount",
      label: "历史场次",
      group: "比较范围",
      width: mode === "self" ? 198 : 104,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => mode === "self"
        ? pairedValue(value, row.baselineSessionCount, (count) => `${count} 场`)
        : `${value || 0} 场`,
    },
    {
      key: "durationMinutes",
      label: "直播时长",
      group: "比较范围",
      width: mode === "self" ? 210 : 112,
      comparisonLayout: mode === "self" ? "pair" : undefined,
      align: "right",
      format: (value, row) => mode === "self"
        ? pairedValue(value, row.baselineDurationMinutes, formatDuration)
        : formatDuration(value),
    },
    ...metricColumns(source, mode),
  ];
}

export function streamerHistoryColumns(mode, source) {
  const identity = identityColumn(mode);
  return [
    ...(identity ? [identity] : []),
    ...(mode === "self" ? [{ key: "period", label: "比较周期", group: "场次证据", width: 112, fixed: true, fixedOrder: 1, format: (value) => value === "baseline" ? "上一周期" : "当前范围" }] : []),
    { key: "businessDate", label: "日期", group: "场次证据", width: 104, fixed: true, fixedLocked: true, fixedOrder: 2 },
    { key: "time", label: "时段", group: "场次证据", width: 136, fixed: true, fixedLocked: true, fixedOrder: 3, format: (_, row) => timeRange(row.startMinute, row.endMinute), sortValue: (row) => `${row.businessDate}:${row.startMinute}` },
    { key: "accountName", label: "账号", group: "场次证据", width: 112, fixed: true, fixedOrder: 4 },
    { key: "chainLabel", label: "完整直播链", group: "场次证据", width: 260, truncate: false },
    { key: "sheetCount", label: "数据单", group: "场次证据", width: 90, align: "right", format: (value) => `${value || 0} 张` },
    ...metricColumns(source),
  ];
}

export function comparisonTable({ mode, dimension, source, data, candidates, selectedIds }) {
  const currentOnly = mode === "current";
  const selected = withComparisonPeriod(
    selectionRows({ candidates, data, selectedIds }),
    mode,
    data
  );
  if (dimension === "overview") {
    const rows = selected;
    return {
      title: mode === "self" ? "个人总览" : currentOnly ? "当前范围表现" : "主播总览",
      description: mode === "self"
        ? "当前范围与紧邻的等长上一周期并列；所有差值均由服务端依据同口径数据返回。"
        : currentOnly
          ? "上一周期暂无已确认场次；以下只展示当前范围的效率与规模。"
          : "同一经营品、同一周期及所选账号范围内比较主播的效率与规模。",
      rows,
      columns: summaryColumns(mode, source),
      filters: tableFilters(rows, { dimension, mode }),
      defaultSort: { key: "sessionCount", direction: "desc" },
      tableId: `streamer-comparison.${mode}.overview.${source}`,
      emptyText: "请先选择主播并开始对比",
    };
  }
  if (dimension === "account") {
    const rows = withComparisonPeriod(data?.breakdowns?.accounts || [], mode, data);
    return {
      title: "按账号",
      description: mode === "self"
        ? "优先按账号 ID 对齐；身份不完整或冲突的账号不会强行合并。"
        : currentOnly
          ? "当前范围按账号拆分；上期缺失时不补造对比值。"
          : "按当前经营品与已应用账号范围拆分，不挪用品外数据。",
      rows,
      columns: accountColumns(mode, source),
      filters: tableFilters(rows, { dimension, mode }),
      defaultSort: { key: "sessionCount", direction: "desc" },
      tableId: `streamer-comparison.${mode}.account.${source}`,
      emptyText: "当前范围没有可用于账号比较的已确认场次",
    };
  }
  if (dimension === "slot") {
    const excluded = data?.breakdowns?.slotExcluded;
    const exclusionText = mode === "self"
      ? ` 当前范围排除 ${excluded?.current?.count || 0} 场，上一周期排除 ${excluded?.baseline?.count || 0} 场。`
      : currentOnly
        ? ` 当前范围排除 ${excluded?.current?.count || 0} 场缺少可靠开播时间的场次。`
        : ` 已排除 ${excluded?.count || 0} 场缺少可靠开播时间的场次。`;
    const rows = withComparisonPeriod((data?.breakdowns?.slots || []).map((item) => ({
      ...item,
      slot: timeRange(item.slotStartMinute, item.slotEndMinute),
    })), mode, data);
    return {
      title: "按时段",
      description: `按实际开播开始时间归属固定 2 小时时段；单场总指标不跨段拆分。${exclusionText}`,
      rows,
      columns: slotColumns(mode, source),
      filters: tableFilters(rows, { dimension, mode }),
      defaultSort: { key: "slot", direction: "asc" },
      tableId: `streamer-comparison.${mode}.slot.${source}`,
      emptyText: "当前范围没有可靠开播时段的已确认场次",
    };
  }
  const rows = withComparisonPeriod(
    currentOnly
      ? historyRows(data?.history).filter((item) => item.period === "current")
      : historyRows(data?.history),
    mode,
    data
  );
  return {
    title: "按场次",
    description: "每行是一条可追溯的已确认直播场次；点击进入对应数据单复核。",
    rows,
    columns: streamerHistoryColumns(mode, source),
    filters: tableFilters(rows, { dimension: "session", mode }),
    defaultSort: { key: "time", direction: "desc" },
    tableId: `streamer-comparison.${mode}.session.${source}`,
    emptyText: "当前范围没有已确认历史场次",
  };
}

export function historyTable({ mode, source, data }) {
  const currentOnly = mode === "current";
  const rows = withComparisonPeriod(
    currentOnly
      ? historyRows(data?.history).filter((item) => item.period === "current")
      : historyRows(data?.history),
    mode,
    data
  );
  return {
    rows,
    columns: streamerHistoryColumns(mode, source),
    filters: tableFilters(rows, { dimension: "session", mode }),
    defaultSort: { key: "time", direction: "desc" },
    tableId: `streamer-comparison.${mode}.history.${source}`,
  };
}
