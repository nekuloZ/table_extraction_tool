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
  averageOrderValue: { label: "客单价", kind: "currency", group: "performance" },
  returnRate: { label: "退货率", kind: "ratio", group: "performance" },
  exposureEntryRate: { label: "曝光进入率（次数）", kind: "ratio", group: "performance" },
  viewConversionRate: { label: "观看-成交率（人数）", kind: "ratio", group: "performance" },
  paymentRoi: { label: "整体支付 ROI", kind: "multiple", group: "performance" },
  netRevenueRoi: { label: "净成交 ROI", kind: "multiple", group: "performance" },
  hourlyExposure: { label: "每小时曝光", kind: "counter", group: "hourly" },
  hourlyViewers: { label: "每小时观看", kind: "counter", group: "hourly" },
  hourlyOrders: { label: "每小时订单", kind: "counter", group: "hourly" },
  hourlyOrderPeople: { label: "每小时订单人数", kind: "counter", group: "hourly" },
  hourlyGmv: { label: "每小时 GMV", kind: "currency", group: "hourly" },
  hourlyNetRevenue: { label: "每小时净成交", kind: "currency", group: "hourly" },
  hourlySpend: { label: "每小时消耗", kind: "currency", group: "hourly" },
};

const CHART_METRICS = [
  { key: "netRevenue+qianchuanSpend", label: "净成交 + 消耗", dual: true },
  { key: "liveRevenue", label: "GMV" },
  { key: "netRevenue", label: "净成交" },
  { key: "qianchuanSpend", label: "消耗" },
  { key: "netRevenueRoi", label: "净成交 ROI" },
  { key: "paymentRoi", label: "整体 ROI" },
  { key: "exposureEntryRate", label: "曝光进入率" },
  { key: "viewConversionRate", label: "观看-成交率" },
  { key: "averageOrderValue", label: "客单价" },
];

const TEMPLATES = [
  {
    id: "daily",
    name: "日报",
    params: [
      { id: "date", type: "date", label: "业务日期", required: true },
      { id: "roomName", type: "select", label: "直播间", required: true },
      { id: "accountName", type: "select", label: "账号", required: false },
    ],
    groupBy: "hostName",
    sortBy: "startMinute",
    showTotalCard: true,
  },
  {
    id: "hostRace",
    name: "主播赛道",
    params: [
      { id: "startDate", type: "date", label: "开始日期", required: true },
      { id: "endDate", type: "date", label: "结束日期", required: true },
      { id: "roomName", type: "select", label: "直播间", required: true },
      { id: "accountName", type: "select", label: "账号", required: false },
      { id: "timeSlot", type: "select", label: "时段", required: false, options: [
        { value: "", label: "全部时段" },
        { value: "morning", label: "上午（06-12）" },
        { value: "afternoon", label: "下午（12-18）" },
        { value: "evening", label: "晚上（18-24）" },
        { value: "night", label: "深夜（00-06）" },
      ] },
    ],
    groupBy: "hostName",
    sortBy: "netRevenueRoi",
    showTotalCard: false,
  },
  {
    id: "accountRace",
    name: "账号赛道",
    params: [
      { id: "startDate", type: "date", label: "开始日期", required: true },
      { id: "endDate", type: "date", label: "结束日期", required: true },
      { id: "hostName", type: "select", label: "主播", required: true },
      { id: "productName", type: "select", label: "产品", required: false },
    ],
    groupBy: "accountName",
    sortBy: "netRevenueRoi",
    showTotalCard: false,
  },
  {
    id: "weekOverWeek",
    name: "周环比",
    params: [
      { id: "date", type: "date", label: "本周日期", required: true },
      { id: "roomName", type: "select", label: "直播间", required: true },
      { id: "hostName", type: "select", label: "主播", required: true },
    ],
    groupBy: "weekLabel",
    sortBy: "startMinute",
    showTotalCard: false,
  },
];

const TIME_SLOT_RANGES = {
  morning: [360, 720],
  afternoon: [720, 1080],
  evening: [1080, 1440],
  night: [0, 360],
};

