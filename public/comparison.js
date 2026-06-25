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

const HOURLY_METRICS = [
  { key: "hourlyGmv", label: "每小时 GMV" },
  { key: "hourlyNetRevenue", label: "每小时净成交" },
  { key: "hourlySpend", label: "每小时消耗" },
];

const DEVIATION_MODES = [
  { key: "cumulative", label: "累计曲线" },
  { key: "hourly", label: "每小时均值" },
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
  deviationMode: "cumulative",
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
  state.deviationMode = "cumulative";
  renderTemplateTabs();
  renderParamForm();
  renderDeviationModeSelector();
  applyLayoutClass();
  bindEvents();
  window.addEventListener("resize", () => {
    chartInstances.forEach((chart) => chart.resize());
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
    state.deviationMode = "cumulative";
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
  renderFunnelChart();
  renderRadarChart();
  renderScatterChart();
  renderDeviationChart();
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
  $("totalCardTitle").textContent = `${state.params.date} ${state.params.roomName || ""} 昨日合计`;

  const primary = [
    { key: "liveRevenue", label: "昨日总 GMV" },
    { key: "netRevenue", label: "昨日净成交" },
    { key: "qianchuanSpend", label: "昨日消耗" },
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

function renderFunnelChart() {
  if (!state.groups.length) {
    showEmptyChart("funnelChartContainer", "暂无漏斗数据");
    return;
  }

  const chart = initChart("funnelChartContainer");
  if (!chart) return;

  const totals = state.groups.reduce(
    (acc, group) => {
      acc.exposureCount += group.exposureCount || 0;
      acc.cumulativeViewers += group.cumulativeViewers || 0;
      acc.dealPeople += group.dealPeople || 0;
      acc.netRevenue += group.netRevenue || 0;
      return acc;
    },
    { exposureCount: 0, cumulativeViewers: 0, dealPeople: 0, netRevenue: 0 }
  );

  const data = [
    { value: totals.exposureCount, name: "曝光次数" },
    { value: totals.cumulativeViewers, name: "累计观看" },
    { value: totals.dealPeople, name: "成交人数" },
    { value: totals.netRevenue, name: "净成交金额" },
  ];

  chart.setOption(
    {
      animation: chartAnimation(),
      tooltip: {
        trigger: "item",
        formatter: (params) =>
          `${escapeHtml(params.name)}: ${escapeHtml(
            formatMetric(params.value, params.name === "净成交金额" ? "currency" : "counter")
          )}`,
      },
      color: ["#1857d8", "#13795b", "#b57509", "#f1683a"],
      series: [
        {
          name: "转化漏斗",
          type: "funnel",
          left: "10%",
          top: 20,
          bottom: 20,
          width: "80%",
          min: 0,
          max: totals.exposureCount || 1,
          minSize: "0%",
          maxSize: "100%",
          sort: "descending",
          gap: 2,
          label: {
            show: true,
            position: "inside",
            formatter: "{b}: {c}",
            fontSize: 11,
            color: "#fff",
          },
          labelLine: { length: 10, lineStyle: { width: 1, type: "solid" } },
          itemStyle: { borderColor: "#fff", borderWidth: 1 },
          emphasis: { label: { fontSize: 12 } },
          data,
        },
      ],
    },
    true
  );
}

function renderDeviationChart() {
  if (!state.groups.length) {
    showEmptyChart("deviationChartContainer", "暂无偏差数据");
    return;
  }

  if (state.deviationMode === "hourly") {
    renderHourlyDeviationChart();
  } else {
    renderCumulativeDeviationChart();
  }
}

function renderCumulativeDeviationChart() {
  const chart = initChart("deviationChartContainer");
  if (!chart) return;

  const metrics = CUMULATIVE_METRICS;

  const maxDuration = Math.max(
    ...state.groups.flatMap((group) =>
      group.sheets.map((sheet) => sheet.endMinute - sheet.startMinute)
    ),
    120
  );
  const maxMinutes = Math.min(Math.ceil(maxDuration / 10) * 10, 180);
  const minuteStep = 10;
  const minutes = [];
  for (let minute = 0; minute <= maxMinutes; minute += minuteStep) {
    minutes.push(`${minute}′`);
  }

  const series = [];
  state.groups.forEach((group, index) => {
    const color = CHART_COLORS[index % CHART_COLORS.length];
    metrics.forEach((metric) => {
      series.push({
        name: `${group.label} · ${metric.label}`,
        type: "line",
        smooth: true,
        data: buildCumulativeSeries(group.sheets, metric.key, maxMinutes, minuteStep),
        symbol: "circle",
        symbolSize: 4,
        lineStyle: {
          width: 2,
          type: metric.dashed ? "dashed" : "solid",
          color,
        },
        itemStyle: { color },
        areaStyle: metric.dashed
          ? undefined
          : { color, opacity: 0.08 },
      });
    });
  });

  chart.setOption(
    {
      animation: chartAnimation(),
      color: CHART_COLORS,
      tooltip: {
        trigger: "axis",
        formatter: (params) => {
          const title = params[0]?.axisValue ?? "";
          const rows = params.map(
            (param) =>
              `${param.marker} ${escapeHtml(param.seriesName)}: ${escapeHtml(
                formatMetric(param.value, "currency")
              )}`
          );
          return `${escapeHtml(title)}<br>${rows.join("<br>")}`;
        },
      },
      grid: { left: 56, right: 16, top: 24, bottom: 40, containLabel: true },
      legend: {
        type: "scroll",
        bottom: 0,
        textStyle: { fontSize: 10, color: "#42504c" },
        itemWidth: 12,
        itemHeight: 8,
        pageIconColor: "#1857d8",
        pageTextStyle: { color: "#42504c" },
      },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: minutes,
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        axisLabel: { color: "#71807b", fontSize: 10, interval: 2 },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
      },
      yAxis: {
        type: "value",
        axisLine: { show: false },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "currency"),
        },
      },
      series,
    },
    true
  );
}

function renderHourlyDeviationChart() {
  const chart = initChart("deviationChartContainer");
  if (!chart) return;

  const labels = state.groups.map((group) => group.label);
  const metrics = HOURLY_METRICS;

  const series = metrics.map((metric) => ({
    name: metric.label,
    type: "bar",
    data: state.groups.map((group) => group[metric.key] || 0),
    itemStyle: { borderRadius: [3, 3, 0, 0] },
    barMaxWidth: 24,
  }));

  chart.setOption(
    {
      animation: chartAnimation(),
      color: ["#1857d8", "#13795b", "#f1683a"],
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) =>
          params
            .map(
              (param) =>
                `${param.marker} ${escapeHtml(param.seriesName)}: ${escapeHtml(
                  formatMetric(param.value, "currency")
                )}`
            )
            .join("<br>"),
      },
      grid: { left: 50, right: 16, top: 24, bottom: 40, containLabel: true },
      legend: {
        bottom: 0,
        textStyle: { fontSize: 11, color: "#42504c" },
        itemWidth: 12,
        itemHeight: 12,
      },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        axisLabel: { color: "#42504c", fontSize: 12, interval: 0 },
        axisTick: { show: false },
      },
      yAxis: {
        type: "value",
        axisLine: { show: false },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 11,
          formatter: (value) => formatCompact(value, "currency"),
        },
      },
      series,
    },
    true
  );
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
  if (!state.groups.length) {
    showEmptyChart("scatterChartContainer", "暂无散点数据");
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
    showEmptyChart("scatterChartContainer", "暂无有效 ROI / 消耗数据");
    return;
  }

  const chart = initChart("scatterChartContainer");
  if (!chart) return;

  const avgX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const avgY = points.reduce((sum, p) => sum + p.y, 0) / points.length;

  const series = points.map((point, index) => ({
    name: point.label,
    type: "scatter",
    data: [[point.x, point.y]],
    symbolSize: 16,
    itemStyle: {
      color: point.color,
      borderColor: "#fff",
      borderWidth: 2,
      shadowBlur: 4,
      shadowColor: "rgba(0,0,0,0.1)",
    },
    label: {
      show: true,
      formatter: point.label,
      position: "top",
      fontSize: 11,
      color: "#42504c",
      fontWeight: 700,
    },
    markLine:
      index === 0
        ? {
            silent: true,
            symbol: "none",
            lineStyle: { width: 1.5 },
            data: [
              {
                xAxis: avgX,
                lineStyle: { type: "dashed", color: "#f1683a" },
                label: {
                  formatter: "平均消耗",
                  position: "insideStartTop",
                  color: "#f1683a",
                  fontSize: 10,
                },
              },
              {
                yAxis: avgY,
                lineStyle: { type: "dashed", color: "#1857d8" },
                label: {
                  formatter: "平均 ROI",
                  position: "insideEndTop",
                  color: "#1857d8",
                  fontSize: 10,
                },
              },
            ],
          }
        : undefined,
  }));

  chart.setOption(
    {
      animation: chartAnimation(),
      color: CHART_COLORS,
      tooltip: {
        trigger: "item",
        formatter: (params) =>
          `${escapeHtml(params.seriesName)}<br>` +
          `消耗：${escapeHtml(formatMetric(params.value[0], "currency"))}<br>` +
          `ROI：${escapeHtml(formatMetric(params.value[1], "multiple"))}`,
      },
      grid: { left: 50, right: 16, top: 32, bottom: 32, containLabel: true },
      xAxis: {
        type: "value",
        name: "消耗",
        nameTextStyle: { color: "#71807b", fontSize: 11 },
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "currency"),
        },
      },
      yAxis: {
        type: "value",
        name: "ROI",
        nameTextStyle: { color: "#71807b", fontSize: 11 },
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        splitLine: { lineStyle: { color: "#f0f2f5" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "multiple"),
        },
      },
      series,
    },
    true
  );
}

