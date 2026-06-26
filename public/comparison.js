const $ = (id) => document.getElementById(id);

const metricMeta = {
  liveRevenue: { label: "直播间成交金额", kind: "currency", group: "basic" },
  dealPeople: { label: "成交人数", kind: "counter", group: "basic" },
  dealItems: { label: "成交件数", kind: "counter", group: "basic" },
  cumulativeViewers: { label: "累计观看人数", kind: "counter", group: "basic" },
  exposureCount: { label: "曝光次数", kind: "counter", group: "basic" },
  refundAmount: { label: "退款金额", kind: "currency", group: "basic" },
  qianchuanSpend: { label: "千川消耗", kind: "currency", group: "basic" },
  netRevenue: { label: "净成交金额", kind: "currency", group: "basic" },
  revenuePerThousandViews: { label: "千次观看成交金额", kind: "currency", group: "performance" },
  gmvAverageOrderValue: { label: "GMV 客单价", kind: "currency", group: "performance" },
  averageOrderValue: { label: "净成交客单价", kind: "currency", group: "performance" },
  returnRate: { label: "退款率", kind: "ratio", group: "performance" },
  exposureEntryRate: { label: "曝光观看率（人数/次数）", kind: "ratio", group: "performance" },
  viewConversionRate: { label: "观看成交率（成交人数/累计观看）", kind: "ratio", group: "performance" },
  paymentRoi: { label: "支付 ROI（GMV/消耗）", kind: "multiple", group: "performance" },
  netRevenueRoi: { label: "净成交 ROI（净成交/消耗）", kind: "multiple", group: "performance" },
  hourlyExposure: { label: "每小时曝光", kind: "counter", group: "hourly" },
  hourlyViewers: { label: "每小时观看", kind: "counter", group: "hourly" },
  hourlyOrders: { label: "每小时订单", kind: "counter", group: "hourly" },
  hourlyOrderPeople: { label: "每小时订单人数", kind: "counter", group: "hourly" },
  hourlyGmv: { label: "每小时 GMV", kind: "currency", group: "hourly" },
  hourlyNetRevenue: { label: "每小时净成交", kind: "currency", group: "hourly" },
  hourlySpend: { label: "每小时消耗", kind: "currency", group: "hourly" },
  durationHours: { label: "直播时长", kind: "counter", group: "hourly" },
};

const ABILITY_DIMENSIONS = [
  { key: "hourlyExposure", label: "流量", kind: "counter", higherBetter: true, description: "曝光次数 / 直播时长" },
  { key: "viewConversionRate", label: "成交率", kind: "ratio", higherBetter: true, description: "成交人数 / 累计观看人数" },
  { key: "averageOrderValue", label: "客单", kind: "currency", higherBetter: true, description: "净成交金额 / 成交人数" },
  { key: "netRevenueRoi", label: "ROI", kind: "multiple", higherBetter: true, description: "净成交金额 / 千川消耗" },
  { key: "durationHours", label: "时长", kind: "counter", higherBetter: true, description: "直播时长（小时）" },
];

const SCATTER_QUADRANTS = [
  { key: "scale", label: "可放量", description: "高消耗 / 高 ROI", color: "#13795b" },
  { key: "potential", label: "潜力", description: "低消耗 / 高 ROI", color: "#b57509" },
  { key: "review", label: "复盘", description: "高消耗 / 低 ROI", color: "#b73a3a" },
  { key: "low", label: "观察", description: "低消耗 / 低 ROI", color: "#71807b" },
];

const CHART_COLORS = [
  "#1857d8",
  "#f1683a",
  "#13795b",
  "#b57509",
  "#5b6b7b",
  "#7c3aed",
];

const ROLES = [
  { id: "boss", label: "老板", description: "经营概览" },
  { id: "operator", label: "运营", description: "效率诊断" },
  { id: "host", label: "主播", description: "个人数据" },
];

const ROLE_FILTERS = {
  boss: [
    { id: "date", type: "date", label: "业务日期", required: true },
    { id: "roomName", type: "select", label: "直播间", required: false },
  ],
  operator: [
    { id: "startDate", type: "date", label: "开始日期", required: true },
    { id: "endDate", type: "date", label: "结束日期", required: true },
    { id: "roomName", type: "select", label: "直播间", required: false },
    { id: "hostName", type: "select", label: "主播", required: false },
  ],
  host: [
    { id: "hostName", type: "select", label: "主播", required: true },
    { id: "startDate", type: "date", label: "开始日期", required: true },
    { id: "endDate", type: "date", label: "结束日期", required: true },
    { id: "accountName", type: "select", label: "账号", required: false },
  ],
};

