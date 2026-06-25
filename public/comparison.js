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
  { key: "refundAmount", label: "退款金额" },
  { key: "returnRate", label: "退款率" },
  { key: "netRevenueRoi", label: "净成交 ROI" },
  { key: "paymentRoi", label: "整体 ROI" },
  { key: "exposureEntryRate", label: "曝光进入率" },
  { key: "viewConversionRate", label: "观看-成交率" },
  { key: "averageOrderValue", label: "客单价" },
];

const CUMULATIVE_METRICS = [
  { key: "liveRevenue", label: "GMV", dashed: false },
  { key: "qianchuanSpend", label: "消耗", dashed: true },
];

const RADAR_DIMENSIONS = [
  { key: "hourlyExposure", label: "流量能力" },
  { key: "viewConversionRate", label: "转化能力" },
  { key: "averageOrderValue", label: "变现能力" },
  { key: "netRevenueRoi", label: "投放效率" },
  { key: "durationHours", label: "续航时长" },
];

const CHART_COLORS = [
  "#1857d8",
  "#f1683a",
  "#13795b",
  "#b57509",
  "#5b6b7b",
  "#7c3aed",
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
    sortBy: "netRevenue",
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
  cumulativeMetric: "both",
  renderMode: false,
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

async function api(path, options = {}) {
  const response = await fetch(path, options);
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
  const url = new URL(location.href);
  state.renderMode = url.searchParams.get("share") === "true";
  if (state.renderMode) {
    document.body.classList.add("is-render-mode");
    applyRenderParams(url.searchParams);
  }

  const template = getTemplate();
  state.params = buildDefaultParams(template);
  if (state.renderMode) {
    applyRenderParams(url.searchParams);
  }
  state.chartMetric = "netRevenue+qianchuanSpend";
  state.cumulativeMetric = "both";
  renderTemplateTabs();
  renderParamForm();
  renderChartMetricSelector();
  renderCumulativeMetricSelector();
  applyLayoutClass();
  bindEvents();
  runComparison();
}

function applyRenderParams(params) {
  const templateId = params.get("template");
  if (templateId && TEMPLATES.some((t) => t.id === templateId)) {
    state.templateId = templateId;
  }
  const template = getTemplate();
  for (const field of template.params) {
    const value = params.get(field.id);
    if (value !== null) {
      state.params[field.id] = value;
    }
  }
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

function applyLayoutClass() {
  document
    .querySelector(".comparison-page")
    ?.classList.toggle("is-daily-layout", state.templateId === "daily");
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
      if (field.type === "date") {
        runComparison();
      } else {
        computeAndRender();
      }
    });
    if (field.type === "date") {
      attachDateStepper(field);
    }
  }
}

function attachDateStepper(field) {
  const input = $(`param-${field.id}`);
  if (!input) return;
  const wrapper = input.closest(".param-date-stepper");
  if (!wrapper) return;
  wrapper.querySelectorAll("[data-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const days = Number(button.dataset.step);
      input.value = addDays(input.value || shanghaiDate(), days);
      input.dispatchEvent(new Event("change"));
    });
  });
  const todayButton = wrapper.querySelector("[data-today]");
  if (todayButton) {
    todayButton.addEventListener("click", () => {
      input.value = shanghaiDate();
      input.dispatchEvent(new Event("change"));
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
  const todayButton = field.id === "date"
    ? `<button class="button button-secondary button-compact param-today-button" type="button" data-today="${field.id}">今天</button>`
    : "";
  return `
    <div class="param-date-stepper">
      <div class="date-stepper" data-field="${field.id}">
        <button class="quiet-icon-button" type="button" data-step="-1" aria-label="前一天">‹</button>
        <label class="live-date-control" for="${inputId}">
          <span>${escapeHtml(field.label)}${field.required ? " *" : ""}</span>
          <input id="${inputId}" type="date" value="${escapeHtml(value || "")}" ${field.required ? "required" : ""} />
        </label>
        <button class="quiet-icon-button" type="button" data-step="1" aria-label="后一天">›</button>
      </div>
      ${todayButton}
    </div>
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

function renderCumulativeMetricSelector() {
  const container = $("cumulativeMetricSelector");
  if (!container) return;
  const options = [
    { key: "both", label: "GMV + 消耗" },
    { key: "liveRevenue", label: "GMV" },
    { key: "qianchuanSpend", label: "消耗" },
  ];
  container.innerHTML = options.map(
    (option) => `
      <button
        type="button"
        class="chart-metric-button ${option.key === state.cumulativeMetric ? "is-active" : ""}"
        data-cumulative="${option.key}"
      >${escapeHtml(option.label)}</button>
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
    state.cumulativeMetric = "both";
    renderTemplateTabs();
    renderParamForm();
    renderChartMetricSelector();
    renderCumulativeMetricSelector();
    applyLayoutClass();
    runComparison();
  });

  $("chartMetricSelector").addEventListener("click", (event) => {
    const button = event.target.closest("[data-metric]");
    if (!button) return;
    state.chartMetric = button.dataset.metric;
    renderChartMetricSelector();
    renderChart();
  });

  const cumulativeSelector = $("cumulativeMetricSelector");
  if (cumulativeSelector) {
    cumulativeSelector.addEventListener("click", (event) => {
      const button = event.target.closest("[data-cumulative]");
      if (!button) return;
      state.cumulativeMetric = button.dataset.cumulative;
      renderCumulativeMetricSelector();
      renderCumulativeChart();
    });
  }

  $("refreshButton").addEventListener("click", () => {
    state.cache = {};
    runComparison();
  });

  const generateButton = $("generateImageButton");
  const sendButton = $("sendToFeishuButton");
  if (generateButton) {
    generateButton.addEventListener("click", () => shareComparison({ send: false }));
  }
  if (sendButton) {
    sendButton.addEventListener("click", () => shareComparison({ send: true }));
  }
}