function renderRadarChart() {
  $("radarChartTitle").textContent = "综合能力画像";
  $("radarChartNote").textContent = "显示净成交 Top 5 组";
  renderAbilityRadar();
}

function renderDailyRadar() {
  if (!state.groups.length) {
    showEmptyChart("radarChartContainer", "暂无雷达数据");
    return;
  }

  const chart = initChart("radarChartContainer");
  if (!chart) return;

  const groups = [...state.groups].sort(
    (a, b) => (b.netRevenue || 0) - (a.netRevenue || 0)
  );
  const totalNet =
    groups.reduce((sum, group) => sum + (group.netRevenue || 0), 0) || 1;
  const topGroups = groups.slice(0, 5);
  const othersValue = groups
    .slice(5)
    .reduce((sum, group) => sum + (group.netRevenue || 0), 0);

  const pieData = topGroups.map((group, index) => ({
    value: group.netRevenue || 0,
    name: group.label,
    itemStyle: { color: CHART_COLORS[index % CHART_COLORS.length] },
  }));
  if (othersValue > 0) {
    pieData.push({ value: othersValue, name: "其他", itemStyle: { color: "#71807b" } });
  }

  const refundGroups = groups
    .filter((group) => (group.returnRate || 0) > 0)
    .sort((a, b) => (b.returnRate || 0) - (a.returnRate || 0))
    .slice(0, 6);
  const maxRefund = Math.max(
    ...refundGroups.map((group) => group.returnRate || 0),
    1
  );

  chart.setOption(
    {
      animation: chartAnimation(),
      tooltip: {
        trigger: "item",
        formatter: (params) => {
          if (params.seriesType === "pie") {
            return `${escapeHtml(params.name)}: ${escapeHtml(
              formatMetric(params.value, "currency")
            )} (${escapeHtml(formatMetric(params.percent, "ratio"))})`;
          }
          return `${escapeHtml(params.name)}: ${escapeHtml(
            formatMetric(params.value, "ratio")
          )}`;
        },
      },
      legend: { show: false },
      grid: [{ left: "52%", top: "16%", right: "6%", bottom: "10%" }],
      xAxis: [
        {
          type: "value",
          gridIndex: 0,
          show: false,
          max: maxRefund * 1.15,
        },
      ],
      yAxis: [
        {
          type: "category",
          gridIndex: 0,
          data: refundGroups.map((group) => group.label),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { fontSize: 11, color: "#42504c" },
        },
      ],
      series: [
        {
          name: "净成交占比",
          type: "pie",
          radius: ["40%", "65%"],
          center: ["26%", "50%"],
          data: pieData,
          label: {
            show: true,
            formatter: "{b}\n{d}%",
            fontSize: 10,
            color: "#42504c",
          },
          labelLine: { length: 8, length2: 6 },
        },
        {
          name: "退款率排行",
          type: "bar",
          xAxisIndex: 0,
          yAxisIndex: 0,
          data: refundGroups.map((group) => ({
            value: group.returnRate || 0,
            itemStyle: {
              color: (group.returnRate || 0) > 15 ? "#b73a3a" : "#9a6700",
            },
          })),
          barWidth: 14,
          label: {
            show: true,
            position: "right",
            formatter: "{c}%",
            fontSize: 10,
            color: "#42504c",
          },
        },
      ],
    },
    true
  );
}

