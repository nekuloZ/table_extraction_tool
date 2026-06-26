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
};

const DEVIATION_MODES = [
  { key: "timeline", label: "节奏时间轴" },
  { key: "estimated", label: "估算曲线" },
];

const ABILITY_DIMENSIONS = [
  { key: "hourlyExposure", label: "流量", kind: "counter", higherBetter: true, description: "曝光次数 / 直播时长" },
  { key: "viewConversionRate", label: "成交率", kind: "ratio", higherBetter: true, description: "成交人数 / 累计观看人数" },
  { key: "averageOrderValue", label: "客单", kind: "currency", higherBetter: true, description: "净成交金额 / 成交人数" },
  { key: "netRevenueRoi", label: "ROI", kind: "multiple", higherBetter: true, description: "净成交金额 / 千川消耗" },
  { key: "returnRate", label: "退款", kind: "ratio", higherBetter: false, description: "退款金额 / GMV，越低越好" },
];

const SCATTER_QUADRANTS = [
  { key: "scale", label: "可放量", description: "高消耗 / 高 ROI", color: "#13795b" },
  { key: "potential", label: "潜力", description: "低消耗 / 高 ROI", color: "#b57509" },
  { key: "review", label: "复盘", description: "高消耗 / 低 ROI", color: "#b73a3a" },
  { key: "low", label: "观察", description: "低消耗 / 低 ROI", color: "#71807b" },
];


const ESTIMATED_CUMULATIVE_METRICS = [
  { key: "liveRevenue", label: "GMV", dashed: false },
  { key: "qianchuanSpend", label: "消耗", dashed: true },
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
      { id: "roomName", type: "select", label: "直播间", required: false },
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
      { id: "roomName", type: "select", label: "直播间", required: false },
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
      { id: "hostName", type: "select", label: "主播", required: false },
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
      { id: "roomName", type: "select", label: "直播间", required: false },
      { id: "hostName", type: "select", label: "主播", required: false },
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
  deviationMode: "timeline",
  renderMode: false,
  isMobile: false,
  tableSort: { key: "netRevenue", direction: "desc" },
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
  }

  const template = getTemplate();
  state.params = buildDefaultParams(template);
  applyRenderParams(url.searchParams);
  const requestedDeviationMode = url.searchParams.get("deviationMode");
  state.deviationMode = requestedDeviationMode === "hourly"
    ? "timeline"
    : requestedDeviationMode || "timeline";
  state.isMobile = window.innerWidth < 768;
  state.tableSort = getDefaultTableSort(state.templateId);
  renderTemplateTabs();
  renderParamForm();
  renderDeviationModeSelector();
  applyLayoutClass();
  bindEvents();
  window.addEventListener("resize", () => {
    chartInstances.forEach((chart) => chart.resize());
    const wasMobile = state.isMobile;
    state.isMobile = window.innerWidth < 768;
    if (wasMobile !== state.isMobile) {
      renderGroups();
    }
  });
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

function getDefaultTableSort(templateId) {
  const template = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];
  return { key: template.sortBy || "netRevenue", direction: "desc" };
}