function showFeedback(message, mode = "info") {
  const target = $("pageFeedback");
  target.textContent = message;
  target.className = `schedule-feedback ${mode ? `is-${mode}` : ""}`;
  target.hidden = !message;
}

function showShareResult(html) {
  const target = $("shareResult");
  target.innerHTML = html;
  target.hidden = !html;
}

async function shareComparison({ send }) {
  const chatId = ($("shareChatId")?.value || "").trim();
  if (send && !chatId) {
    showFeedback("请填写飞书 chat_id", "error");
    return;
  }

  showFeedback("正在生成日报图…");
  try {
    const payload = {
      template: state.templateId,
      params: { ...state.params },
      target: send ? { type: "feishu", chatId } : undefined,
    };
    const data = await api("/api/live-comparison/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (send) {
      showShareResult(`<span>✅ 已发送到飞书 chat_id：${escapeHtml(data.target.chatId)}</span>`);
      showFeedback("发送成功", "success");
    } else {
      showShareResult(`<a href="${escapeHtml(data.imageUrl)}" target="_blank">查看生成的日报图</a>`);
      showFeedback("日报图已生成", "success");
    }
  } catch (error) {
    console.error(error);
    showFeedback(error.message || "分享失败", "error");
  }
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
  }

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
  renderCumulativeChart();
  renderScatterChart();
  renderRadarChart();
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
  let hourlyExposureSum = 0;
  let hourlyExposureCount = 0;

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

    const he = metricValue(sheet, "hourlyExposure");
    if (he !== null) {
      hourlyExposureSum += he;
      hourlyExposureCount += 1;
    }
  }

  const paymentRoi = qianchuanSpend > 0 ? liveRevenue / qianchuanSpend : null;
  const netRevenueRoi = qianchuanSpend > 0 ? netRevenue / qianchuanSpend : null;
  const averageOrderValue = dealPeople > 0 ? netRevenue / dealPeople : null;
  const exposureEntryRate = exposureCount > 0 ? (cumulativeViewers / exposureCount) * 100 : null;
  const viewConversionRate = cumulativeViewers > 0 ? (dealPeople / cumulativeViewers) * 100 : null;
  const returnRate = liveRevenue > 0 ? (refundAmount / liveRevenue) * 100 : null;
  const hourlyExposure = hourlyExposureCount > 0 ? hourlyExposureSum / hourlyExposureCount : null;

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
    hourlyExposure,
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

  const primary = [
    { key: "liveRevenue", label: "今日总 GMV" },
    { key: "netRevenue", label: "今日净成交" },
    { key: "qianchuanSpend", label: "今日消耗" },
    { key: "netRevenueRoi", label: "整体 ROI" },
  ];

  const secondary = [
    { key: "returnRate", label: "退款率" },
    { key: "dealPeople", label: "总成交人数" },
    { key: "averageOrderValue", label: "平均客单价" },
  ];

  $("totalMetricsPrimary").innerHTML = primary
    .map(
      (metric) => `
        <div class="total-metric is-primary">
          <small>${escapeHtml(metric.label)}</small>
          <strong>${escapeHtml(formatMetric(state.totals[metric.key], metricKind(metric.key)))}</strong>
        </div>
      `
    )
    .join("");

  $("totalMetricsSecondary").innerHTML = secondary
    .map(
      (metric) => `
        <div class="total-metric is-secondary">
          <small>${escapeHtml(metric.label)}</small>
          <strong>${escapeHtml(formatMetric(state.totals[metric.key], metricKind(metric.key)))}</strong>
        </div>
      `
    )
    .join("");

  renderInsights();
}