const state = {
  role: "boss",
  params: {
    boss: {},
    operator: {},
    host: {},
  },
  cache: {},
  loading: false,
  scheduleOptions: { rooms: [], streamers: [] },
  tableSort: { key: "netRevenue", direction: "desc" },
};

const chartInstances = new Map();

function shanghaiDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMetric(value, kind) {
  if (!Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  if (kind === "currency") {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: "CNY",
      minimumFractionDigits: Number.isInteger(number) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(number);
  }
  if (kind === "ratio") {
    return `${number.toFixed(2)}%`;
  }
  if (kind === "multiple") {
    return number.toFixed(2);
  }
  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 0,
  }).format(number);
}

function formatMetricValue(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const meta = metricMeta[unit === "ratio" ? "returnRate" : unit === "multiple" ? "netRevenueRoi" : unit === "currency" ? "netRevenue" : "dealPeople"];
  return formatMetric(value, meta?.kind || "counter");
}

function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function activeMetrics(sheet) {
  const sources = [
    sheet.final_metrics || sheet.finalMetrics || {},
    sheet.calculated_metrics || sheet.calculatedMetrics || {},
    sheet.normalized_metrics || sheet.normalizedMetrics || {},
    sheet.metrics || {},
  ];
  const result = {};
  for (const key of Object.keys(metricMeta)) {
    for (const source of sources) {
      const value = numericValue(source[key]?.value);
      if (value !== null) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}

function metricValue(metrics, key) {
  return numericValue(metrics?.[key]?.value);
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
}

async function loadScheduleOptions() {
  try {
    const [rooms, streamers] = await Promise.all([
      api("/api/schedules/rooms"),
      api("/api/schedules/streamers"),
    ]);
    state.scheduleOptions.rooms = (rooms || [])
      .map((item) => item.name)
      .filter(Boolean);
    state.scheduleOptions.streamers = (streamers || [])
      .map((item) => item.name)
      .filter(Boolean);
  } catch (error) {
    console.error("加载排班选项失败", error);
  }
}

async function fetchInterpret(template, params, audience) {
  return api("/api/live-comparison/interpret", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template,
      params,
      audience,
      options: { includeRawSheets: true },
    }),
  });
}

async function fetchSheetsByDate(date) {
  const payload = await api(`/api/live-data-sheets?date=${date}`);
  return payload?.sheets || [];
}

function adaptInterpretGroup(group) {
  const adapted = {
    key: group.id,
    label: group.label,
    rank: group.rank,
    type: group.type,
    flags: group.flags || [],
    sheets: group.sheets || [],
    durationHours: group.totalDurationMinutes ? group.totalDurationMinutes / 60 : 0,
    sheetCount: group.sheetCount,
  };
  for (const [key, metric] of Object.entries(group.metrics || {})) {
    adapted[key] = metric.value;
  }
  return adapted;
}

function getDefaultParams(role) {
  const today = shanghaiDate();
  if (role === "boss") {
    return { date: addDays(today, -1), roomName: "" };
  }
  return {
    startDate: addDays(today, -7),
    endDate: today,
    roomName: "",
    hostName: "",
    accountName: "",
  };
}

function buildRoleParams(role, raw) {
  const defaults = getDefaultParams(role);
  const params = {};
  for (const field of ROLE_FILTERS[role]) {
    const value = raw[field.id];
    if (value !== undefined && value !== null) {
      params[field.id] = String(value);
    } else {
      params[field.id] = defaults[field.id] ?? "";
    }
  }
  return params;
}

function cacheKey(role, params) {
  return `${role}:${JSON.stringify(params)}`;
}

function getCache(role, params) {
  return state.cache[cacheKey(role, params)];
}

function setCache(role, params, data) {
  state.cache[cacheKey(role, params)] = data;
}

function getRoleParams() {
  return state.params[state.role];
}

function setRoleParam(key, value) {
  state.params[state.role][key] = value;
}

// ---------- Rendering: common ----------

function showFeedback(message, mode = "info") {
  const target = $("pageFeedback");
  target.textContent = message;
  target.className = `schedule-feedback ${mode ? `is-${mode}` : ""}`;
  target.hidden = !message;
}

function setLoading(loading) {
  state.loading = loading;
  document.body.classList.toggle("is-loading", loading);
}

function renderSkeleton() {
  for (const id of [
    "roomBarChartContainer",
    "hostBarChartContainer",
    "bossFunnelChartContainer",
    "scatterChartContainer",
    "radarChartContainer",
    "operatorFunnelChartContainer",
    "accountBarChartContainer",
    "trendChartContainer",
  ]) {
    const container = $(id);
    if (container) container.innerHTML = `<div class="skeleton-chart-panel skeleton"></div>`;
  }
}