function buildDefaultParams(template) {
  const params = {};
  const today = shanghaiDate();
  for (const field of template.params) {
    if (field.type === "date") {
      // 日报模板默认展示前一天数据
      params[field.id] = template.id === "daily" ? addDays(today, -1) : today;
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

function renderDeviationModeSelector() {
  const container = $("deviationMetricSelector");
  if (!container) return;
  container.innerHTML = DEVIATION_MODES.map(
    (option) => `
      <button
        type="button"
        class="chart-metric-button ${option.key === state.deviationMode ? "is-active" : ""}"
        data-deviation-mode="${option.key}"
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
    state.deviationMode = "timeline";
    state.tableSort = getDefaultTableSort(state.templateId);
    renderTemplateTabs();
    renderParamForm();
    renderDeviationModeSelector();
    applyLayoutClass();
    runComparison();
  });

  const deviationSelector = $("deviationMetricSelector");
  if (deviationSelector) {
    deviationSelector.addEventListener("click", (event) => {
      const button = event.target.closest("[data-deviation-mode]");
      if (!button) return;
      state.deviationMode = button.dataset.deviationMode;
      renderDeviationModeSelector();
      renderDeviationChart();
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

function renderSkeleton() {
  const cardContainer = $("groupsContainer");
  const tableContainer = $("dataTableContainer");
  if (!cardContainer || !tableContainer) return;

  cardContainer.hidden = false;
  tableContainer.hidden = true;

  const useTable = shouldRenderTable(state.templateId) && !state.isMobile;
  if (useTable) {
    const columns = getTableColumns(state.templateId);
    tableContainer.hidden = false;
    cardContainer.hidden = true;
    tableContainer.innerHTML = `
      <table class="data-table" role="table" aria-label="正在加载对比数据">
        <thead>
          <tr role="row">
            ${columns
              .map((column) => `<th role="columnheader">${escapeHtml(column.label)}</th>`)
              .join("")}
          </tr>
        </thead>
        <tbody>
          ${Array.from({ length: 6 })
            .map(
              () => `
                <tr role="row">
                  ${columns
                    .map(
                      () =>
                        `<td role="cell"><span class="skeleton skeleton-table-cell"></span></td>`
                    )
                    .join("")}
                </tr>
              `
            )
            .join("")}
        </tbody>
      </table>
    `;
    return;
  }

  cardContainer.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
        <article class="skeleton-card">
          <div class="skeleton-card-header">
            <span class="skeleton skeleton-card-title"></span>
            <span class="skeleton skeleton-card-meta"></span>
          </div>
          <div class="skeleton-metric-grid">
            ${Array.from({ length: 6 })
              .map(() => `<span class="skeleton skeleton-metric"></span>`)
              .join("")}
          </div>
        </article>
      `
    )
    .join("");

  for (const chartId of [
    "funnelChartContainer",
    "radarChartContainer",
    "scatterChartContainer",
    "deviationChartContainer",
  ]) {
    const container = $(chartId);
    if (container) container.innerHTML = `<div class="skeleton-chart-panel skeleton"></div>`;
  }
}

async function runComparison() {
  const template = getTemplate();
  const params = buildInterpretParams(template, state.params);
  if (!params) {
    showFeedback("请选择有效日期", "error");
    return;
  }

  state.loading = true;
  showFeedback("正在读取数据…");
  renderSkeleton();
  try {
    const data = await fetchInterpret(template.id, params);
    state.interpretData = data;
    updateOptionListsFromGroups(template, data.groups || []);
    computeAndRender();
    showFeedback("");
  } catch (error) {
    console.error(error);
    showFeedback(error.message || "读取数据失败", "error");
  } finally {
    state.loading = false;
  }
}

function buildInterpretParams(template, params) {
  const result = {};
  for (const field of template.params) {
    const value = params[field.id];
    if (field.required && !value) return null;
    if (value) result[field.id] = value;
  }
  return result;
}

function updateOptionListsFromGroups(template, groups) {
  const rawSheets = state.interpretData?.rawSheets || [];
  updateOptionLists(template, rawSheets);
}

async function fetchInterpret(template, params) {
  const audience = getAudienceForTemplate(template);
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

function getAudienceForTemplate(templateId) {
  if (templateId === "daily") return "boss";
  if (templateId === "hostRace") return "operator";
  if (templateId === "accountRace") return "boss";
  if (templateId === "weekOverWeek") return "host";
  return "operator";
}

function adaptInterpretGroup(group, metricsSchema) {
  const adapted = {
    key: group.id,
    label: group.label,
    rank: group.rank,
    type: group.type,
    flags: group.flags || [],
    sheets: (group.sheets || []).map((sheet) => adaptRawSheet(sheet)),
    durationHours: group.totalDurationMinutes ? group.totalDurationMinutes / 60 : 0,
    sheetCount: group.sheetCount,
  };

  for (const [key, metric] of Object.entries(group.metrics || {})) {
    adapted[key] = metric.value;
  }

  return adapted;
}

function adaptRawSheet(sheet) {
  return {
    id: sheet.id,
    businessDate: sheet.businessDate,
    roomName: sheet.roomName,
    hostName: sheet.hostName,
    accountName: sheet.accountName,
    startMinute: sheet.startMinute,
    endMinute: sheet.endMinute,
    finalMetrics: sheet.metrics || {},
  };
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

function computeAnomalyMap(groups) {
  const anomalies = buildAnomalies(groups);
  const map = new Map();
  for (const item of anomalies) {
    if (!map.has(item.group)) map.set(item.group, new Map());
    map.get(item.group).set(item.metric, item.severity);
  }
  return map;
}

function getAnomalySeverity(groupLabel, metricLabel) {
  return state.anomalyMap?.get(groupLabel)?.get(metricLabel) || null;
}

function computeAndRender() {
  const template = getTemplate();
  const data = state.interpretData;
  if (!data) return;

  const metricsSchema = data.metricsSchema || {};
  state.groups = (data.groups || []).map((group) =>
    adaptInterpretGroup(group, metricsSchema)
  );
  state.totals = data.summary || null;
  state.insights = data.insights || { facts: [], questions: [] };
  state.anomalyMap = computeAnomalyMap(state.groups);

  renderTotalCard();
  renderGroups();
  renderFunnelChart();
  renderRadarChart();
  renderScatterChart();
  renderDeviationChart();

  const anomalySection = $("anomalySection");
  if (anomalySection) anomalySection.hidden = true;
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
  const gmvAverageOrderValue = dealPeople > 0 ? liveRevenue / dealPeople : null;
  const averageOrderValue = dealPeople > 0 ? netRevenue / dealPeople : null;
  const exposureEntryRate = exposureCount > 0 ? (cumulativeViewers / exposureCount) * 100 : null;
  const viewConversionRate = cumulativeViewers > 0 ? (dealPeople / cumulativeViewers) * 100 : null;
  const returnRate = liveRevenue > 0 ? (refundAmount / liveRevenue) * 100 : null;
  const hourlyExposure = durationHours > 0 ? exposureCount / durationHours : null;
  const hourlyGmv = durationHours > 0 ? liveRevenue / durationHours : null;
  const hourlyNetRevenue = durationHours > 0 ? netRevenue / durationHours : null;
  const hourlySpend = durationHours > 0 ? qianchuanSpend / durationHours : null;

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
    gmvAverageOrderValue,
    averageOrderValue,
    exposureEntryRate,
    viewConversionRate,
    returnRate,
    hourlyExposure,
    hourlyGmv,
    hourlyNetRevenue,
    hourlySpend,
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
  $("totalCardTitle").textContent = `${state.params.date} ${state.params.roomName || ""} 当日合计`;

  const primary = [
    { key: "liveRevenue", label: "当日总 GMV" },
    { key: "netRevenue", label: "当日净成交" },
    { key: "qianchuanSpend", label: "当日消耗" },
    { key: "paymentRoi", label: "整体支付 ROI（GMV/消耗）" },
  ];

  const secondary = [
    { key: "netRevenueRoi", label: "净成交 ROI" },
    { key: "returnRate", label: "退款率" },
    { key: "dealPeople", label: "总成交人数" },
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

  const gmvAov = state.totals.gmvAverageOrderValue;
  const netAov = state.totals.averageOrderValue;
  const aovDiff = Number.isFinite(gmvAov) && Number.isFinite(netAov) ? gmvAov - netAov : null;

  $("totalMetricsSecondary").innerHTML = `
    <div class="total-metric is-secondary aov-comparison">
      <small>客单价</small>
      <div class="aov-main">
        <strong>${escapeHtml(formatMetric(gmvAov, "currency"))}</strong>
        <span class="aov-kind">GMV</span>
      </div>
      <div class="aov-detail">
        <span>净成交 ${escapeHtml(formatMetric(netAov, "currency"))}</span>
        <span class="aov-diff">差 ${escapeHtml(formatMetric(aovDiff, "currency"))}</span>
      </div>
    </div>
    ${secondary
      .map(
        (metric) => `
          <div class="total-metric is-secondary">
            <small>${escapeHtml(metric.label)}</small>
            <strong>${escapeHtml(formatMetric(state.totals[metric.key], metricKind(metric.key)))}</strong>
          </div>
        `
      )
      .join("")}
  `;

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
      `${escapeHtml(topRoi.label)} 净成交 ROI 最高 ${formatMetric(topRoi.netRevenueRoi, "multiple")}`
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

function shouldRenderTable(templateId) {
  return templateId === "hostRace" || templateId === "accountRace";
}

function renderGroups() {
  $("groupCount").textContent = `${state.groups.length} 组`;
  const resultsTitle = $("resultsTitle");
  if (resultsTitle) {
    const titleMap = {
      daily: "主播排名",
      hostRace: "主播明细",
      accountRace: "账号明细",
      weekOverWeek: "周环比",
    };
    resultsTitle.textContent = titleMap[state.templateId] || "对比结果";
  }

  const cardContainer = $("groupsContainer");
  const tableContainer = $("dataTableContainer");

  if (!state.groups.length) {
    const empty = `<div class="empty-state">没有符合条件的数据，请调整参数后重试</div>`;
    cardContainer.innerHTML = empty;
    tableContainer.innerHTML = empty;
    return;
  }

  const preferTable = shouldRenderTable(state.templateId);
  const useTable = preferTable && !state.isMobile;
  cardContainer.hidden = useTable;
  tableContainer.hidden = !useTable;

  if (useTable) {
    tableContainer.innerHTML = renderDataTable();
    attachTableSortListeners();
    return;
  }

  const avgRoi =
    state.groups.reduce((sum, group) => sum + (group.netRevenueRoi || 0), 0) /
      state.groups.length || 0;
  const avgReturnRate =
    state.groups.reduce((sum, group) => sum + (group.returnRate || 0), 0) /
      state.groups.length || 0;

  cardContainer.innerHTML = state.groups
    .map((group, index) => renderGroupCard(group, index, avgRoi, avgReturnRate))
    .join("");
}

function getTableColumns(templateId) {
  const base = [
    { key: "label", label: "分组", kind: "text" },
    { key: "netRevenue", label: "净成交", kind: "currency" },
    { key: "qianchuanSpend", label: "消耗", kind: "currency" },
    { key: "netRevenueRoi", label: "净成交 ROI", kind: "multiple" },
    { key: "returnRate", label: "退款率", kind: "ratio" },
  ];

  if (templateId === "hostRace") {
    return [
      ...base,
      { key: "dealPeople", label: "成交人数", kind: "counter" },
      { key: "gmvAverageOrderValue", label: "GMV 客单价", kind: "currency" },
      { key: "revenuePerThousandViews", label: "千次观看成交", kind: "currency" },
      { key: "exposureEntryRate", label: "曝光进入率", kind: "ratio" },
      { key: "hourlyOrderPeople", label: "每小时成交人数", kind: "counter" },
    ];
  }

  if (templateId === "accountRace") {
    return [
      ...base,
      { key: "dealPeople", label: "成交人数", kind: "counter" },
      { key: "gmvAverageOrderValue", label: "GMV 客单价", kind: "currency" },
      { key: "averageOrderValue", label: "净成交客单价", kind: "currency" },
    ];
  }

  return base;
}

function sortGroupsForTable(groups, sort) {
  const sorted = [...groups];
  const isText = sort.key === "label";
  sorted.sort((left, right) => {
    const leftValue = left[sort.key];
    const rightValue = right[sort.key];
    if (isText) {
      return sort.direction === "asc"
        ? String(leftValue || "").localeCompare(String(rightValue || ""), "zh-CN")
        : String(rightValue || "").localeCompare(String(leftValue || ""), "zh-CN");
    }
    const leftFinite = Number.isFinite(Number(leftValue));
    const rightFinite = Number.isFinite(Number(rightValue));
    if (!leftFinite && !rightFinite) return 0;
    if (!leftFinite) return sort.direction === "asc" ? 1 : -1;
    if (!rightFinite) return sort.direction === "asc" ? -1 : 1;
    return sort.direction === "asc"
      ? Number(leftValue) - Number(rightValue)
      : Number(rightValue) - Number(leftValue);
  });
  return sorted;
}

function renderDataTable() {
  const columns = getTableColumns(state.templateId);
  const sort = state.tableSort || { key: "netRevenue", direction: "desc" };
  const sortedGroups = sortGroupsForTable(state.groups, sort);
  const avgRoi =
    state.groups.reduce((sum, group) => sum + (group.netRevenueRoi || 0), 0) /
      state.groups.length || 0;
  const avgReturnRate =
    state.groups.reduce((sum, group) => sum + (group.returnRate || 0), 0) /
      state.groups.length || 0;

  return `
    <table class="data-table" role="table" aria-label="对比数据表">
      <thead>
        <tr role="row">
          ${columns
            .map((column) => {
              const sortClass =
                sort.key === column.key ? ` is-sort-${sort.direction}` : "";
              return `<th role="columnheader" class="sortable${sortClass}" data-sort-key="${escapeHtml(
                column.key
              )}">${escapeHtml(column.label)}</th>`;
            })
            .join("")}
        </tr>
      </thead>
      <tbody>
        ${sortedGroups
          .map((group) => {
            return `
              <tr role="row">
                ${columns
                  .map((column) => {
                    if (column.kind === "text") {
                      return `<td role="cell"><strong>${escapeHtml(group[column.key] || "")}</strong></td>`;
                    }
                    const value = group[column.key];
                    let cellClass = "";
                    if (column.key === "netRevenueRoi" && value !== null && avgRoi > 0) {
                      const diff = (value - avgRoi) / avgRoi;
                      if (diff > 0.1) cellClass = "good";
                      else if (diff < -0.1) cellClass = "bad";
                    }
                    if (column.key === "returnRate" && value !== null && avgReturnRate > 0) {
                      if (value > 5 && value > avgReturnRate * 1.3) cellClass = "bad";
                    }
                    const anomalySeverity = getAnomalySeverity(group.label, column.label);
                    if (anomalySeverity) {
                      cellClass += ` is-anomaly is-anomaly-${anomalySeverity}`;
                    }
                    const title = anomalySeverity ? ` title="该指标异常"` : "";
                    return `<td role="cell" class="${cellClass}"${title}>${escapeHtml(formatMetric(value, column.kind))}</td>`;
                  })
                  .join("")}
              </tr>
            `;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

function attachTableSortListeners() {
  const tableContainer = $("dataTableContainer");
  if (!tableContainer) return;
  const table = tableContainer.querySelector("table");
  if (!table) return;
  table.querySelectorAll("[data-sort-key]").forEach((header) => {
    header.addEventListener("click", () => {
      const key = header.dataset.sortKey;
      if (state.tableSort.key === key) {
        state.tableSort.direction =
          state.tableSort.direction === "desc" ? "asc" : "desc";
      } else {
        state.tableSort = { key, direction: "desc" };
      }
      renderGroups();
    });
  });
}

function getGroupCardMetrics(templateId) {
  const base = [
    { key: "netRevenue", label: "净成交" },
    { key: "qianchuanSpend", label: "消耗" },
    { key: "netRevenueRoi", label: "ROI（净成交/消耗）" },
    { key: "returnRate", label: "退款率" },
    { key: "dealPeople", label: "成交人数" },
    { key: "gmvAverageOrderValue", label: "GMV 客单价" },
    { key: "averageOrderValue", label: "客单价（净成交/人数）" },
  ];

  if (templateId === "hostRace") {
    return [
      ...base,
      { key: "revenuePerThousandViews", label: "千次观看成交" },
      { key: "exposureEntryRate", label: "曝光进入率" },
      { key: "hourlyOrderPeople", label: "每小时成交人数" },
    ];
  }

  return base;
}

function renderGroupCard(group, rank, avgRoi, avgReturnRate) {
  const metrics = getGroupCardMetrics(state.templateId);

  const rankClass = rank === 0 ? "is-gold" : rank === 1 ? "is-silver" : rank === 2 ? "is-bronze" : "";

  return `
    <article class="comparison-group-card">
      <div class="group-card-header">
        <div class="group-card-title-wrap">
          <span class="group-card-rank ${rankClass}">${rank + 1}</span>
          <h3 class="group-card-title">${escapeHtml(group.label)}</h3>
        </div>
        <span class="group-card-meta">${group.sheetCount || 0} 场 · ${formatMetric(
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
            const anomalySeverity = getAnomalySeverity(group.label, metric.label);
            if (anomalySeverity) {
              extraClass += ` is-anomaly is-anomaly-${anomalySeverity}`;
            }
            const title = anomalySeverity ? ` title="该指标异常"` : "";
            return `
              <div class="group-metric ${extraClass}"${title}>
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

function buildAnomalies(groups) {
  if (!groups || groups.length < 2) return [];

  const avg = (key) => {
    const values = groups.map((g) => g[key]).filter(Number.isFinite);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  };

  const avgRoi = avg("netRevenueRoi");
  const avgReturnRate = avg("returnRate");
  const avgSpend = avg("qianchuanSpend");
  const avgNetRevenue = avg("netRevenue");
  const avgRptv = avg("revenuePerThousandViews");
  const avgExposureEntryRate = avg("exposureEntryRate");

  const anomalies = [];

  groups.forEach((group) => {
    const roi = group.netRevenueRoi;
    const returnRate = group.returnRate;
    const spend = group.qianchuanSpend;
    const revenue = group.netRevenue;
    const rptv = group.revenuePerThousandViews;
    const entryRate = group.exposureEntryRate;

    if (Number.isFinite(roi) && roi < 0) {
      anomalies.push({
        group: group.label,
        severity: "bad",
        metric: "净成交 ROI",
        value: roi,
        kind: "multiple",
        message: "净成交 ROI 为负，当前组整体亏损",
        reference: null,
      });
    } else if (Number.isFinite(roi) && avgRoi > 0 && (roi - avgRoi) / avgRoi < -0.1) {
      anomalies.push({
        group: group.label,
        severity: "bad",
        metric: "净成交 ROI",
        value: roi,
        kind: "multiple",
        message: "净成交 ROI 低于均值 10% 以上",
        reference: avgRoi,
      });
    }

    if (Number.isFinite(returnRate) && returnRate > 5 && returnRate > avgReturnRate * 1.3) {
      anomalies.push({
        group: group.label,
        severity: "bad",
        metric: "退款率",
        value: returnRate,
        kind: "ratio",
        message: "退款率显著高于均值",
        reference: avgReturnRate,
      });
    }

    if (Number.isFinite(spend) && avgSpend > 0 && spend > avgSpend * 1.5) {
      anomalies.push({
        group: group.label,
        severity: "warn",
        metric: "消耗",
        value: spend,
        kind: "currency",
        message: "消耗显著高于均值",
        reference: avgSpend,
      });
    }

    if (Number.isFinite(revenue) && avgNetRevenue > 0 && revenue > 0 && revenue < avgNetRevenue * 0.5) {
      anomalies.push({
        group: group.label,
        severity: "warn",
        metric: "净成交",
        value: revenue,
        kind: "currency",
        message: "净成交显著低于均值",
        reference: avgNetRevenue,
      });
    }

    if (Number.isFinite(entryRate) && entryRate < 10) {
      anomalies.push({
        group: group.label,
        severity: "warn",
        metric: "曝光进入率",
        value: entryRate,
        kind: "ratio",
        message: "曝光进入率低于 10%",
        reference: avgExposureEntryRate || null,
      });
    }

    if (Number.isFinite(rptv) && avgRptv > 0 && rptv < avgRptv * 0.5) {
      anomalies.push({
        group: group.label,
        severity: "warn",
        metric: "千次观看成交",
        value: rptv,
        kind: "currency",
        message: "千次观看成交低于均值 50% 以上",
        reference: avgRptv,
      });
    }
  });

  return anomalies;
}

function groupAnomalies(anomalies) {
  const severityOrder = { bad: 0, warn: 1 };
  const map = new Map();
  for (const item of anomalies) {
    if (!map.has(item.group)) map.set(item.group, []);
    map.get(item.group).push(item);
  }
  for (const items of map.values()) {
    items.sort(
      (a, b) =>
        (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9)
    );
  }
  return Array.from(map.entries())
    .map(([label, items]) => {
      const badCount = items.filter((item) => item.severity === "bad").length;
      return { label, items, badCount };
    })
    .sort((a, b) => {
      if (b.badCount !== a.badCount) return b.badCount - a.badCount;
      return b.items.length - a.items.length;
    });
}

function renderAnomalyList() {
  const container = $("anomalyListContainer");
  const countBadge = $("anomalyCount");
  if (!container) return;

  const anomalies = buildAnomalies(state.groups);
  if (countBadge) countBadge.textContent = `${anomalies.length} 项`;

  if (!anomalies.length) {
    container.innerHTML = `<div class="empty-state">暂无异常数据</div>`;
    return;
  }

  const groups = groupAnomalies(anomalies);

  container.innerHTML = `
    <ul class="anomaly-list" role="list" aria-label="异常指标清单">
      ${groups
        .map(
          ({ label, items }) => `
            <li class="anomaly-group-header" role="listitem">
              <div class="anomaly-group-title">
                <span class="anomaly-group-name">${escapeHtml(label)}</span>
                <span class="anomaly-group-count">${items.length} 项</span>
              </div>
            </li>
            ${items
              .map((item) => {
                const referenceText =
                  item.reference !== null
                    ? `均值 ${formatMetric(item.reference, item.kind)}`
                    : "";
                return `
                  <li class="anomaly-item ${item.severity}" role="listitem">
                    <div class="anomaly-body">
                      <span class="anomaly-metric">${escapeHtml(
                        item.metric
                      )}</span>
                      <strong class="anomaly-value ${item.severity}">${escapeHtml(
                        formatMetric(item.value, item.kind)
                      )}</strong>
                      <span class="anomaly-message">${escapeHtml(
                        item.message
                      )}</span>
                      ${
                        referenceText
                          ? `<span class="anomaly-reference">${escapeHtml(
                              referenceText
                            )}</span>`
                          : ""
                      }
                    </div>
                  </li>
                `;
              })
              .join("")}
          `
        )
        .join("")}
    </ul>
  `;
}

const chartInstances = new Map();

function disposeChart(containerId) {
  const existing = chartInstances.get(containerId);
  if (existing) {
    existing.dispose();
    chartInstances.delete(containerId);
  }
  const container = $(containerId);
  if (container) container.innerHTML = "";
  return container;
}

function showEmptyChart(containerId, message) {
  disposeChart(containerId);
  const container = $(containerId);
  if (container) container.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
}

function initChart(containerId) {
  const container = disposeChart(containerId);
  if (!container) return null;
  if (typeof echarts === "undefined") {
    container.innerHTML = `<div class="empty-state">图表库加载失败</div>`;
    return null;
  }
  const chart = echarts.init(container, null, { renderer: "svg" });
  chartInstances.set(containerId, chart);
  return chart;
}

function chartAnimation() {
  return state.renderMode
    ? false
    : { duration: 800, easing: "cubicOut" };
}

function renderFunnelChart() {
  const container = disposeChart("funnelChartContainer");
  if (!container) return;
  if (!state.groups.length) {
    showEmptyChart("funnelChartContainer", "暂无转化数据");
    return;
  }

  const totals = state.totals || buildTotals(state.groups.flatMap((group) => group.sheets));
  const exposure = totals.exposureCount || 0;
  const viewers = totals.cumulativeViewers || 0;
  const deals = totals.dealPeople || 0;
  const entryRate = exposure > 0 ? (viewers / exposure) * 100 : null;
  const dealRate = viewers > 0 ? (deals / viewers) * 100 : null;
  const netRevenue = totals.netRevenue || 0;
  const roi = totals.netRevenueRoi;
  const aov = totals.averageOrderValue;
  const weakest = [
    { label: "曝光进入", value: entryRate },
    { label: "观看成交", value: dealRate },
  ]
    .filter((item) => Number.isFinite(item.value))
    .sort((a, b) => a.value - b.value)[0];

  container.classList.add("diagnostic-panel", "conversion-path-panel");
  container.innerHTML = `
    <div class="diagnostic-summary">
      <strong>${weakest ? `${escapeHtml(weakest.label)}是当前最窄环节` : "转化路径等待更多数据"}</strong>
      <span>金额不参与漏斗宽度，单独作为结果指标查看。</span>
    </div>
    <div class="conversion-path" aria-label="曝光到成交转化路径">
      ${renderPathStep("曝光", exposure, "counter")}
      ${renderPathConnector(entryRate, "进入率")}
      ${renderPathStep("观看", viewers, "counter")}
      ${renderPathConnector(dealRate, "观看成交率")}
      ${renderPathStep("成交", deals, "counter")}
    </div>
    <div class="conversion-outcomes">
      ${renderOutcomeMetric("净成交", netRevenue, "currency")}
      ${renderOutcomeMetric("客单价（净成交/人数）", aov, "currency")}
      ${renderOutcomeMetric("ROI（净成交/消耗）", roi, "multiple")}
    </div>
  `;
}

function renderPathStep(label, value, kind) {
  return `
    <div class="path-step">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(formatMetric(value, kind))}</strong>
    </div>
  `;
}

function renderPathConnector(rate, label) {
  const value = Number.isFinite(rate) ? Math.max(0, Math.min(100, rate)) : 0;
  const level = value >= 10 ? "good" : value >= 5 ? "warn" : "bad";
  return `
    <div class="path-connector ${level}">
      <div class="connector-line"><span style="width: ${value}%"></span></div>
      <small>${escapeHtml(label)} ${escapeHtml(formatMetric(rate, "ratio"))}</small>
    </div>
  `;
}

function renderOutcomeMetric(label, value, kind) {
  return `
    <div class="outcome-metric">
      <small>${escapeHtml(label)}</small>
      <strong>${escapeHtml(formatMetric(value, kind))}</strong>
    </div>
  `;
}

function renderRadarChart() {
  $("radarChartTitle").textContent = "能力矩阵：主播诊断";
  $("radarChartNote").textContent = "0-100 分，同组相对评分；退款率低分更高";
  renderAbilityMatrix();
}

function renderAbilityMatrix() {
  const container = disposeChart("radarChartContainer");
  if (!container) return;
  if (!state.groups.length) {
    showEmptyChart("radarChartContainer", "暂无能力矩阵数据");
    return;
  }

  const groups = [...state.groups]
    .sort((a, b) => (b.netRevenue || 0) - (a.netRevenue || 0))
    .slice(0, 6);
  const scored = scoreAbilityGroups(groups);
  const best = scored
    .flatMap((group) => group.scores.map((score) => ({ ...score, group: group.label })))
    .filter((score) => score.score !== null)
    .sort((a, b) => b.score - a.score)[0];

  container.classList.add("diagnostic-panel", "ability-matrix-panel");
  container.innerHTML = `
    <div class="diagnostic-summary">
      <strong>${best ? `${escapeHtml(best.group)}的${escapeHtml(best.label)}最突出` : "能力矩阵等待更多数据"}</strong>
      <span>流量=曝光/小时；成交率=成交人数/累计观看；退款率越低分越高。</span>
    </div>
    <div class="ability-matrix" role="table" aria-label="主播能力矩阵">
      <div class="ability-row ability-head" role="row">
        <span role="columnheader">主播</span>
        ${ABILITY_DIMENSIONS.map((dimension) => `<span role="columnheader" title="${escapeHtml(dimension.description)}">${escapeHtml(dimension.label)}</span>`).join("")}
      </div>
      ${scored.map(renderAbilityRow).join("")}
    </div>
  `;
}

function scoreAbilityGroups(groups) {
  const ranges = ABILITY_DIMENSIONS.map((dimension) => {
    const values = groups
      .map((group) => Number(group[dimension.key]))
      .filter((value) => Number.isFinite(value));
    return {
      key: dimension.key,
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
    };
  });

  return groups.map((group) => ({
    label: group.label,
    scores: ABILITY_DIMENSIONS.map((dimension, index) => {
      const value = Number(group[dimension.key]);
      const range = ranges[index];
      let score = null;
      if (Number.isFinite(value) && Number.isFinite(range.min) && Number.isFinite(range.max)) {
        score = range.max > range.min
          ? ((value - range.min) / (range.max - range.min)) * 100
          : 50;
        if (!dimension.higherBetter) score = 100 - score;
        score = Math.max(0, Math.min(100, Math.round(score)));
      }
      return {
        key: dimension.key,
        label: dimension.label,
        description: dimension.description,
        kind: dimension.kind,
        value: Number.isFinite(value) ? value : null,
        score,
      };
    }),
  }));
}

function renderAbilityRow(group) {
  return `
    <div class="ability-row" role="row">
      <strong role="rowheader">${escapeHtml(group.label)}</strong>
      ${group.scores.map(renderAbilityCell).join("")}
    </div>
  `;
}

function renderAbilityCell(score) {
  const tone = score.score === null ? "warn" : score.score >= 75 ? "good" : score.score >= 45 ? "warn" : "bad";
  return `
    <span class="ability-cell ${tone}" role="cell" title="${escapeHtml(score.label)}：${escapeHtml(score.description || "")}；当前值 ${escapeHtml(formatMetric(score.value, score.kind))}">
      <b>${score.score === null ? "—" : score.score}</b>
      <small>${escapeHtml(formatMetric(score.value, score.kind))}</small>
    </span>
  `;
}

function renderScatterChart() {
  if (!state.groups.length) {
    showEmptyChart("scatterChartContainer", "暂无 ROI / 消耗数据");
    return;
  }

  const points = state.groups
    .map((group, index) => ({
      label: group.label,
      spend: group.qianchuanSpend || 0,
      roi: group.netRevenueRoi || 0,
      netRevenue: group.netRevenue || 0,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }))
    .filter((point) => point.spend > 0 || point.roi > 0);

  if (!points.length) {
    showEmptyChart("scatterChartContainer", "暂无有效 ROI / 消耗数据");
    return;
  }

  const chart = initChart("scatterChartContainer");
  if (!chart) return;

  const avgSpend = points.reduce((sum, point) => sum + point.spend, 0) / points.length;
  const avgRoi = points.reduce((sum, point) => sum + point.roi, 0) / points.length;
  const maxRevenue = Math.max(...points.map((point) => point.netRevenue), 1);
  const maxSpend = Math.max(...points.map((point) => point.spend), avgSpend, 1);
  const maxRoi = Math.max(...points.map((point) => point.roi), avgRoi, 1);
  const padX = maxSpend * 0.12;
  const padY = maxRoi * 0.12;

  const data = points.map((point) => {
    const quadrant = classifyQuadrant(point, avgSpend, avgRoi);
    return {
      name: point.label,
      value: [point.spend, point.roi, point.netRevenue, quadrant.label],
      symbolSize: 16 + Math.sqrt(point.netRevenue / maxRevenue) * 18,
      itemStyle: {
        color: point.color,
        borderColor: "#fff",
        borderWidth: 2.5,
        shadowBlur: 6,
        shadowColor: "rgba(26, 26, 26, 0.14)",
      },
      emphasis: {
        scale: 1.2,
        itemStyle: { shadowBlur: 12, shadowColor: "rgba(26, 26, 26, 0.22)" },
      },
    };
  });

  chart.setOption(
    {
      animation: chartAnimation(),
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(255, 253, 249, 0.98)",
        borderColor: "#e4e1d8",
        textStyle: { color: "#1a1a1a", fontSize: 12 },
        formatter: (params) =>
          `<strong style="font-size:13px;">${escapeHtml(params.name)}</strong><br>` +
          `<span style="color:#8a8884">消耗：</span>${escapeHtml(formatMetric(params.value[0], "currency"))}<br>` +
          `<span style="color:#8a8884">ROI：</span>${escapeHtml(formatMetric(params.value[1], "multiple"))}<br>` +
          `<span style="color:#8a8884">净成交：</span>${escapeHtml(formatMetric(params.value[2], "currency"))}<br>` +
          `<span style="color:#8a8884">判断：</span>${escapeHtml(params.value[3])}`,
      },
      legend: {
        type: "plain",
        orient: "vertical",
        right: 8,
        top: "center",
        itemGap: 12,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: "#4a4a4a", fontSize: 11, fontWeight: 700 },
        data: points.map((point) => point.label),
      },
      grid: { left: 56, right: 96, top: 28, bottom: 44, containLabel: false },
      xAxis: {
        type: "value",
        name: "千川消耗",
        nameLocation: "middle",
        nameGap: 28,
        min: 0,
        max: maxSpend + padX,
        nameTextStyle: { color: "#8a8884", fontSize: 11, fontWeight: 800 },
        axisLine: { lineStyle: { color: "#e4e1d8" } },
        splitLine: { lineStyle: { color: "#f0ede6" } },
        axisLabel: {
          color: "#8a8884",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "currency"),
        },
      },
      yAxis: {
        type: "value",
        name: "ROI（净成交/消耗）",
        nameLocation: "end",
        min: 0,
        max: maxRoi + padY,
        nameTextStyle: { color: "#8a8884", fontSize: 11, fontWeight: 800, padding: [0, 0, 0, 8] },
        axisLine: { show: false },
        splitLine: { lineStyle: { color: "#f0ede6" } },
        axisLabel: {
          color: "#8a8884",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "multiple"),
        },
      },
      series: [
        {
          name: "主播效率",
          type: "scatter",
          data,
          markArea: {
            silent: true,
            itemStyle: { opacity: 0.22 },
            data: buildScatterQuadrantAreas(avgSpend, maxSpend + padX, avgRoi, maxRoi + padY),
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { width: 1.5, type: "dashed", color: "#8a8884" },
            label: { show: false },
            data: [{ xAxis: avgSpend }, { yAxis: avgRoi }],
          },
        },
      ],
    },
    true
  );
}

function classifyQuadrant(point, avgSpend, avgRoi) {
  if (point.spend >= avgSpend && point.roi >= avgRoi) {
    return SCATTER_QUADRANTS.find((item) => item.key === "scale");
  }
  if (point.spend >= avgSpend && point.roi < avgRoi) {
    return SCATTER_QUADRANTS.find((item) => item.key === "review");
  }
  if (point.spend < avgSpend && point.roi >= avgRoi) {
    return SCATTER_QUADRANTS.find((item) => item.key === "potential");
  }
  return SCATTER_QUADRANTS.find((item) => item.key === "low");
}

function buildScatterQuadrantAreas(avgSpend, maxSpend, avgRoi, maxRoi) {
  const areas = [
    { key: "potential", name: "潜力", color: "#f5e6c8" },
    { key: "scale", name: "可放量", color: "#d4e9df" },
    { key: "low", name: "观察", color: "#e8e6e1" },
    { key: "review", name: "复盘", color: "#f2d9d9" },
  ];
  return areas.map((area) => {
    const isLeft = area.key === "potential" || area.key === "low";
    const isBottom = area.key === "low" || area.key === "review";
    return [
      {
        name: area.name,
        xAxis: isLeft ? 0 : avgSpend,
        yAxis: isBottom ? 0 : avgRoi,
      },
      {
        xAxis: isLeft ? avgSpend : maxSpend,
        yAxis: isBottom ? avgRoi : maxRoi,
      },
    ];
  });
}

function renderDeviationChart() {
  if (!state.groups.length) {
    showEmptyChart("deviationChartContainer", "暂无节奏数据");
    return;
  }

  if (state.deviationMode === "estimated") {
    renderEstimatedCumulativeChart();
  } else {
    renderRhythmTimelineChart();
  }
}

function renderRhythmTimelineChart() {
  const slots = buildRhythmSlots();
  if (!slots.length) {
    showEmptyChart("deviationChartContainer", "暂无节奏数据");
    return;
  }

  const container = $("deviationChartContainer");
  if (container) {
    container.style.height = `${Math.max(320, Math.min(520, 120 + slots.length * 40))}px`;
  }
  const chart = initChart("deviationChartContainer");
  if (!chart) return;

  const startMinute = Math.max(0, Math.floor(Math.min(...slots.map((slot) => slot.startMinute)) / 60) * 60);
  const endMinute = Math.min(
    Math.ceil(Math.max(...slots.map((slot) => slot.endMinute)) / 60) * 60,
    Math.max(1440, Math.max(...slots.map((slot) => slot.endMinute)))
  );
  const bestSlot = [...slots].sort((a, b) => (b.hourlyNetRevenue || 0) - (a.hourlyNetRevenue || 0))[0];
  const maxHourlyNetRevenue = Math.max(...slots.map((slot) => slot.hourlyNetRevenue || 0), 1);
  const categories = slots.map((slot) => slot.label);

  chart.setOption(
    {
      animation: chartAnimation(),
      title: {
        text: "直播时段效率",
        subtext: bestSlot
          ? `条长=直播时长 · 条粗=每小时净成交 · 颜色=效率判断 ｜ 最高：${bestSlot.label} ${formatClock(bestSlot.startMinute)}-${formatClock(bestSlot.endMinute)} · ${formatMetric(bestSlot.hourlyNetRevenue, "currency")}/小时`
          : "条长=直播时长 · 条粗=每小时净成交 · 颜色=效率判断",
        left: 8,
        top: 6,
        textStyle: { fontSize: 13, color: "#1a1a1a", fontWeight: 900 },
        subtextStyle: { fontSize: 10, color: "#8a8884", fontWeight: 700, width: "90%", overflow: "truncate" },
      },
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(255, 253, 249, 0.98)",
        borderColor: "#e4e1d8",
        textStyle: { color: "#1a1a1a", fontSize: 12 },
        formatter: (params) => {
          const slot = params.data.slot;
          return [
            `<strong style="font-size:13px;">${escapeHtml(slot.label)} ${escapeHtml(formatClock(slot.startMinute))}-${escapeHtml(formatClock(slot.endMinute))}</strong>`,
            `<span style="color:#8a8884">净成交：</span>${escapeHtml(formatMetric(slot.netRevenue, "currency"))}`,
            `<span style="color:#8a8884">消耗：</span>${escapeHtml(formatMetric(slot.spend, "currency"))}`,
            `<span style="color:#8a8884">ROI：</span>${escapeHtml(formatMetric(slot.roi, "multiple"))}`,
            `<span style="color:#8a8884">每小时净成交：</span>${escapeHtml(formatMetric(slot.hourlyNetRevenue, "currency"))}`,
            `<span style="color:#8a8884">判断：</span>${escapeHtml(slot.tone.label)}`,
          ].join("<br>");
        },
      },
      grid: { left: 80, right: 24, top: 72, bottom: 44, containLabel: true },
      xAxis: {
        type: "value",
        min: startMinute,
        max: endMinute,
        interval: 60,
        axisLine: { lineStyle: { color: "#e4e1d8" } },
        axisTick: { lineStyle: { color: "#e4e1d8" } },
        splitLine: { lineStyle: { color: "#f0ede6" } },
        axisLabel: { color: "#8a8884", fontSize: 10, formatter: formatClock },
      },
      yAxis: {
        type: "category",
        data: categories,
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#1a1a1a", fontSize: 12, fontWeight: 800, width: 110, overflow: "truncate" },
      },
      graphic: [
        rhythmLegendItem("可加码", "#2d6a4f", "right", 8),
        rhythmLegendItem("观察", "#b38600", "right", 78),
        rhythmLegendItem("复盘", "#a83636", "right", 136),
      ],
      series: [
        {
          name: "直播场次",
          type: "custom",
          renderItem: renderRhythmBar,
          encode: { x: [0, 1], y: 2 },
          data: slots.map((slot, index) => ({
            value: [slot.startMinute, slot.endMinute, index, slot.hourlyNetRevenue, maxHourlyNetRevenue],
            slot,
            itemStyle: { color: slot.tone.color },
          })),
        },
      ],
    },
    true
  );
}

function buildRhythmSlots() {
  const rawSlots = [];
  for (const group of state.groups) {
    for (const sheet of group.sheets) {
      const startMinute = Number(sheet.startMinute);
      const endMinute = Number(sheet.endMinute);
      if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute) || endMinute <= startMinute) {
        continue;
      }
      const durationHours = (endMinute - startMinute) / 60;
      const netRevenue = metricValue(sheet, "netRevenue") || 0;
      const spend = metricValue(sheet, "qianchuanSpend") || 0;
      const roi = metricValue(sheet, "netRevenueRoi") ?? (spend > 0 ? netRevenue / spend : null);
      const hourlyNetRevenue = metricValue(sheet, "hourlyNetRevenue") ?? (durationHours > 0 ? netRevenue / durationHours : null);
      rawSlots.push({
        label: group.label,
        axisLabel: `${group.label} ${formatClock(startMinute)}`,
        businessDate: sheet.businessDate,
        startMinute,
        endMinute,
        durationHours,
        netRevenue,
        spend,
        roi,
        hourlyNetRevenue,
      });
    }
  }

  const avgRoi = averageFinite(rawSlots.map((slot) => slot.roi));
  const avgHourlyNetRevenue = averageFinite(rawSlots.map((slot) => slot.hourlyNetRevenue));
  return rawSlots
    .map((slot) => ({
      ...slot,
      tone: classifyRhythmSlot(slot, avgRoi, avgHourlyNetRevenue),
    }))
    .sort((a, b) => a.startMinute - b.startMinute || b.hourlyNetRevenue - a.hourlyNetRevenue);
}