const state = {
  templateId: "daily",
  params: {},
  cache: {},
  loading: false,
  groups: [],
  totals: null,
  chartMetric: "netRevenue+qianchuanSpend",
};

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

function minuteToHour(minute) {
  return Math.floor((minute % 1440) / 60);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path) {
  const response = await fetch(path);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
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
    return `${number.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}%`;
  }
  if (kind === "multiple") {
    return number.toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return number.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

function activeMetrics(sheet) {
  return {
    ...(sheet.normalizedMetrics || {}),
    ...(sheet.calculatedMetrics || {}),
    ...(sheet.finalMetrics || {}),
  };
}

function numericValue(metric) {
  if (!metric || metric.value === null || metric.value === undefined) return null;
  const number = Number(metric.value);
  return Number.isFinite(number) ? number : null;
}

function metricValue(sheet, key) {
  const source = activeMetrics(sheet);
  return numericValue(source[key]);
}

function metricKind(key) {
  return (metricMeta[key] || {}).kind || "counter";
}

function init() {
  const template = getTemplate();
  state.params = buildDefaultParams(template);
  state.chartMetric = "netRevenue+qianchuanSpend";
  renderTemplateTabs();
  renderParamForm();
  renderChartMetricSelector();
  bindEvents();
  runComparison();
}

function getTemplate() {
  return TEMPLATES.find((t) => t.id === state.templateId) || TEMPLATES[0];
}

function buildDefaultParams(template) {
  const params = {};
  const today = shanghaiDate();
  for (const field of template.params) {
    if (field.type === "date") {
      params[field.id] = today;
    } else if (field.id === "endDate") {
      params[field.id] = today;
    } else if (field.id === "startDate") {
      params[field.id] = addDays(today, -6);
    } else {
      params[field.id] = "";
    }
  }
  return params;
}

function renderTemplateTabs() {
  const container = $("templateTabs");
  container.innerHTML = TEMPLATES.map(
    (template) => `
      <button
        type="button"
        class="template-tab ${template.id === state.templateId ? "is-active" : ""}"
        data-template="${template.id}"
        role="tab"
        aria-selected="${template.id === state.templateId}"
      >${escapeHtml(template.name)}</button>
    `
  ).join("");
}

function renderParamForm() {
  const container = $("paramForm");
  const template = getTemplate();
  container.innerHTML = template.params
    .map((field) => renderParamField(field, state.params[field.id]))
    .join("");

  for (const field of template.params) {
    const element = $(`param-${field.id}`);
    if (!element) continue;
    element.addEventListener("change", () => {
      state.params[field.id] = element.value;
      if (field.id === "date" || field.id === "startDate" || field.id === "endDate") {
        // 日期变化后重新拉取数据并刷新选项
        runComparison();
      } else {
        // 非日期参数变化仅重新计算
        computeAndRender();
      }
    });
  }
}

function renderParamField(field, value) {
  const inputId = `param-${field.id}`;
  if (field.type === "select") {
    const options = field.options || [];
    return `
      <label for="${inputId}">
        <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
        <select id="${inputId}" ${field.required ? "required" : ""}>
          ${!field.required ? `<option value="">全部${escapeHtml(field.label)}</option>` : ""}
          ${options
            .map(
              (option) =>
                `<option value="${escapeHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeHtml(option.label)}</option>`
            )
            .join("")}
        </select>
      </label>
    `;
  }
  return `
    <label for="${inputId}">
      <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
      <input id="${inputId}" type="date" value="${escapeHtml(value || "")}" ${field.required ? "required" : ""} />
    </label>
  `;
}

function renderChartMetricSelector() {
  const container = $("chartMetricSelector");
  container.innerHTML = CHART_METRICS.map(
    (metric) => `
      <button
        type="button"
        class="chart-metric-button ${metric.key === state.chartMetric ? "is-active" : ""}"
        data-metric="${metric.key}"
      >${escapeHtml(metric.label)}</button>
    `
  ).join("");
}

function bindEvents() {
  $("templateTabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-template]");
    if (!tab) return;
    state.templateId = tab.dataset.template;
    state.params = buildDefaultParams(getTemplate());
    state.chartMetric = "netRevenue+qianchuanSpend";
    renderTemplateTabs();
    renderParamForm();
    renderChartMetricSelector();
    runComparison();
  });

  $("chartMetricSelector").addEventListener("click", (event) => {
    const button = event.target.closest("[data-metric]");
    if (!button) return;
    state.chartMetric = button.dataset.metric;
    renderChartMetricSelector();
    renderChart();
  });

  $("refreshButton").addEventListener("click", () => {
    state.cache = {};
    runComparison();
  });
}

function showFeedback(message, mode = "info") {
  const target = $("pageFeedback");
  target.textContent = message;
  target.className = `schedule-feedback ${mode ? `is-${mode}` : ""}`;
  target.hidden = !message;
}

async function runComparison() {
  const template = getTemplate();
  const dates = resolveDates(template, state.params);
  if (!dates.length) {
    showFeedback("请选择有效日期", "error");
    return;
  }

  state.loading = true;
  showFeedback("正在读取数据…");
  try {
    const days = await fetchDays(dates);
    const allSheets = days.flatMap((day) => day.sheets || []);
    updateOptionLists(template, allSheets);
    computeAndRender();
    showFeedback("");
  } catch (error) {
    console.error(error);
    showFeedback(error.message || "读取数据失败", "error");
  } finally {
    state.loading = false;
  }
}

function resolveDates(template, params) {
  if (template.id === "daily" || template.id === "weekOverWeek") {
    const base = params.date;
    if (!base) return [];
    if (template.id === "weekOverWeek") {
      return [base, addDays(base, -7)];
    }
    return [base];
  }
  const start = params.startDate;
  const end = params.endDate;
  if (!start || !end) return [];
  if (start > end) return [];
  const dates = [];
  let current = start;
  let guard = 0;
  while (current <= end && guard < 31) {
    dates.push(current);
    current = addDays(current, 1);
    guard++;
  }
  return dates;
}

async function fetchDays(dates) {
  const results = [];
  for (const date of dates) {
    if (!state.cache[date]) {
      state.cache[date] = await api(`/api/live-data-sheets?date=${date}`);
    }
    results.push(state.cache[date]);
  }
  return results;
}

function updateOptionLists(template, sheets) {
  const populated = new Set();
  const values = {
    roomName: new Set(),
    hostName: new Set(),
    accountName: new Set(),
    productName: new Set(),
  };

  for (const sheet of sheets) {
    if (sheet.roomName) values.roomName.add(sheet.roomName);
    if (sheet.hostName) values.hostName.add(sheet.hostName);
    if (sheet.accountName) values.accountName.add(sheet.accountName);
    if (sheet.productName) values.productName.add(sheet.productName);
  }

  for (const field of template.params) {
    if (field.type !== "select" || field.options) continue;
    const select = $(`param-${field.id}`);
    if (!select) continue;
    const currentValue = state.params[field.id];
    const options = Array.from(values[field.id] || new Set()).sort((a, b) =>
      a.localeCompare(b, "zh-CN")
    );

    const placeholder = !field.required
      ? `<option value="">全部${escapeHtml(field.label)}</option>`
      : "";
    select.innerHTML =
      placeholder +
      options
        .map(
          (option) =>
            `<option value="${escapeHtml(option)}" ${option === currentValue ? "selected" : ""}>${escapeHtml(option)}</option>`
        )
        .join("");

    if (field.required && options.length > 0 && !options.includes(currentValue)) {
      state.params[field.id] = options[0];
    }
    populated.add(field.id);
  }

  // 更新页面摘要，提示可选范围
  const summary = $("pageSummary");
  const dateText = template.id === "daily" || template.id === "weekOverWeek"
    ? state.params.date
    : `${state.params.startDate} 至 ${state.params.endDate}`;
  summary.textContent = `${getTemplate().name} · ${dateText} · 共读取 ${sheets.length} 条数据单`;
}

function computeAndRender() {
  const template = getTemplate();
  const dates = resolveDates(template, state.params);
  const days = dates.map((date) => state.cache[date]).filter(Boolean);
  const allSheets = days.flatMap((day) => day.sheets || []);
  const filtered = filterSheets(allSheets, template, state.params);
  const groups = buildGroups(filtered, template);
  state.groups = groups;
  state.totals = template.showTotalCard ? buildTotals(filtered) : null;

  renderTotalCard();
  renderGroups();
  renderChart();
}

function filterSheets(sheets, template, params) {
  return sheets.filter((sheet) => {
    const metrics = activeMetrics(sheet);
    const hasData = Object.keys(metrics).length > 0;
    if (!hasData) return false;

    if (template.id === "daily") {
      if (params.roomName && sheet.roomName !== params.roomName) return false;
      if (params.accountName && sheet.accountName !== params.accountName) return false;
      return true;
    }

    if (template.id === "hostRace") {
      if (params.roomName && sheet.roomName !== params.roomName) return false;
      if (params.accountName && sheet.accountName !== params.accountName) return false;
      if (params.timeSlot) {
        const range = TIME_SLOT_RANGES[params.timeSlot];
        const hour = minuteToHour(sheet.startMinute);
        if (hour < range[0] / 60 || hour >= range[1] / 60) return false;
      }
      return true;
    }

    if (template.id === "accountRace") {
      if (params.hostName && sheet.hostName !== params.hostName) return false;
      if (params.productName && sheet.productName !== params.productName) return false;
      return true;
    }

    if (template.id === "weekOverWeek") {
      if (params.roomName && sheet.roomName !== params.roomName) return false;
      if (params.hostName && sheet.hostName !== params.hostName) return false;
      return true;
    }

    return true;
  });
}

function buildGroups(sheets, template) {
  const map = new Map();
  for (const sheet of sheets) {
    let key;
    let label;
    if (template.groupBy === "weekLabel") {
      const baseDate = state.params.date;
      const diff =
        (new Date(sheet.businessDate).getTime() - new Date(baseDate).getTime()) /
        (24 * 60 * 60 * 1000);
      const isCurrent = Math.abs(diff) < 3;
      key = isCurrent ? "current" : "previous";
      label = isCurrent ? "本周" : "上周";
    } else {
      key = sheet[template.groupBy] || "未填写";
      label = key;
    }
    if (!map.has(key)) {
      map.set(key, { key, label, sheets: [] });
    }
    map.get(key).sheets.push(sheet);
  }

  const groups = Array.from(map.values()).map((group) => ({
    ...group,
    ...aggregateGroup(group.sheets),
  }));

  if (template.sortBy) {
    const sortKey = template.sortBy;
    groups.sort((a, b) => {
      const aValue = a[sortKey] ?? -Infinity;
      const bValue = b[sortKey] ?? -Infinity;
      return bValue - aValue;
    });
  }
  return groups;
}

function aggregateGroup(sheets) {
  let liveRevenue = 0;
  let netRevenue = 0;
  let qianchuanSpend = 0;
  let dealPeople = 0;
  let dealItems = 0;
  let exposureCount = 0;
  let cumulativeViewers = 0;
  let refundAmount = 0;
  let durationHours = 0;

  for (const sheet of sheets) {
    liveRevenue += metricValue(sheet, "liveRevenue") || 0;
    netRevenue += metricValue(sheet, "netRevenue") || 0;
    qianchuanSpend += metricValue(sheet, "qianchuanSpend") || 0;
    dealPeople += metricValue(sheet, "dealPeople") || 0;
    dealItems += metricValue(sheet, "dealItems") || 0;
    exposureCount += metricValue(sheet, "exposureCount") || 0;
    cumulativeViewers += metricValue(sheet, "cumulativeViewers") || 0;
    refundAmount += metricValue(sheet, "refundAmount") || 0;
    durationHours += (sheet.endMinute - sheet.startMinute) / 60;
  }

  const paymentRoi = qianchuanSpend > 0 ? liveRevenue / qianchuanSpend : null;
  const netRevenueRoi = qianchuanSpend > 0 ? netRevenue / qianchuanSpend : null;
  const averageOrderValue = dealPeople > 0 ? netRevenue / dealPeople : null;
  const exposureEntryRate = exposureCount > 0 ? (cumulativeViewers / exposureCount) * 100 : null;
  const viewConversionRate = cumulativeViewers > 0 ? (dealPeople / cumulativeViewers) * 100 : null;
  const returnRate = liveRevenue > 0 ? (refundAmount / liveRevenue) * 100 : null;

  return {
    liveRevenue,
    netRevenue,
    qianchuanSpend,
    dealPeople,
    dealItems,
    exposureCount,
    cumulativeViewers,
    refundAmount,
    durationHours,
    paymentRoi,
    netRevenueRoi,
    averageOrderValue,
    exposureEntryRate,
    viewConversionRate,
    returnRate,
  };
}

function buildTotals(sheets) {
  const agg = aggregateGroup(sheets);
  return {
    ...agg,
    averageOrderValue: agg.dealPeople > 0 ? agg.netRevenue / agg.dealPeople : null,
  };
}

function renderTotalCard() {
  const section = $("totalCard");
  if (!state.totals) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  $("totalCardTitle").textContent = `${state.params.date} ${state.params.roomName || ""} 合计`;

  const metrics = [
    { key: "liveRevenue", label: "今日总 GMV" },
    { key: "netRevenue", label: "今日净成交" },
    { key: "qianchuanSpend", label: "今日消耗" },
    { key: "netRevenueRoi", label: "整体 ROI" },
    { key: "dealPeople", label: "总成交人数" },
    { key: "averageOrderValue", label: "平均客单价" },
    { key: "exposureEntryRate", label: "平均曝光进入率" },
    { key: "viewConversionRate", label: "平均观看-成交率" },
  ];

  $("totalMetrics").innerHTML = metrics
    .map(
      (metric) => `
        <div class="total-metric">
          <small>${escapeHtml(metric.label)}</small>
          <strong>${escapeHtml(formatMetric(state.totals[metric.key], metricKind(metric.key)))}</strong>
        </div>
      `
    )
    .join("");
}

function renderGroups() {
  $("groupCount").textContent = `${state.groups.length} 组`;
  const container = $("groupsContainer");
  if (!state.groups.length) {
    container.innerHTML = `<div class="empty-state">没有符合条件的数据，请调整参数后重试</div>`;
    return;
  }

  const avgRoi =
    state.groups.reduce((sum, group) => sum + (group.netRevenueRoi || 0), 0) /
      state.groups.length || 0;

  container.innerHTML = state.groups
    .map((group) => renderGroupCard(group, avgRoi))
    .join("");
}

function renderGroupCard(group, avgRoi) {
  const metrics = [
    { key: "netRevenue", label: "净成交" },
    { key: "qianchuanSpend", label: "消耗" },
    { key: "netRevenueRoi", label: "净成交 ROI" },
    { key: "paymentRoi", label: "整体 ROI" },
    { key: "exposureEntryRate", label: "曝光进入率" },
    { key: "viewConversionRate", label: "观看-成交率" },
    { key: "averageOrderValue", label: "客单价" },
    { key: "dealPeople", label: "成交人数" },
  ];

  return `
    <article class="comparison-group-card">
      <div class="group-card-header">
        <h3 class="group-card-title">${escapeHtml(group.label)}</h3>
        <span class="group-card-meta">${group.sheets.length} 场 · ${formatMetric(
          group.durationHours,
          "multiple"
        )} 小时</span>
      </div>
      <div class="group-metric-grid">
        ${metrics
          .map((metric) => {
            const value = group[metric.key];
            let extraClass = "";
            if (metric.key === "netRevenueRoi" && value !== null && avgRoi > 0) {
              const diff = (value - avgRoi) / avgRoi;
              if (diff > 0.1) extraClass = "good";
              else if (diff < -0.1) extraClass = "bad";
            }
            return `
              <div class="group-metric ${extraClass}">
                <small>${escapeHtml(metric.label)}</small>
                <strong>${escapeHtml(formatMetric(value, metricKind(metric.key)))}</strong>
              </div>
            `;
          })
          .join("")}
      </div>
    </article>
  `;
}

function renderChart() {
  const container = $("chartContainer");
  if (!state.groups.length) {
    container.innerHTML = `<div class="empty-state">暂无图表数据</div>`;
    return;
  }

  const metricKey = state.chartMetric;
  const dual = metricKey === "netRevenue+qianchuanSpend";
  const series = dual
    ? [
        { key: "netRevenue", label: "净成交", colorClass: "bar-chart-bar-primary" },
        { key: "qianchuanSpend", label: "消耗", colorClass: "bar-chart-bar-secondary" },
      ]
    : [{ key: metricKey, label: metricMeta[metricKey]?.label || metricKey, colorClass: "bar-chart-bar-primary" }];

  const kind = dual ? "currency" : metricKind(metricKey);
  const maxValue = Math.max(
    ...state.groups.flatMap((group) =>
      series.map((s) => Math.abs(group[s.key] || 0))
    ),
    1
  );

  const svgWidth = 640;
  const svgHeight = 320;
  const padding = { top: 20, right: 20, bottom: 60, left: 50 };
  const chartWidth = svgWidth - padding.left - padding.right;
  const chartHeight = svgHeight - padding.top - padding.bottom;
  const groupCount = state.groups.length;
  const groupWidth = chartWidth / groupCount;
  const barGap = 4;
  const seriesCount = series.length;
  const barWidth = (groupWidth - barGap * 2) / seriesCount;

  let bars = "";
  state.groups.forEach((group, groupIndex) => {
    const groupX = padding.left + groupIndex * groupWidth + barGap;
    series.forEach((s, seriesIndex) => {
      const value = group[s.key] || 0;
      const barHeight = (Math.abs(value) / maxValue) * chartHeight;
      const x = groupX + seriesIndex * barWidth;
      const y = padding.top + chartHeight - barHeight;
      bars += `
        <rect
          x="${x}" y="${y}" width="${barWidth - 1}" height="${barHeight}"
          class="${s.colorClass}"
          rx="2"
        />
      `;
    });
  });

  const gridLines = 5;
  let grid = "";
  for (let i = 0; i <= gridLines; i++) {
    const y = padding.top + (chartHeight / gridLines) * i;
    grid += `<line x1="${padding.left}" y1="${y}" x2="${svgWidth - padding.right}" y2="${y}" class="bar-chart-grid" />`;
  }

  let groupLabels = "";
  state.groups.forEach((group, index) => {
    const x = padding.left + index * groupWidth + groupWidth / 2;
    groupLabels += `<text x="${x}" y="${svgHeight - padding.bottom + 18}" class="bar-chart-group-label">${escapeHtml(group.label)}</text>`;
  });

  let axisLabels = "";
  for (let i = 0; i <= gridLines; i++) {
    const value = maxValue - (maxValue / gridLines) * i;
    const y = padding.top + (chartHeight / gridLines) * i + 4;
    axisLabels += `<text x="${padding.left - 8}" y="${y}" class="bar-chart-label" text-anchor="end">${escapeHtml(formatCompact(value, kind))}</text>`;
  }

  const legend = series
    .map(
      (s) => `
        <span class="bar-chart-legend-item">
          <span class="bar-chart-legend-swatch ${s.colorClass}"></span>
          ${escapeHtml(s.label)}
        </span>
      `
    )
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart" role="img" aria-label="指标条形对比图">
      ${grid}
      <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${svgWidth - padding.right}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      ${bars}
      ${axisLabels}
      ${groupLabels}
    </svg>
    <div class="bar-chart-legend">${legend}</div>
  `;
}

function formatCompact(value, kind) {
  if (!Number.isFinite(value)) return "—";
  if (kind === "currency") {
    if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}万`;
    return value.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
  }
  if (kind === "ratio" || kind === "multiple") {
    return value.toLocaleString("zh-CN", { maximumFractionDigits: 1 });
  }
  if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}万`;
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

init();