function disposeCharts() {
  for (const [id, chart] of chartInstances) {
    chart.dispose();
    chartInstances.delete(id);
  }
}

function getChart(containerId) {
  const container = $(containerId);
  if (!container) return null;
  if (chartInstances.has(containerId)) {
    return chartInstances.get(containerId);
  }
  const chart = echarts.init(container);
  chartInstances.set(containerId, chart);
  return chart;
}

function renderEmpty(containerId, text = "暂无数据") {
  const container = $(containerId);
  if (container) container.innerHTML = `<div class="empty-state">${escapeHtml(text)}</div>`;
}

// ---------- Tables ----------

function renderDataTable({ containerId, columns, rows, sortKey, sortDirection, onSort }) {
  const container = $(containerId);
  if (!container) return;
  if (!rows.length) {
    container.innerHTML = `<div class="empty-state">暂无数据</div>`;
    return;
  }

  const sortedRows = [...rows].sort((a, b) => {
    const av = a[sortKey];
    const bv = b[sortKey];
    if (!Number.isFinite(av) && !Number.isFinite(bv)) return 0;
    if (!Number.isFinite(av)) return 1;
    if (!Number.isFinite(bv)) return -1;
    return sortDirection === "asc" ? av - bv : bv - av;
  });

  const headerCells = columns
    .map((col) => {
      const isSorted = sortKey === col.key;
      const sortClass = isSorted
        ? (sortDirection === "asc" ? "is-sort-asc" : "is-sort-desc")
        : "";
      return `<th class="sortable ${sortClass}" data-key="${col.key}">${escapeHtml(col.label)}</th>`;
    })
    .join("");

  const bodyRows = sortedRows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const value = row[col.key];
          const formatted = col.format ? col.format(value) : escapeHtml(value ?? "—");
          const anomalyClass = col.anomaly && row[`${col.key}Anomaly`]
            ? `is-anomaly is-anomaly-${row[`${col.key}Anomaly`]}`
            : "";
          return `<td class="${anomalyClass}">${formatted}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  container.innerHTML = `
    <table class="data-table">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  `;

  container.querySelectorAll("th[data-key]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.key;
      if (onSort) {
        onSort(key);
      }
    });
  });
}

// ---------- Charts ----------

function renderFunnelChart(containerId, groups) {
  const chart = getChart(containerId);
  if (!chart) return;
  const totals = {
    exposureCount: 0,
    cumulativeViewers: 0,
    dealPeople: 0,
    netRevenue: 0,
  };
  for (const g of groups) {
    totals.exposureCount += Number(g.exposureCount) || 0;
    totals.cumulativeViewers += Number(g.cumulativeViewers) || 0;
    totals.dealPeople += Number(g.dealPeople) || 0;
    totals.netRevenue += Number(g.netRevenue) || 0;
  }
  if (!totals.exposureCount) {
    renderEmpty(containerId, "暂无转化数据");
    return;
  }
  const data = [
    { value: totals.exposureCount, name: "曝光次数" },
    { value: totals.cumulativeViewers, name: "累计观看" },
    { value: totals.dealPeople, name: "成交人数" },
    { value: totals.netRevenue, name: "净成交金额" },
  ];
  chart.setOption({
    color: CHART_COLORS,
    tooltip: { trigger: "item", formatter: "{b}: {c}" },
    series: [{
      type: "funnel",
      left: "10%",
      top: 20,
      bottom: 20,
      width: "80%",
      min: 0,
      max: totals.exposureCount,
      sort: "none",
      gap: 2,
      label: { show: true, position: "inside", formatter: "{b}\n{c}" },
      data,
    }],
  }, true);
}

function renderScatterChart(containerId, groups) {
  const chart = getChart(containerId);
  if (!chart) return;
  const data = groups
    .filter((g) => Number.isFinite(g.qianchuanSpend) && Number.isFinite(g.netRevenueRoi))
    .map((g) => ({
      name: g.label,
      value: [g.qianchuanSpend, g.netRevenueRoi, g.netRevenue],
    }));
  if (!data.length) {
    renderEmpty(containerId, "暂无散点数据");
    return;
  }
  const avgSpend = data.reduce((s, d) => s + d.value[0], 0) / data.length;
  const avgRoi = data.reduce((s, d) => s + d.value[1], 0) / data.length;
  chart.setOption({
    tooltip: {
      trigger: "item",
      formatter: (p) => {
        const [spend, roi, net] = p.value;
        return `${p.name}<br/>消耗: ${formatMetric(spend, "currency")}<br/>ROI: ${formatMetric(roi, "multiple")}<br/>净成交: ${formatMetric(net, "currency")}`;
      },
    },
    grid: { left: "10%", right: "10%", top: "15%", bottom: "15%" },
    xAxis: { type: "value", name: "消耗", axisLabel: { formatter: (v) => `¥${(v / 1000).toFixed(1)}k` } },
    yAxis: { type: "value", name: "净成交 ROI" },
    series: [{
      type: "scatter",
      symbolSize: (d) => Math.max(8, Math.sqrt(d[2]) / 30),
      data,
      markLine: {
        silent: true,
        data: [
          { xAxis: avgSpend, lineStyle: { type: "dashed" } },
          { yAxis: avgRoi, lineStyle: { type: "dashed" } },
        ],
      },
    }],
  }, true);
}

function renderRadarChart(containerId, groups) {
  const chart = getChart(containerId);
  if (!chart) return;
  const topGroups = [...groups]
    .filter((g) => Number.isFinite(g.netRevenue))
    .sort((a, b) => b.netRevenue - a.netRevenue)
    .slice(0, 5);
  if (!topGroups.length) {
    renderEmpty(containerId, "暂无能力矩阵数据");
    return;
  }
  const dimensionValues = {};
  for (const dim of ABILITY_DIMENSIONS) {
    dimensionValues[dim.key] = topGroups.map((g) => g[dim.key]).filter(Number.isFinite);
  }
  const maxValues = {};
  for (const dim of ABILITY_DIMENSIONS) {
    const values = dimensionValues[dim.key];
    maxValues[dim.key] = values.length ? Math.max(...values) : 1;
  }
  const indicator = ABILITY_DIMENSIONS.map((dim) => ({
    name: dim.label,
    max: maxValues[dim.key] || 1,
  }));
  const seriesData = topGroups.map((g, index) => {
    const values = ABILITY_DIMENSIONS.map((dim) => {
      const value = g[dim.key];
      if (!Number.isFinite(value)) return 0;
      const max = maxValues[dim.key] || 1;
      const score = max ? (value / max) * 100 : 0;
      return dim.higherBetter ? score : 100 - score;
    });
    return { value: values, name: g.label, itemStyle: { color: CHART_COLORS[index % CHART_COLORS.length] } };
  });
  chart.setOption({
    tooltip: { trigger: "item" },
    legend: { data: topGroups.map((g) => g.label), bottom: 0 },
    radar: { indicator },
    series: [{ type: "radar", data: seriesData }],
  }, true);
}

function renderBarChart(containerId, data, options = {}) {
  const chart = getChart(containerId);
  if (!chart) return;
  if (!data.length) {
    renderEmpty(containerId, options.emptyText || "暂无数据");
    return;
  }
  chart.setOption({
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params) => {
        const p = params[0];
        return `${p.name}<br/>${p.seriesName}: ${options.format ? options.format(p.value) : p.value}`;
      },
    },
    grid: { left: "3%", right: "4%", bottom: "15%", containLabel: true },
    xAxis: { type: "category", data: data.map((d) => d.label), axisLabel: { rotate: 30 } },
    yAxis: { type: "value", axisLabel: { formatter: options.yFormatter || "{value}" } },
    series: [{
      type: "bar",
      name: options.seriesName || "数值",
      data: data.map((d) => d.value),
      itemStyle: { color: options.color || CHART_COLORS[0] },
    }],
  }, true);
}

function renderLineChart(containerId, series, xAxisData, options = {}) {
  const chart = getChart(containerId);
  if (!chart) return;
  if (!xAxisData.length) {
    renderEmpty(containerId, options.emptyText || "暂无趋势数据");
    return;
  }
  const hasDualAxis = series.some((s) => s.yAxisIndex === 1);
  chart.setOption({
    tooltip: { trigger: "axis" },
    legend: { data: series.map((s) => s.name), bottom: 0 },
    grid: { left: "3%", right: hasDualAxis ? "8%" : "4%", bottom: "15%", containLabel: true },
    xAxis: { type: "category", boundaryGap: false, data: xAxisData },
    yAxis: hasDualAxis
      ? [
          { type: "value", name: options.leftAxisName || "", axisLabel: { formatter: options.leftFormatter || "{value}" } },
          { type: "value", name: options.rightAxisName || "", axisLabel: { formatter: options.rightFormatter || "{value}" } },
        ]
      : { type: "value" },
    series: series.map((s) => ({
      type: "line",
      name: s.name,
      data: s.data,
      smooth: true,
      yAxisIndex: s.yAxisIndex || 0,
    })),
  }, true);
}

function renderKpiCards(containerId, items) {
  const container = $(containerId);
  if (!container) return;
  container.innerHTML = items
    .map((item) => `
      <div class="total-metric">
        <small>${escapeHtml(item.label)}</small>
        <strong>${item.value}</strong>
        ${item.sub ? `<small>${item.sub}</small>` : ""}
      </div>
    `)
    .join("");
}

// ---------- Role: Boss ----------

function aggregateByRoom(rawSheets) {
  const map = new Map();
  for (const sheet of rawSheets || []) {
    const roomName = sheet.roomName || "未填写";
    const metrics = activeMetrics(sheet);
    const netRevenue = metricValue(metrics, "netRevenue");
    if (!Number.isFinite(netRevenue)) continue;
    const current = map.get(roomName) || 0;
    map.set(roomName, current + netRevenue);
  }
  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

function renderBossView(data) {
  $("bossView").hidden = false;
  $("operatorView").hidden = true;
  $("hostView").hidden = true;

  const groups = (data.groups || []).map(adaptInterpretGroup);
  const summary = data.summary || {};
  const params = getRoleParams();
  const dateText = params.date || "";
  const roomText = params.roomName || "全部直播间";

  $("totalCardTitle").textContent = `${dateText} ${roomText} 当日合计`;
  renderKpiCards("totalMetricsPrimary", [
    { label: "当日总 GMV", value: formatMetric(summary.liveRevenue, "currency") },
    { label: "当日净成交", value: formatMetric(summary.netRevenue, "currency") },
    { label: "当日消耗", value: formatMetric(summary.qianchuanSpend, "currency") },
    { label: "整体支付 ROI（GMV/消耗）", value: formatMetric(summary.paymentRoi, "multiple") },
  ]);
  renderKpiCards("totalMetricsSecondary", [
    { label: "净成交客单价（净成交/人数）", value: formatMetric(summary.averageOrderValue, "currency") },
    { label: "净成交 ROI（净成交/消耗）", value: formatMetric(summary.netRevenueRoi, "multiple") },
    { label: "退款率", value: formatMetric(summary.returnRate, "ratio") },
    { label: "总成交人数", value: formatMetric(summary.dealPeople, "counter") },
  ]);

  const roomData = aggregateByRoom(data.rawSheets || []);
  renderBarChart("roomBarChartContainer", roomData, {
    seriesName: "净成交",
    format: (v) => formatMetric(v, "currency"),
    yFormatter: (v) => `¥${(v / 1000).toFixed(1)}k`,
    emptyText: "暂无直播间数据",
  });

  const hostData = [...groups]
    .sort((a, b) => b.netRevenue - a.netRevenue)
    .map((g) => ({ label: g.label, value: g.netRevenue }));
  renderBarChart("hostBarChartContainer", hostData, {
    seriesName: "净成交",
    format: (v) => formatMetric(v, "currency"),
    yFormatter: (v) => `¥${(v / 1000).toFixed(1)}k`,
    color: CHART_COLORS[1],
    emptyText: "暂无主播数据",
  });

  renderFunnelChart("bossFunnelChartContainer", groups);

  $("bossGroupCount").textContent = `${groups.length} 组`;
  renderDataTable({
    containerId: "bossTableContainer",
    columns: [
      { key: "label", label: "主播" },
      { key: "netRevenue", label: "净成交", format: (v) => formatMetric(v, "currency") },
      { key: "netRevenueRoi", label: "净成交 ROI", format: (v) => formatMetric(v, "multiple") },
      { key: "returnRate", label: "退款率", format: (v) => formatMetric(v, "ratio") },
      { key: "dealPeople", label: "成交人数", format: (v) => formatMetric(v, "counter") },
      { key: "averageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
    ],
    rows: groups,
    sortKey: state.tableSort.key,
    sortDirection: state.tableSort.direction,
    onSort: (key) => {
      if (state.tableSort.key === key) {
        state.tableSort.direction = state.tableSort.direction === "asc" ? "desc" : "asc";
      } else {
        state.tableSort.key = key;
        state.tableSort.direction = "desc";
      }
      renderBossView(data);
    },
  });
}

// ---------- Role: Operator ----------

function renderOperatorView(data) {
  $("bossView").hidden = true;
  $("operatorView").hidden = false;
  $("hostView").hidden = true;

  const groups = (data.groups || []).map(adaptInterpretGroup);

  $("operatorGroupCount").textContent = `${groups.length} 组`;
  renderDataTable({
    containerId: "operatorTableContainer",
    columns: [
      { key: "label", label: "主播" },
      { key: "netRevenue", label: "净成交", format: (v) => formatMetric(v, "currency") },
      { key: "qianchuanSpend", label: "消耗", format: (v) => formatMetric(v, "currency") },
      { key: "netRevenueRoi", label: "净成交 ROI", format: (v) => formatMetric(v, "multiple") },
      { key: "returnRate", label: "退款率", format: (v) => formatMetric(v, "ratio") },
      { key: "revenuePerThousandViews", label: "千次观看成交", format: (v) => formatMetric(v, "currency") },
      { key: "exposureEntryRate", label: "曝光进入率", format: (v) => formatMetric(v, "ratio") },
      { key: "averageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
    ],
    rows: groups,
    sortKey: state.tableSort.key,
    sortDirection: state.tableSort.direction,
    onSort: (key) => {
      if (state.tableSort.key === key) {
        state.tableSort.direction = state.tableSort.direction === "asc" ? "desc" : "asc";
      } else {
        state.tableSort.key = key;
        state.tableSort.direction = "desc";
      }
      renderOperatorView(data);
    },
  });

  renderScatterChart("scatterChartContainer", groups);
  renderRadarChart("radarChartContainer", groups);
  renderFunnelChart("operatorFunnelChartContainer", groups);
}

// ---------- Role: Host ----------

function renderHostView(data) {
  $("bossView").hidden = true;
  $("operatorView").hidden = true;
  $("hostView").hidden = false;

  const accountGroups = (data.accountGroups || []).map(adaptInterpretGroup);
  const hostGroup = data.hostGroup ? adaptInterpretGroup(data.hostGroup) : null;
  const trend = data.trend || [];
  const sessions = data.sessions || [];

  const params = getRoleParams();
  $("hostKpiTitle").textContent = params.hostName || "—";

  const avg = data.peerAverage || {};
  renderKpiCards("hostKpiMetrics", [
    { label: "净成交", value: formatMetric(hostGroup?.netRevenue, "currency"), sub: `组均 ${formatMetric(avg.netRevenue, "currency")}` },
    { label: "净成交 ROI", value: formatMetric(hostGroup?.netRevenueRoi, "multiple"), sub: `组均 ${formatMetric(avg.netRevenueRoi, "multiple")}` },
    { label: "退款率", value: formatMetric(hostGroup?.returnRate, "ratio"), sub: `组均 ${formatMetric(avg.returnRate, "ratio")}` },
    { label: "客单价", value: formatMetric(hostGroup?.averageOrderValue, "currency"), sub: `组均 ${formatMetric(avg.averageOrderValue, "currency")}` },
  ]);

  const accountData = accountGroups.map((g) => ({ label: g.label, value: g.netRevenue }));
  renderBarChart("accountBarChartContainer", accountData, {
    seriesName: "净成交",
    format: (v) => formatMetric(v, "currency"),
    yFormatter: (v) => `¥${(v / 1000).toFixed(1)}k`,
    color: CHART_COLORS[2],
    emptyText: "暂无账号数据",
  });

  const dates = trend.map((t) => t.date);
  renderLineChart(
    "trendChartContainer",
    [
      { name: "净成交", data: trend.map((t) => t.netRevenue), yAxisIndex: 0 },
      { name: "ROI", data: trend.map((t) => t.netRevenueRoi), yAxisIndex: 1 },
      { name: "退款率", data: trend.map((t) => t.returnRate), yAxisIndex: 1 },
    ],
    dates,
    {
      emptyText: "暂无趋势数据",
      leftAxisName: "净成交",
      leftFormatter: (v) => `¥${(v / 1000).toFixed(1)}k`,
      rightAxisName: "倍数 / %",
      rightFormatter: (v) => v.toFixed(2),
    }
  );

  $("hostSessionCount").textContent = `${sessions.length} 场`;
  renderDataTable({
    containerId: "hostSessionContainer",
    columns: [
      { key: "businessDate", label: "日期" },
      { key: "roomName", label: "直播间" },
      { key: "accountName", label: "账号" },
      { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
      { key: "netRevenue", label: "净成交", format: (v) => formatMetric(v, "currency") },
      { key: "netRevenueRoi", label: "ROI", format: (v) => formatMetric(v, "multiple") },
      { key: "durationHours", label: "时长", format: (v) => `${Number(v || 0).toFixed(1)}h` },
    ],
    rows: sessions,
    sortKey: "businessDate",
    sortDirection: "desc",
    onSort: null,
  });
}

// ---------- Data fetching per role ----------

function buildBossParams(params) {
  const result = { date: params.date };
  if (params.roomName) result.roomName = params.roomName;
  return result;
}

function buildOperatorParams(params) {
  const result = { startDate: params.startDate, endDate: params.endDate };
  if (params.roomName) result.roomName = params.roomName;
  if (params.hostName) result.hostName = params.hostName;
  return result;
}

function buildHostParams(params, forAccount = false) {
  const result = { startDate: params.startDate, endDate: params.endDate };
  if (forAccount) {
    result.hostName = params.hostName;
    if (params.accountName) result.accountName = params.accountName;
  }
  return result;
}

function dateRange(start, end) {
  const dates = [];
  let current = start;
  while (current <= end) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

async function loadBossData() {
  const params = getRoleParams();
  const data = await fetchInterpret("daily", buildBossParams(params), "boss");
  return data;
}

async function loadOperatorData() {
  const params = getRoleParams();
  const data = await fetchInterpret("hostRace", buildOperatorParams(params), "operator");
  return data;
}

async function loadHostData() {
  const params = getRoleParams();
  const [accountData, hostData] = await Promise.all([
    fetchInterpret("accountRace", buildHostParams(params, true), "host"),
    fetchInterpret("hostRace", buildHostParams(params, false), "operator"),
  ]);

  const accountGroups = accountData.groups || [];
  const hostGroups = hostData.groups || [];

  // hostRace groups by host + room (label like "kimi · 水泵直播间"), aggregate all rooms for this host
  const hostRelatedGroups = hostGroups.filter((g) => g.label.startsWith(`${params.hostName} ·`));
  const hostGroup = (() => {
    if (!hostRelatedGroups.length) return null;
    const sum = (key) => hostRelatedGroups
      .map((g) => g.metrics?.[key]?.value)
      .filter(Number.isFinite)
      .reduce((a, b) => a + b, 0);
    const netRevenue = sum("netRevenue");
    const liveRevenue = sum("liveRevenue");
    const qianchuanSpend = sum("qianchuanSpend");
    const refundAmount = sum("refundAmount");
    const dealPeople = sum("dealPeople");
    return {
      metrics: {
        netRevenue: { value: netRevenue },
        liveRevenue: { value: liveRevenue },
        qianchuanSpend: { value: qianchuanSpend },
        refundAmount: { value: refundAmount },
        dealPeople: { value: dealPeople },
        netRevenueRoi: { value: qianchuanSpend ? netRevenue / qianchuanSpend : null },
        returnRate: { value: liveRevenue ? refundAmount / liveRevenue : null },
        averageOrderValue: { value: dealPeople ? netRevenue / dealPeople : null },
      },
    };
  })();

  // Peer average across all hosts (one row per host+room)
  const peerAverage = {};
  for (const key of ["netRevenue", "netRevenueRoi", "returnRate", "averageOrderValue"]) {
    const values = hostGroups
      .map((g) => g.metrics?.[key]?.value)
      .filter(Number.isFinite);
    peerAverage[key] = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  }

  // Trend: call daily for each date
  const dates = dateRange(params.startDate, params.endDate);
  const trendResults = await Promise.all(
    dates.map(async (date) => {
      try {
        const daily = await fetchInterpret("daily", { date, hostName: params.hostName }, "boss");
        const group = (daily.groups || []).find((g) => g.label === params.hostName);
        return {
          date,
          netRevenue: group?.metrics?.netRevenue?.value ?? null,
          netRevenueRoi: group?.metrics?.netRevenueRoi?.value ?? null,
          returnRate: group?.metrics?.returnRate?.value ?? null,
        };
      } catch (e) {
        return { date, netRevenue: null, netRevenueRoi: null, returnRate: null };
      }
    })
  );

  // Session details
  const sessionResults = await Promise.all(
    dates.map((date) => fetchSheetsByDate(date))
  );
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
        netRevenue: metricValue(metrics, "netRevenue"),
        netRevenueRoi: metricValue(metrics, "netRevenueRoi"),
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

async function runAnalysis() {
  const role = state.role;
  const params = getRoleParams();

  const required = ROLE_FILTERS[role].filter((f) => f.required).map((f) => f.id);
  for (const key of required) {
    if (!params[key]) {
      showFeedback(`请填写 ${ROLE_FILTERS[role].find((f) => f.id === key)?.label}`, "error");
      return;
    }
  }

  setLoading(true);
  showFeedback("正在读取数据…");
  renderSkeleton();

  try {
    let data;
    const cached = getCache(role, params);
    if (cached) {
      data = cached;
    } else {
      if (role === "boss") data = await loadBossData();
      else if (role === "operator") data = await loadOperatorData();
      else data = await loadHostData();
      setCache(role, params, data);
    }

    if (role === "boss") renderBossView(data);
    else if (role === "operator") renderOperatorView(data);
    else renderHostView(data);

    showFeedback("");
  } catch (error) {
    console.error(error);
    showFeedback(error.message || "读取数据失败", "error");
  } finally {
    setLoading(false);
  }
}

// ---------- UI builders ----------

function renderRoleTabs() {
  const container = $("roleTabs");
  container.innerHTML = ROLES.map(
    (role) => `
      <button
        type="button"
        class="role-tab ${role.id === state.role ? "is-active" : ""}"
        data-role="${role.id}"
        role="tab"
        aria-selected="${role.id === state.role}"
      >${escapeHtml(role.label)}</button>
    `
  ).join("");
}

function renderParamField(field, value) {
  if (field.type === "date") {
    return `
      <div class="param-field">
        <label for="param-${field.id}">${escapeHtml(field.label)}</label>
        <div class="date-field">
          <button type="button" class="date-stepper" data-field="${field.id}" data-dir="-1" aria-label="前一天">‹</button>
          <input type="date" id="param-${field.id}" value="${escapeHtml(value || "")}" required="${field.required}" />
          <button type="button" class="date-stepper" data-field="${field.id}" data-dir="1" aria-label="后一天">›</button>
        </div>
      </div>
    `;
  }
  if (field.type === "select") {
    const options = [];
    if (!field.required) {
      options.push({ value: "", label: `全部${field.label}` });
    }
    if (field.id === "roomName") {
      for (const name of state.scheduleOptions.rooms) {
        options.push({ value: name, label: name });
      }
    } else if (field.id === "hostName") {
      for (const name of state.scheduleOptions.streamers) {
        options.push({ value: name, label: name });
      }
    } else if (field.id === "accountName") {
      options.push(
        { value: "", label: "全部账号" },
        { value: "大号", label: "大号" },
        { value: "小号", label: "小号" }
      );
    }
    const optionHtml = options
      .map((opt) => `<option value="${escapeHtml(opt.value)}" ${opt.value === value ? "selected" : ""}>${escapeHtml(opt.label)}</option>`)
      .join("");
    return `
      <div class="param-field">
        <label for="param-${field.id}">${escapeHtml(field.label)}</label>
        <select id="param-${field.id}">${optionHtml}</select>
      </div>
    `;
  }
  return "";
}

function renderParamForm() {
  const container = $("paramForm");
  const fields = ROLE_FILTERS[state.role];
  const params = getRoleParams();

  for (const field of fields) {
    if (field.type !== "select" || !field.required || params[field.id]) continue;
    if (field.id === "hostName" && state.scheduleOptions.streamers.length) {
      params[field.id] = state.scheduleOptions.streamers[0];
    }
  }

  container.innerHTML = fields
    .map((field) => renderParamField(field, params[field.id]))
    .join("");

  for (const field of fields) {
    const element = $(`param-${field.id}`);
    if (!element) continue;
    element.addEventListener("change", () => {
      setRoleParam(field.id, element.value);
      runAnalysis();
    });
    if (field.type === "date") {
      const steppers = document.querySelectorAll(`[data-field="${field.id}"]`);
      steppers.forEach((btn) => {
        btn.addEventListener("click", () => {
          const dir = Number(btn.dataset.dir);
          const newValue = addDays(element.value, dir);
          element.value = newValue;
          setRoleParam(field.id, newValue);
          runAnalysis();
        });
      });
    }
  }
}

function bindEvents() {
  $("roleTabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-role]");
    if (!tab) return;
    state.role = tab.dataset.role;
    if (!state.params[state.role] || Object.keys(state.params[state.role]).length === 0) {
      state.params[state.role] = getDefaultParams(state.role);
    }
    disposeCharts();
    renderRoleTabs();
    renderParamForm();
    runAnalysis();
  });

  $("refreshButton").addEventListener("click", () => {
    state.cache = {};
    runAnalysis();
  });

  window.addEventListener("resize", () => {
    chartInstances.forEach((chart) => chart.resize());
  });
}

async function init() {
  const url = new URL(location.href);
  const roleParam = url.searchParams.get("role");
  if (roleParam && ROLES.some((r) => r.id === roleParam)) {
    state.role = roleParam;
  }
  state.params.boss = buildRoleParams("boss", url.searchParams);
  state.params.operator = buildRoleParams("operator", url.searchParams);
  state.params.host = buildRoleParams("host", url.searchParams);

  await loadScheduleOptions();
  renderRoleTabs();
  renderParamForm();
  bindEvents();
  runAnalysis();
}

init();