function averageFinite(values) {
  const finite = values.filter((value) => Number.isFinite(value));
  if (!finite.length) return 0;
  return finite.reduce((sum, value) => sum + value, 0) / finite.length;
}

function classifyRhythmSlot(slot, avgRoi, avgHourlyNetRevenue) {
  const roi = Number.isFinite(Number(slot.roi)) ? Number(slot.roi) : 0;
  const hourlyNetRevenue = Number.isFinite(Number(slot.hourlyNetRevenue)) ? Number(slot.hourlyNetRevenue) : 0;
  if (avgRoi > 0 && avgHourlyNetRevenue > 0 && roi >= avgRoi && hourlyNetRevenue >= avgHourlyNetRevenue) {
    return { label: "可加码", color: "#2d6a4f" };
  }
  if (slot.spend > 0 && avgRoi > 0 && roi < avgRoi * 0.75) {
    return { label: "重点复盘", color: "#a83636" };
  }
  return { label: "观察", color: "#b38600" };
}

function renderRhythmBar(params, api) {
  const categoryIndex = api.value(2);
  const start = api.coord([api.value(0), categoryIndex]);
  const end = api.coord([api.value(1), categoryIndex]);
  const size = api.size([0, 1]);
  const hourlyNetRevenue = Number(api.value(3)) || 0;
  const maxHourlyNetRevenue = Number(api.value(4)) || 1;
  const minHeight = 14;
  const maxHeight = Math.min(32, size[1] * 0.72);
  const normalized = hourlyNetRevenue / maxHourlyNetRevenue;
  const height = Math.max(minHeight, minHeight + normalized * (maxHeight - minHeight));
  const width = Math.max(2, end[0] - start[0]);
  const slot = params.data?.slot;
  const labelText = slot ? formatMetric(slot.hourlyNetRevenue, "currency") : "";
  const showLabel = slot && width > 64;
  const shape = echarts.graphic.clipRectByRect(
    {
      x: start[0],
      y: start[1] - height / 2,
      width,
      height,
    },
    {
      x: params.coordSys.x,
      y: params.coordSys.y,
      width: params.coordSys.width,
      height: params.coordSys.height,
    }
  );
  if (!shape) return null;

  const children = [
    {
      type: "rect",
      transition: ["shape"],
      shape: {
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        r: 4,
      },
      style: {
        fill: api.visual("color"),
        stroke: "rgba(255,255,255,0.92)",
        lineWidth: 1,
        shadowBlur: 4,
        shadowColor: "rgba(26, 26, 26, 0.1)",
      },
    },
  ];

  if (showLabel) {
    children.push({
      type: "text",
      style: {
        text: labelText,
        fill: "#fff",
        font: "700 10px 'JetBrains Mono', monospace",
        textAlign: "left",
        textVerticalAlign: "middle",
      },
      position: [shape.x + 8, shape.y + shape.height / 2],
    });
  }

  return { type: "group", children };
}