function renderInsights() {
  const strip = $("insightStrip");
  const text = $("insightStripText");
  if (!strip || !text || !state.groups.length) {
    if (strip) strip.hidden = true;
    return;
  }

  const sortedByRevenue = [...state.groups].sort(
    (a, b) => (b.netRevenue || 0) - (a.netRevenue || 0)
  );
  const topRevenue = sortedByRevenue[0];

  const spendThreshold =
    state.groups.reduce((sum, g) => sum + (g.qianchuanSpend || 0), 0) /
    state.groups.length *
    0.3;
  const roiCandidates = state.groups.filter((g) => (g.qianchuanSpend || 0) >= spendThreshold);
  const topRoi = roiCandidates.length
    ? roiCandidates.sort((a, b) => (b.netRevenueRoi || 0) - (a.netRevenueRoi || 0))[0]
    : null;

  const avgReturnRate =
    state.groups.reduce((sum, g) => sum + (g.returnRate || 0), 0) / state.groups.length;
  const riskRefund = state.groups
    .filter((g) => (g.returnRate || 0) > 5 && (g.returnRate || 0) > avgReturnRate * 1.3)
    .sort((a, b) => (b.returnRate || 0) - (a.returnRate || 0))[0];

  const parts = [];
  if (topRevenue) {
    parts.push(
      `${escapeHtml(topRevenue.label)} 净成交最高 ${formatMetric(topRevenue.netRevenue, "currency")}`
    );
  }
  if (topRoi && topRoi.label !== topRevenue?.label) {
    parts.push(
      `${escapeHtml(topRoi.label)} ROI 最高 ${formatMetric(topRoi.netRevenueRoi, "multiple")}`
    );
  }
  if (riskRefund) {
    parts.push(
      `${escapeHtml(riskRefund.label)} 退款率 ${formatMetric(riskRefund.returnRate, "ratio")} 需关注`
    );
  }

  if (!parts.length) {
    strip.hidden = true;
    return;
  }
  text.innerHTML = parts.map((part) => `<span class="insight-item">${part}</span>`).join("");
  strip.hidden = false;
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
  const avgReturnRate =
    state.groups.reduce((sum, group) => sum + (group.returnRate || 0), 0) /
      state.groups.length || 0;

  container.innerHTML = state.groups
    .map((group, index) => renderGroupCard(group, index, avgRoi, avgReturnRate))
    .join("");
}

