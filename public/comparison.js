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

const DEVIATION_MODES = [
  { key: "hourly", label: "每小时均值" },
  { key: "estimated", label: "估算曲线" },
];

const ABILITY_DIMENSIONS = [
  { key: "hourlyExposure", label: "流量", kind: "counter", higherBetter: true },
  { key: "viewConversionRate", label: "转化", kind: "ratio", higherBetter: true },
  { key: "averageOrderValue", label: "客单", kind: "currency", higherBetter: true },
  { key: "netRevenueRoi", label: "ROI", kind: "multiple", higherBetter: true },
  { key: "returnRate", label: "退款", kind: "ratio", higherBetter: false },
];

const HOURLY_EFFICIENCY_METRICS = [
  { key: "hourlyNetRevenue", label: "每小时净成交", kind: "currency" },
  { key: "hourlySpend", label: "每小时消耗", kind: "currency" },
  { key: "netRevenueRoi", label: "净成交 ROI", kind: "multiple" },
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
  deviationMode: "hourly",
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
  }

  const template = getTemplate();
  state.params = buildDefaultParams(template);
  applyRenderParams(url.searchParams);
  state.deviationMode = url.searchParams.get("deviationMode") || "hourly";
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
    state.deviationMode = "hourly";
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
      ${renderOutcomeMetric("客单价", aov, "currency")}
      ${renderOutcomeMetric("净成交 ROI", roi, "multiple")}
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
  $("radarChartNote").textContent = "按组内相对表现评分";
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
    .sort((a, b) => b.score - a.score)[0];

  container.classList.add("diagnostic-panel", "ability-matrix-panel");
  container.innerHTML = `
    <div class="diagnostic-summary">
      <strong>${best ? `${escapeHtml(best.group)}的${escapeHtml(best.label)}最突出` : "能力矩阵等待更多数据"}</strong>
      <span>每格为同场对比的 0-100 分，避免多条雷达线重叠。</span>
    </div>
    <div class="ability-matrix" role="table" aria-label="主播能力矩阵">
      <div class="ability-row ability-head" role="row">
        <span role="columnheader">主播</span>
        ${ABILITY_DIMENSIONS.map((dimension) => `<span role="columnheader">${escapeHtml(dimension.label)}</span>`).join("")}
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
      min: Math.min(...values, 0),
      max: Math.max(...values, 0),
    };
  });

  return groups.map((group) => ({
    label: group.label,
    scores: ABILITY_DIMENSIONS.map((dimension, index) => {
      const value = Number(group[dimension.key]);
      const range = ranges[index];
      let score = 50;
      if (Number.isFinite(value) && range.max > range.min) {
        score = ((value - range.min) / (range.max - range.min)) * 100;
      }
      if (!dimension.higherBetter) score = 100 - score;
      score = Math.max(0, Math.min(100, Math.round(score)));
      return {
        key: dimension.key,
        label: dimension.label,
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
  const tone = score.score >= 75 ? "good" : score.score >= 45 ? "warn" : "bad";
  return `
    <span class="ability-cell ${tone}" role="cell" title="${escapeHtml(score.label)} ${escapeHtml(formatMetric(score.value, score.kind))}">
      <b>${score.score}</b>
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
    .map((group) => ({
      label: group.label,
      spend: group.qianchuanSpend || 0,
      roi: group.netRevenueRoi || 0,
      netRevenue: group.netRevenue || 0,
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

  const data = points.map((point) => {
    const quadrant = classifyQuadrant(point, avgSpend, avgRoi);
    return {
      name: point.label,
      value: [point.spend, point.roi, point.netRevenue, quadrant.label],
      symbolSize: 14 + Math.sqrt(point.netRevenue / maxRevenue) * 18,
      itemStyle: {
        color: quadrant.color,
        borderColor: "#fff",
        borderWidth: 2,
        shadowBlur: 6,
        shadowColor: "rgba(16, 24, 40, 0.12)",
      },
      label: {
        show: true,
        formatter: point.label,
        position: point.spend >= avgSpend ? "left" : "right",
        color: "#283630",
        fontSize: 11,
        fontWeight: 800,
      },
    };
  });

  chart.setOption(
    {
      animation: chartAnimation(),
      tooltip: {
        trigger: "item",
        formatter: (params) =>
          `${escapeHtml(params.name)}<br>` +
          `消耗：${escapeHtml(formatMetric(params.value[0], "currency"))}<br>` +
          `ROI：${escapeHtml(formatMetric(params.value[1], "multiple"))}<br>` +
          `净成交：${escapeHtml(formatMetric(params.value[2], "currency"))}<br>` +
          `判断：${escapeHtml(params.value[3])}`,
      },
      grid: { left: 58, right: 28, top: 34, bottom: 42, containLabel: true },
      graphic: buildQuadrantGraphics(avgSpend, avgRoi, maxSpend * 1.08, maxRoi * 1.15),
      xAxis: {
        type: "value",
        name: "消耗",
        max: maxSpend * 1.08,
        nameTextStyle: { color: "#71807b", fontSize: 11, fontWeight: 700 },
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        splitLine: { lineStyle: { color: "#eef1f4" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "currency"),
        },
      },
      yAxis: {
        type: "value",
        name: "ROI",
        max: maxRoi * 1.15,
        nameTextStyle: { color: "#71807b", fontSize: 11, fontWeight: 700 },
        axisLine: { lineStyle: { color: "#d7d4ca" } },
        splitLine: { lineStyle: { color: "#eef1f4" } },
        axisLabel: {
          color: "#71807b",
          fontSize: 10,
          formatter: (value) => formatCompact(value, "multiple"),
        },
      },
      series: [
        {
          name: "主播效率",
          type: "scatter",
          data,
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { width: 1.5, type: "dashed", color: "#9aa7a2" },
            label: { color: "#5f6f69", fontSize: 10, fontWeight: 700 },
            data: [
              { xAxis: avgSpend, label: { formatter: "平均消耗" } },
              { yAxis: avgRoi, label: { formatter: "平均 ROI" } },
            ],
          },
        },
      ],
    },
    true
  );
}

function classifyQuadrant(point, avgSpend, avgRoi) {
  if (point.spend >= avgSpend && point.roi >= avgRoi) {
    return { label: "可放量", color: "#13795b" };
  }
  if (point.spend >= avgSpend && point.roi < avgRoi) {
    return { label: "重点复盘", color: "#b73a3a" };
  }
  if (point.spend < avgSpend && point.roi >= avgRoi) {
    return { label: "潜力主播", color: "#b57509" };
  }
  return { label: "低优先级", color: "#71807b" };
}

function buildQuadrantGraphics(avgSpend, avgRoi, maxSpend, maxRoi) {
  const labels = [
    { text: "潜力主播", left: "18%", top: "13%", color: "#8a5b00" },
    { text: "可放量", right: "8%", top: "13%", color: "#13795b" },
    { text: "低优先级", left: "18%", bottom: "13%", color: "#5f6f69" },
    { text: "重点复盘", right: "8%", bottom: "13%", color: "#b73a3a" },
  ];
  return labels.map((label) => ({
    type: "text",
    ...label,
    silent: true,
    style: {
      text: label.text,
      fill: label.color,
      font: "800 12px sans-serif",
      opacity: 0.74,
    },
  }));
}

function renderDeviationChart() {
  if (!state.groups.length) {
    showEmptyChart("deviationChartContainer", "暂无效率数据");
    return;
  }

  if (state.deviationMode === "estimated") {
    renderEstimatedCumulativeChart();
  } else {
    renderHourlyEfficiencyChart();
  }
}

function renderHourlyEfficiencyChart() {
  const chart = initChart("deviationChartContainer");
  if (!chart) return;

  const groups = [...state.groups].sort((a, b) => (b.hourlyNetRevenue || 0) - (a.hourlyNetRevenue || 0));
  const labels = groups.map((group) => group.label);
  const colors = ["#1857d8", "#f1683a", "#13795b"];
  const series = HOURLY_EFFICIENCY_METRICS.map((metric, index) => ({
    name: metric.label,
    type: "bar",
    xAxisIndex: metric.kind === "multiple" ? 1 : 0,
    data: groups.map((group) => group[metric.key] || 0),
    barMaxWidth: 14,
    itemStyle: {
      borderRadius: [0, 4, 4, 0],
      color: colors[index],
    },
  }));

  chart.setOption(
    {
      animation: chartAnimation(),
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) =>
          params
            .map((param) => {
              const metric = HOURLY_EFFICIENCY_METRICS[param.seriesIndex];
              return `${param.marker} ${escapeHtml(param.seriesName)}：${escapeHtml(formatMetric(param.value, metric.kind))}`;
            })
            .join("<br>"),
      },
      legend: {
        bottom: 0,
        textStyle: { fontSize: 11, color: "#42504c", fontWeight: 700 },
        itemWidth: 10,
        itemHeight: 10,
      },
      grid: { left: 82, right: 28, top: 34, bottom: 48, containLabel: true },
      xAxis: [
        {
          type: "value",
          name: "金额/小时",
          position: "bottom",
          nameTextStyle: { color: "#71807b", fontSize: 10, fontWeight: 700 },
          axisLine: { lineStyle: { color: "#d7d4ca" } },
          splitLine: { lineStyle: { color: "#eef1f4" } },
          axisLabel: { color: "#71807b", fontSize: 10, formatter: (value) => formatCompact(value, "currency") },
        },
        {
          type: "value",
          name: "ROI",
          position: "top",
          nameTextStyle: { color: "#13795b", fontSize: 10, fontWeight: 800 },
          axisLine: { lineStyle: { color: "#d7d4ca" } },
          splitLine: { show: false },
          axisLabel: { color: "#13795b", fontSize: 10, formatter: (value) => formatCompact(value, "multiple") },
        },
      ],
      yAxis: {
        type: "category",
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#283630", fontSize: 11, fontWeight: 800 },
      },
      series,
    },
    true
  );
}

function renderEstimatedCumulativeChart() {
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