function rhythmLegendItem(label, color, align, offset) {
  const position = align === "right" ? { right: offset, top: 8 } : { left: offset, bottom: 2 };
  return {
    type: "group",
    ...position,
    silent: true,
    children: [
      { type: "rect", shape: { x: 0, y: 0, width: 10, height: 10, r: 3 }, style: { fill: color } },
      { type: "text", left: 14, top: -1, style: { text: label, fill: "#4a4a4a", font: "800 11px 'Noto Sans SC', sans-serif" } },
    ],
  };
}

function formatClock(minute) {
  if (!Number.isFinite(Number(minute))) return "—";
  const numeric = Math.max(0, Math.round(Number(minute)));
  const dayOffset = Math.floor(numeric / 1440);
  const minuteOfDay = numeric % 1440;
  const hour = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const minutePart = String(minuteOfDay % 60).padStart(2, "0");
  return `${dayOffset > 0 ? "次日 " : ""}${hour}:${minutePart}`;
}

function formatDuration(hours) {
  if (!Number.isFinite(Number(hours))) return "—";
  const minutes = Math.round(Number(hours) * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

function renderEstimatedCumulativeChart() {
  const container = $("deviationChartContainer");
  if (container) container.style.height = "";
  const chart = initChart("deviationChartContainer");
  if (!chart) return;

  const maxDuration = Math.max(
    ...state.groups.flatMap((group) =>
      group.sheets.map((sheet) => sheet.endMinute - sheet.startMinute)
    ),
    120
  );
  const maxMinutes = Math.min(Math.ceil(maxDuration / 10) * 10, 180);
  const minuteStep = 15;
  const minutes = [];
  for (let minute = 0; minute <= maxMinutes; minute += minuteStep) {
    minutes.push(`${minute}′`);
  }

  const series = [];
  state.groups.slice(0, 4).forEach((group, index) => {
    const color = CHART_COLORS[index % CHART_COLORS.length];
    ESTIMATED_CUMULATIVE_METRICS.forEach((metric) => {
      series.push({
        name: `${group.label} · ${metric.label}`,
        type: "line",
        smooth: true,
        data: buildEstimatedCumulativeSeries(group.sheets, metric.key, maxMinutes, minuteStep),
        symbol: "none",
        lineStyle: { width: metric.dashed ? 1.5 : 2.2, type: metric.dashed ? "dashed" : "solid", color },
        itemStyle: { color },
        areaStyle: metric.dashed ? undefined : { color, opacity: 0.06 },
      });
    });
  });

  chart.setOption(
    {
      animation: chartAnimation(),
      title: {
        text: "估算曲线，非真实小时采集",
        left: 8,
        top: 0,
        textStyle: { fontSize: 11, color: "#9a6700", fontWeight: 800 },
      },
      tooltip: {
        trigger: "axis",
        formatter: (params) => {
          const rows = params.map(
            (param) => `${param.marker} ${escapeHtml(param.seriesName)}：${escapeHtml(formatMetric(param.value, "currency"))}`
          );
          return `${escapeHtml(params[0]?.axisValue || "")}<br>${rows.join("<br>")}`;
        },
      },
      legend: {
        type: "scroll",
        bottom: 0,
        textStyle: { fontSize: 10, color: "#42504c" },
        itemWidth: 12,
        itemHeight: 8,
      },
      grid: { left: 56, right: 16, top: 34, bottom: 44, containLabel: true },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: minutes,
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        axisLabel: { color: "#71807b", fontSize: 10, interval: 1 },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
      },
      yAxis: {
        type: "value",
        axisLine: { show: false },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
        axisLabel: { color: "#71807b", fontSize: 10, formatter: (value) => formatCompact(value, "currency") },
      },
      series,
    },
    true
  );
}

function buildEstimatedCumulativeSeries(sheets, key, maxMinutes, step) {
  const values = [];
  for (let minute = 0; minute <= maxMinutes; minute += step) {
    let sum = 0;
    for (const sheet of sheets) {
      const total = metricValue(sheet, key) || 0;
      const duration = sheet.endMinute - sheet.startMinute;
      if (duration <= 0) continue;
      const ratio = Math.min(minute / duration, 1);
      sum += total * ratio;
    }
    values.push(sum);
  }
  return values;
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