function renderGroupCard(group, rank, avgRoi, avgReturnRate) {
  const metrics = [
    { key: "netRevenue", label: "净成交" },
    { key: "qianchuanSpend", label: "消耗" },
    { key: "netRevenueRoi", label: "净成交 ROI" },
    { key: "returnRate", label: "退款率" },
    { key: "dealPeople", label: "成交人数" },
    { key: "averageOrderValue", label: "客单价" },
  ];

  const rankClass = rank === 0 ? "is-gold" : rank === 1 ? "is-silver" : rank === 2 ? "is-bronze" : "";

  return `
    <article class="comparison-group-card">
      <div class="group-card-header">
        <div class="group-card-title-wrap">
          <span class="group-card-rank ${rankClass}">${rank + 1}</span>
          <h3 class="group-card-title">${escapeHtml(group.label)}</h3>
        </div>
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
            if (metric.key === "returnRate" && value !== null && avgReturnRate > 0) {
              if (value > 5 && value > avgReturnRate * 1.3) extraClass = "bad";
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

function smoothPath(points) {
  if (points.length < 2) return "";
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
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
        { key: "netRevenue", label: "净成交", gradient: "url(#barPrimary)" },
        { key: "qianchuanSpend", label: "消耗", gradient: "url(#barSecondary)" },
      ]
    : [{ key: metricKey, label: metricMeta[metricKey]?.label || metricKey, gradient: "url(#barPrimary)" }];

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
  const barGap = 6;
  const seriesCount = series.length;
  const barWidth = (groupWidth - barGap * 2) / seriesCount;

  let bars = "";
  let valueLabels = "";
  state.groups.forEach((group, groupIndex) => {
    const groupX = padding.left + groupIndex * groupWidth + barGap;
    series.forEach((s, seriesIndex) => {
      const value = group[s.key] || 0;
      const barHeight = (Math.abs(value) / maxValue) * chartHeight;
      const x = groupX + seriesIndex * barWidth;
      const y = padding.top + chartHeight - barHeight;
      const delay = state.renderMode ? 0 : groupIndex * 60 + seriesIndex * 30;
      bars += `
        <rect
          class="bar-chart-bar"
          x="${x}" y="${y}" width="${Math.max(barWidth - 2, 2)}" height="${barHeight}"
          fill="${s.gradient}"
          rx="3"
          ry="3"
          style="animation-delay: ${delay}ms; ${state.renderMode ? 'animation: none;' : ''}"
        >
          <title>${escapeHtml(group.label)} · ${escapeHtml(s.label)}: ${escapeHtml(formatMetric(value, kind))}</title>
        </rect>
      `;
      if (barHeight > 14) {
        valueLabels += `
          <text
            x="${x + (barWidth - 2) / 2}"
            y="${y + 12}"
            class="bar-chart-value-label"
            text-anchor="middle"
          >${escapeHtml(formatCompact(value, kind))}</text>
        `;
      }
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
          <svg width="12" height="12" class="bar-chart-legend-swatch">
            <rect width="12" height="12" rx="3" fill="${s.gradient}" />
          </svg>
          ${escapeHtml(s.label)}
        </span>
      `
    )
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart" role="img" aria-label="指标条形对比图">
      <defs>
        <linearGradient id="barPrimary" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--color-primary)" />
          <stop offset="100%" stop-color="color-mix(in srgb, var(--color-primary) 65%, #1e3a8a)" />
        </linearGradient>
        <linearGradient id="barSecondary" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--color-accent)" />
          <stop offset="100%" stop-color="color-mix(in srgb, var(--color-accent) 65%, #9a3412)" />
        </linearGradient>
      </defs>
      ${grid}
      <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${svgWidth - padding.right}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      ${bars}
      ${valueLabels}
      ${axisLabels}
      ${groupLabels}
    </svg>
    <div class="bar-chart-legend">${legend}</div>
  `;
}

function renderCumulativeChart() {
  const container = $("cumulativeChartContainer");
  if (!state.groups.length) {
    container.innerHTML = `<div class="empty-state">暂无累计数据</div>`;
    return;
  }

  const metricKey = state.cumulativeMetric;
  const series = metricKey === "both"
    ? CUMULATIVE_METRICS
    : CUMULATIVE_METRICS.filter((m) => m.key === metricKey);

  const maxDuration = Math.max(
    ...state.groups.flatMap((group) =>
      group.sheets.map((sheet) => sheet.endMinute - sheet.startMinute)
    ),
    120
  );
  const maxMinutes = Math.min(Math.ceil(maxDuration / 10) * 10, 180);
  const minuteStep = 10;

  const groupSeries = state.groups.map((group, index) => ({
    label: group.label,
    color: CHART_COLORS[index % CHART_COLORS.length],
    points: series.map((s) => ({
      ...s,
      values: buildCumulativeSeries(group.sheets, s.key, maxMinutes, minuteStep),
    })),
  }));

  const allValues = groupSeries.flatMap((group) =>
    group.points.flatMap((point) => point.values)
  );
  const maxValue = Math.max(...allValues, 1);

  const valuesCount = Math.floor(maxMinutes / minuteStep) + 1;

  const svgWidth = 640;
  const svgHeight = 320;
  const padding = { top: 20, right: 20, bottom: 50, left: 60 };
  const chartWidth = svgWidth - padding.left - padding.right;
  const chartHeight = svgHeight - padding.top - padding.bottom;

  const xScale = (minute) => padding.left + (minute / maxMinutes) * chartWidth;
  const yScale = (value) => padding.top + chartHeight - (value / maxValue) * chartHeight;

  let grid = "";
  for (let i = 0; i <= 5; i++) {
    const y = padding.top + (chartHeight / 5) * i;
    grid += `<line x1="${padding.left}" y1="${y}" x2="${svgWidth - padding.right}" y2="${y}" class="bar-chart-grid" />`;
  }
  for (let minute = 0; minute <= maxMinutes; minute += 30) {
    const x = xScale(minute);
    grid += `<line x1="${x}" y1="${padding.top}" x2="${x}" y2="${padding.top + chartHeight}" class="bar-chart-grid" />`;
  }

  let areas = "";
  let paths = "";
  let dots = "";
  const allSeriesData = [];
  groupSeries.forEach((group) => {
    group.points.forEach((point) => {
      const coordinates = point.values.map((value, index) => ({
        x: xScale(index * minuteStep),
        y: yScale(value),
        value,
        minute: index * minuteStep,
      }));
      allSeriesData.push({ group, point, coordinates });
      const lineD = smoothPath(coordinates);
      const areaD = `${lineD} L ${coordinates[coordinates.length - 1].x} ${padding.top + chartHeight} L ${coordinates[0].x} ${padding.top + chartHeight} Z`;
      areas += `<path
        class="cumulative-area"
        d="${areaD}"
        fill="${group.color}"
        fill-opacity="0.12"
      />`;
      paths += `<path
        class="cumulative-path"
        d="${lineD}"
        stroke="${group.color}"
        stroke-width="2.5"
        ${point.dashed ? 'stroke-dasharray="6 4"' : ""}
      >
        <title>${escapeHtml(group.label)} · ${escapeHtml(point.label)}</title>
      </path>`;
      coordinates.forEach((coord, index) => {
        if (index % 3 !== 0) return;
        dots += `<circle
          cx="${coord.x}" cy="${coord.y}" r="3"
          fill="#fff"
          stroke="${group.color}"
          stroke-width="1.5"
        >
          <title>${escapeHtml(group.label)} · ${escapeHtml(point.label)} · ${coord.minute}′: ${escapeHtml(formatCompact(coord.value, "currency"))}</title>
        </circle>`;
      });
    });
  });

  const overlayRect = `<rect class="cumulative-overlay" x="${padding.left}" y="${padding.top}" width="${chartWidth}" height="${chartHeight}" fill="transparent" />`;

  let axisLabels = "";
  for (let i = 0; i <= 5; i++) {
    const value = maxValue - (maxValue / 5) * i;
    const y = padding.top + (chartHeight / 5) * i + 4;
    axisLabels += `<text x="${padding.left - 8}" y="${y}" class="bar-chart-label" text-anchor="end">${escapeHtml(formatCompact(value, "currency"))}</text>`;
  }
  for (let minute = 0; minute <= maxMinutes; minute += 30) {
    const x = xScale(minute);
    axisLabels += `<text x="${x}" y="${svgHeight - padding.bottom + 16}" class="bar-chart-label" text-anchor="middle">${minute}′</text>`;
  }

  const legend = groupSeries
    .map(
      (group) => `
        <span class="bar-chart-legend-item">
          <svg width="14" height="4" class="bar-chart-legend-swatch" style="display:inline-block">
            <line x1="0" y1="2" x2="14" y2="2" stroke="${group.color}" stroke-width="2" />
          </svg>
          ${escapeHtml(group.label)}
        </span>
      `
    )
    .join("");

  const lineStyleNote = `
    <span class="bar-chart-legend-item">
      <svg width="14" height="4" style="display:inline-block">
        <line x1="0" y1="2" x2="14" y2="2" stroke="var(--color-muted)" stroke-width="2" />
      </svg>
      GMV
    </span>
    <span class="bar-chart-legend-item">
      <svg width="14" height="4" style="display:inline-block">
        <line x1="0" y1="2" x2="14" y2="2" stroke="var(--color-muted)" stroke-width="2" stroke-dasharray="4 3" />
      </svg>
      消耗
    </span>
  `;

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart" role="img" aria-label="累计 GMV 消耗曲线">
      ${grid}
      <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${svgWidth - padding.right}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      ${areas}
      ${paths}
      ${dots}
      ${overlayRect}
      ${axisLabels}
    </svg>
    <div class="bar-chart-legend">${legend}${lineStyleNote}</div>
  `;

  const tooltip = document.createElement("div");
  tooltip.className = "chart-tooltip";
  container.appendChild(tooltip);

  const overlay = container.querySelector(".cumulative-overlay");
  if (overlay) {
    overlay.addEventListener("mousemove", (event) => {
      const svg = container.querySelector("svg");
      const rect = svg.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const ratio = Math.min(Math.max((mouseX - padding.left) / chartWidth, 0), 1);
      const index = Math.round(ratio * (valuesCount - 1));
      const minute = index * minuteStep;
      let html = `<div class="chart-tooltip-title">${minute}′</div>`;
      allSeriesData.forEach(({ group, point, coordinates }) => {
        const coord = coordinates[index];
        if (!coord) return;
        html += `
          <div class="chart-tooltip-row">
            <span><span class="chart-tooltip-dot" style="background:${group.color}"></span>${escapeHtml(group.label)} · ${escapeHtml(point.label)}</span>
            <span>${escapeHtml(formatCompact(coord.value, "currency"))}</span>
          </div>`;
      });
      tooltip.innerHTML = html;
      tooltip.classList.add("is-visible");
      const containerRect = container.getBoundingClientRect();
      const left = event.clientX - containerRect.left + 12;
      const top = event.clientY - containerRect.top + 12;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    });
    overlay.addEventListener("mouseleave", () => tooltip.classList.remove("is-visible"));
  }
}