function renderAbilityRadar() {
  if (!state.groups.length) {
    showEmptyChart("radarChartContainer", "暂无雷达数据");
    return;
  }

  const chart = initChart("radarChartContainer");
  if (!chart) return;

  const topGroups = [...state.groups]
    .sort((a, b) => (b.netRevenue || 0) - (a.netRevenue || 0))
    .slice(0, 5);

  const indicator = RADAR_DIMENSIONS.map((dimension) => ({
    name: dimension.label,
    max: Math.max(...topGroups.map((group) => group[dimension.key] ?? 0), 0.0001),
  }));

  const seriesData = topGroups.map((group, index) => ({
    value: RADAR_DIMENSIONS.map((dimension) => group[dimension.key] ?? 0),
    name: group.label,
    itemStyle: { color: CHART_COLORS[index % CHART_COLORS.length] },
    areaStyle: { opacity: 0.12 },
    lineStyle: { width: 2 },
    symbol: "circle",
    symbolSize: 4,
  }));

  chart.setOption(
    {
      animation: chartAnimation(),
      color: CHART_COLORS,
      tooltip: {},
      legend: {
        bottom: 0,
        textStyle: { fontSize: 11, color: "#42504c" },
        itemWidth: 10,
        itemHeight: 10,
      },
      radar: {
        indicator,
        radius: "58%",
        center: ["50%", "46%"],
        axisName: { color: "#42504c", fontSize: 11 },
        splitArea: {
          areaStyle: {
            color: ["#f7f6f1", "#ffffff"],
          },
        },
        splitLine: { lineStyle: { color: "#d7d4ca" } },
        axisLine: { lineStyle: { color: "#d7d4ca" } },
      },
      series: [{ type: "radar", data: seriesData }],
    },
    true
  );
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