function buildCumulativeSeries(sheets, key, maxMinutes, step) {
  const values = [];
  for (let minute = 0; minute <= maxMinutes; minute += step) {
    let sum = 0;
    for (const sheet of sheets) {
      const total = metricValue(sheet, key) || 0;
      const duration = sheet.endMinute - sheet.startMinute;
      if (duration <= 0) continue;
      const ratio = Math.min(minute / duration, 1);
      const eased = ratio * (2 - ratio);
      sum += total * eased;
    }
    values.push(sum);
  }
  return values;
}

function renderScatterChart() {
  const container = $("scatterChartContainer");
  if (!state.groups.length) {
    container.innerHTML = `<div class="empty-state">暂无散点数据</div>`;
    return;
  }

  const points = state.groups
    .map((group, index) => ({
      label: group.label,
      x: group.qianchuanSpend || 0,
      y: group.netRevenueRoi || 0,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }))
    .filter((point) => point.x > 0 || point.y > 0);

  if (!points.length) {
    container.innerHTML = `<div class="empty-state">暂无有效 ROI / 消耗数据</div>`;
    return;
  }

  const maxX = Math.max(...points.map((p) => p.x), 1);
  const maxY = Math.max(...points.map((p) => p.y), 1);
  const avgX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const avgY = points.reduce((sum, p) => sum + p.y, 0) / points.length;

  const svgWidth = 640;
  const svgHeight = 320;
  const padding = { top: 20, right: 20, bottom: 50, left: 50 };
  const chartWidth = svgWidth - padding.left - padding.right;
  const chartHeight = svgHeight - padding.top - padding.bottom;

  const xScale = (value) => padding.left + (value / maxX) * chartWidth;
  const yScale = (value) => padding.top + chartHeight - (value / maxY) * chartHeight;

  let grid = "";
  for (let i = 1; i < 5; i++) {
    const y = padding.top + (chartHeight / 5) * i;
    grid += `<line x1="${padding.left}" y1="${y}" x2="${svgWidth - padding.right}" y2="${y}" class="bar-chart-grid" />`;
  }
  for (let i = 1; i < 5; i++) {
    const x = padding.left + (chartWidth / 5) * i;
    grid += `<line x1="${x}" y1="${padding.top}" x2="${x}" y2="${padding.top + chartHeight}" class="bar-chart-grid" />`;
  }

  const avgXLine = xScale(avgX);
  const avgYLine = yScale(avgY);

  const quadrants = `
    <rect x="${padding.left}" y="${padding.top}" width="${avgXLine - padding.left}" height="${avgYLine - padding.top}" fill="var(--color-primary)" fill-opacity="0.04" />
    <rect x="${avgXLine}" y="${avgYLine}" width="${svgWidth - padding.right - avgXLine}" height="${padding.top + chartHeight - avgYLine}" fill="var(--color-accent)" fill-opacity="0.04" />
  `;

  const quadrantLabels = `
    <text x="${padding.left + 8}" y="${padding.top + 14}" class="quadrant-label">低耗高效</text>
    <text x="${svgWidth - padding.right - 8}" y="${padding.top + 14}" class="quadrant-label" text-anchor="end">高耗高效</text>
    <text x="${padding.left + 8}" y="${svgHeight - padding.bottom - 8}" class="quadrant-label">低耗低效</text>
    <text x="${svgWidth - padding.right - 8}" y="${svgHeight - padding.bottom - 8}" class="quadrant-label" text-anchor="end">高耗低效</text>
  `;

  const avgLabels = `
    <text x="${avgXLine + 4}" y="${svgHeight - padding.bottom - 6}" class="bar-chart-label" style="fill:var(--color-accent)">平均消耗</text>
    <text x="${padding.left + 4}" y="${avgYLine - 6}" class="bar-chart-label" style="fill:var(--color-primary)">平均 ROI</text>
  `;

  let dots = "";
  let labels = "";
  points.forEach((point) => {
    const x = xScale(point.x);
    const y = yScale(point.y);
    dots += `<g class="scatter-dot">
      <circle cx="${x}" cy="${y}" r="7" fill="${point.color}" stroke="#fff" stroke-width="2" />
      <circle cx="${x}" cy="${y}" r="3" fill="#fff" />
      <title>${escapeHtml(point.label)}: 消耗 ${escapeHtml(formatCompact(point.x, "currency"))}, ROI ${escapeHtml(formatCompact(point.y, "multiple"))}</title>
    </g>`;
    labels += `<text x="${x}" y="${y - 12}" class="bar-chart-group-label" text-anchor="middle">${escapeHtml(point.label)}</text>`;
  });

  let axisLabels = "";
  for (let i = 0; i <= 5; i++) {
    const value = maxY - (maxY / 5) * i;
    const y = padding.top + (chartHeight / 5) * i + 4;
    axisLabels += `<text x="${padding.left - 8}" y="${y}" class="bar-chart-label" text-anchor="end">${escapeHtml(formatCompact(value, "multiple"))}</text>`;
  }
  for (let i = 0; i <= 5; i++) {
    const value = (maxX / 5) * i;
    const x = padding.left + (chartWidth / 5) * i;
    axisLabels += `<text x="${x}" y="${svgHeight - padding.bottom + 16}" class="bar-chart-label" text-anchor="middle">${escapeHtml(formatCompact(value, "currency"))}</text>`;
  }

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart" role="img" aria-label="ROI vs 消耗散点图">
      ${quadrants}
      ${quadrantLabels}
      ${grid}
      <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      <line x1="${padding.left}" y1="${padding.top + chartHeight}" x2="${svgWidth - padding.right}" y2="${padding.top + chartHeight}" class="bar-chart-axis" />
      <line x1="${avgXLine}" y1="${padding.top}" x2="${avgXLine}" y2="${padding.top + chartHeight}" stroke="var(--color-accent)" stroke-width="1.5" stroke-dasharray="6 4" />
      <line x1="${padding.left}" y1="${avgYLine}" x2="${svgWidth - padding.right}" y2="${avgYLine}" stroke="var(--color-primary)" stroke-width="1.5" stroke-dasharray="6 4" />
      ${avgLabels}
      ${dots}
      ${labels}
      ${axisLabels}
    </svg>
    <div class="bar-chart-legend">
      <span class="bar-chart-legend-item"><svg width="14" height="4" style="display:inline-block"><line x1="0" y1="2" x2="14" y2="2" stroke="var(--color-accent)" stroke-width="2" stroke-dasharray="4 3" /></svg> 平均消耗</span>
      <span class="bar-chart-legend-item"><svg width="14" height="4" style="display:inline-block"><line x1="0" y1="2" x2="14" y2="2" stroke="var(--color-primary)" stroke-width="2" stroke-dasharray="4 3" /></svg> 平均 ROI</span>
    </div>
  `;
}

function donutSegment(cx, cy, outer, inner, startAngle, endAngle) {
  const x1 = cx + outer * Math.cos(startAngle);
  const y1 = cy + outer * Math.sin(startAngle);
  const x2 = cx + outer * Math.cos(endAngle);
  const y2 = cy + outer * Math.sin(endAngle);
  const x3 = cx + inner * Math.cos(endAngle);
  const y3 = cy + inner * Math.sin(endAngle);
  const x4 = cx + inner * Math.cos(startAngle);
  const y4 = cy + inner * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${x1} ${y1} A ${outer} ${outer} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${largeArc} 0 ${x4} ${y4} Z`;
}

function renderRadarChart() {
  const container = $("radarChartContainer");
  if (!state.groups.length) {
    container.innerHTML = `<div class="empty-state">暂无雷达数据</div>`;
    return;
  }

  const isDaily = state.templateId === "daily";
  $("radarChartTitle").textContent = isDaily
    ? "主播贡献与风险"
    : "综合能力画像";
  $("radarChartNote").textContent = isDaily
    ? "净成交占比 / 退款率排行"
    : "显示净成交 Top 5 组";

  if (isDaily) {
    renderDailyRadar(container);
  } else {
    renderAbilityRadar(container);
  }
}

function renderDailyRadar(container) {
  const groups = [...state.groups].sort(
    (a, b) => (b.netRevenue || 0) - (a.netRevenue || 0)
  );
  const totalNet = groups.reduce((sum, group) => sum + (group.netRevenue || 0), 0) || 1;
  const topGroups = groups.slice(0, 5);
  const othersValue = groups
    .slice(5)
    .reduce((sum, group) => sum + (group.netRevenue || 0), 0);

  const donutData = topGroups.map((group, index) => ({
    label: group.label,
    value: group.netRevenue || 0,
    color: CHART_COLORS[index % CHART_COLORS.length],
  }));
  if (othersValue > 0) {
    donutData.push({
      label: "其他",
      value: othersValue,
      color: "var(--color-muted)",
    });
  }

  const svgWidth = 640;
  const svgHeight = 320;
  const centerX = 170;
  const centerY = 160;
  const outerR = 110;
  const innerR = 64;

  let startAngle = -Math.PI / 2;
  let paths = "";
  donutData.forEach((slice) => {
    const angle = (slice.value / totalNet) * Math.PI * 2;
    const endAngle = startAngle + angle;
    paths += `<path
      d="${donutSegment(centerX, centerY, outerR, innerR, startAngle, endAngle)}"
      fill="${slice.color}"
      stroke="#fff"
      stroke-width="2"
    >
      <title>${escapeHtml(slice.label)}: ${escapeHtml(formatMetric(slice.value, "currency"))} (${escapeHtml(formatMetric((slice.value / totalNet) * 100, "ratio"))})</title>
    </path>`;
    startAngle = endAngle;
  });

  const centerText = `
    <text x="${centerX}" y="${centerY - 4}" text-anchor="middle" class="radar-center-label">净成交</text>
    <text x="${centerX}" y="${centerY + 18}" text-anchor="middle" class="radar-center-value">${escapeHtml(formatCompact(totalNet, "currency"))}</text>
  `;

  const refundGroups = groups
    .filter((group) => (group.returnRate || 0) > 0)
    .sort((a, b) => (b.returnRate || 0) - (a.returnRate || 0))
    .slice(0, 6);
  const maxRefund = Math.max(...refundGroups.map((group) => group.returnRate || 0), 1);

  const barAreaX = 330;
  const barAreaY = 52;
  const barAreaW = 240;
  const barH = 26;
  const barGap = 10;
  let bars = "";
  refundGroups.forEach((group, index) => {
    const y = barAreaY + index * (barH + barGap);
    const w = Math.max(((group.returnRate || 0) / maxRefund) * barAreaW, 2);
    const color =
      (group.returnRate || 0) > 15 ? "var(--color-danger)" : "var(--color-warning)";
    bars += `
      <text x="${barAreaX - 8}" y="${y + 16}" class="bar-chart-group-label" text-anchor="end">${escapeHtml(group.label)}</text>
      <rect x="${barAreaX}" y="${y + 4}" width="${w}" height="${barH - 8}" rx="4" fill="${color}" />
      <text x="${barAreaX + w + 6}" y="${y + 16}" class="bar-chart-label">${escapeHtml(formatMetric(group.returnRate, "ratio"))}</text>
    `;
  });

  const refundTitle = `
    <text x="${barAreaX}" y="${barAreaY - 14}" class="bar-chart-group-label" text-anchor="start">退款率排行</text>
  `;

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart" role="img" aria-label="主播贡献与风险">
      ${paths}
      ${centerText}
      ${refundTitle}
      ${bars}
    </svg>
  `;
}

function renderAbilityRadar(container) {
  const topGroups = [...state.groups]
    .sort((a, b) => (b.netRevenue || 0) - (a.netRevenue || 0))
    .slice(0, 5);

  const dimensionCount = RADAR_DIMENSIONS.length;
  const rawValues = {};
  for (const dimension of RADAR_DIMENSIONS) {
    const values = topGroups.map((group) => group[dimension.key] ?? 0);
    const max = Math.max(...values, 0.0001);
    rawValues[dimension.key] = { max };
  }

  const svgWidth = 420;
  const svgHeight = 360;
  const centerX = svgWidth / 2;
  const centerY = svgHeight / 2 - 10;
  const radius = 120;

  const angleFor = (index) => (Math.PI * 2 * index) / dimensionCount - Math.PI / 2;
  const pointFor = (index, value, max) => {
    const angle = angleFor(index);
    const distance = (value / max) * radius;
    return {
      x: centerX + Math.cos(angle) * distance,
      y: centerY + Math.sin(angle) * distance,
    };
  };

  let grid = "";
  for (let level = 1; level <= 4; level++) {
    const points = [];
    for (let i = 0; i < dimensionCount; i++) {
      const p = pointFor(i, level / 4, 1);
      points.push(`${p.x},${p.y}`);
    }
    grid += `<polygon class="radar-grid-level" points="${points.join(" ")}" />`;
  }

  for (let i = 0; i < dimensionCount; i++) {
    const p = pointFor(i, 1, 1);
    grid += `<line x1="${centerX}" y1="${centerY}" x2="${p.x}" y2="${p.y}" stroke="var(--color-border)" stroke-width="1" />`;
  }

  let axisLabels = "";
  for (let i = 0; i < dimensionCount; i++) {
    const angle = angleFor(i);
    const labelRadius = radius + 22;
    const x = centerX + Math.cos(angle) * labelRadius;
    const y = centerY + Math.sin(angle) * labelRadius;
    const anchor =
      Math.abs(Math.cos(angle)) < 0.1 ? "middle" : Math.cos(angle) > 0 ? "start" : "end";
    axisLabels += `<text x="${x}" y="${y + 4}" class="bar-chart-group-label" text-anchor="${anchor}">${escapeHtml(RADAR_DIMENSIONS[i].label)}</text>`;
  }

  let polygons = "";
  let vertexDots = "";
  topGroups.forEach((group, groupIndex) => {
    const color = CHART_COLORS[groupIndex % CHART_COLORS.length];
    const points = [];
    for (let i = 0; i < dimensionCount; i++) {
      const dimension = RADAR_DIMENSIONS[i];
      const value = group[dimension.key] ?? 0;
      const p = pointFor(i, value, rawValues[dimension.key].max);
      points.push(`${p.x},${p.y}`);
      vertexDots += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="#fff" stroke="${color}" stroke-width="1.5" />`;
    }
    polygons += `<polygon
      points="${points.join(" ")}"
      fill="${color}"
      fill-opacity="0.12"
      stroke="${color}"
      stroke-width="2"
      stroke-linejoin="round"
    >
      <title>${escapeHtml(group.label)}</title>
    </polygon>`;
  });

  const legend = topGroups
    .map(
      (group, index) => `
        <span class="bar-chart-legend-item">
          <span class="bar-chart-legend-swatch" style="background:${CHART_COLORS[index % CHART_COLORS.length]}"></span>
          ${escapeHtml(group.label)}
        </span>
      `
    )
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" class="bar-chart radar-chart" role="img" aria-label="综合能力雷达图">
      ${grid}
      ${polygons}
      ${vertexDots}
      ${axisLabels}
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
