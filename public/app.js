const $ = (id) => document.getElementById(id);

const metricMeta = {
  liveRevenue: {
    label: "直播间成交金额",
    kind: "currency",
    group: "basic",
  },
  dealPeople: { label: "成交人数", kind: "counter", group: "basic" },
  dealItems: { label: "成交件数", kind: "counter", group: "basic" },
  cumulativeViewers: {
    label: "累计观看人数",
    kind: "counter",
    group: "basic",
  },
  exposureCount: { label: "曝光次数", kind: "counter", group: "basic" },
  refundAmount: { label: "退款金额", kind: "currency", group: "basic" },
  qianchuanSpend: {
    label: "千川消耗",
    kind: "currency",
    group: "basic",
  },
  netRevenue: {
    label: "净成交金额",
    kind: "currency",
    group: "basic",
    manual: true,
  },
  revenuePerThousandViews: {
    label: "千次观看成交金额",
    kind: "currency",
    group: "performance",
  },
  averageOrderValue: {
    label: "客单价",
    kind: "currency",
    group: "performance",
  },
  returnRate: { label: "退货率", kind: "ratio", group: "performance" },
  exposureEntryRate: {
    label: "曝光进入率（次数）",
    kind: "ratio",
    group: "performance",
  },
  viewConversionRate: {
    label: "观看-成交率（人数）",
    kind: "ratio",
    group: "performance",
  },
  paymentRoi: {
    label: "整体支付 ROI",
    kind: "multiple",
    group: "performance",
  },
  netRevenueRoi: {
    label: "净成交 ROI",
    kind: "multiple",
    group: "performance",
  },
  hourlyExposure: { label: "每小时曝光", kind: "counter", group: "hourly" },
  hourlyViewers: { label: "每小时观看", kind: "counter", group: "hourly" },
  hourlyOrders: { label: "每小时订单", kind: "counter", group: "hourly" },
  hourlyOrderPeople: {
    label: "每小时订单人数",
    kind: "counter",
    group: "hourly",
  },
  hourlyGmv: { label: "每小时 GMV", kind: "currency", group: "hourly" },
  hourlyNetRevenue: {
    label: "每小时净成交",
    kind: "currency",
    group: "hourly",
  },
  hourlySpend: { label: "每小时消耗", kind: "currency", group: "hourly" },
};

const statusMeta = {
  pending: { label: "待上传", tone: "neutral" },
  processing: { label: "识别中", tone: "info" },
  failed: { label: "识别失败", tone: "danger" },
  waiting_predecessor: { label: "等待前序", tone: "warning" },
  needs_review: { label: "待确认", tone: "warning" },
  completed: { label: "已完成", tone: "success" },
  not_started: { label: "未开播", tone: "muted" },
};

const state = {
  sheets: [],
  issues: [],
  selectedId: null,
  selectedRoom: "",
  rooms: [],
  streamers: [],
  uploading: false,
};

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

function minuteLabel(value, { compact = false } = {}) {
  const minute = Number(value);
  const day = Math.floor(minute / 1440);
  const withinDay = minute % 1440;
  const hour = Math.floor(withinDay / 60);
  const minutes = withinDay % 60;
  const time = `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  if (!day) return time;
  return compact ? `次日 ${time}` : `次日 ${time}`;
}

function timeRange(sheet) {
  return `${minuteLabel(sheet.startMinute)}–${minuteLabel(sheet.endMinute)}`;
}

function minuteToInput(value) {
  const minute = Number(value) % 1440;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(
    minute % 60
  ).padStart(2, "0")}`;
}

function inputToMinute(value) {
  const [hour, minute] = String(value || "").split(":").map(Number);
  return hour * 60 + minute;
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
    return `${number.toLocaleString("zh-CN", {
      maximumFractionDigits: 2,
    })}%`;
  }
  if (kind === "multiple") {
    return number.toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return number.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

function formatMetricInputValue(value, kind) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  if (kind === "counter") {
    return String(Math.round(number));
  }
  const maximumFractionDigits = kind === "currency" || kind === "ratio" || kind === "multiple" ? 2 : 4;
  return String(Number(number.toFixed(maximumFractionDigits)));
}

function showFeedback(message, mode = "success") {
  const target = $("pageFeedback");
  target.textContent = message;
  target.className = `schedule-feedback is-${mode}`;
  clearTimeout(showFeedback.timer);
  showFeedback.timer = setTimeout(() => {
    target.textContent = "";
    target.className = "schedule-feedback";
  }, 3600);
}

function setUploadStatus(mode, status, detail = "") {
  $("uploadFeedback").className = `upload-feedback${mode ? ` is-${mode}` : ""}`;
  $("uploadStatus").textContent = status;
  $("uploadDetail").textContent = detail;
}

function selectedSheet() {
  return state.sheets.find(
    (sheet) => Number(sheet.id) === Number(state.selectedId)
  );
}

function renderProgress() {
  const total = state.sheets.length;
  const processed = state.sheets.filter((sheet) =>
    ["completed", "not_started"].includes(sheet.status)
  ).length;
  const percent = total ? Math.round((processed / total) * 100) : 0;
  $("sheetProgress").textContent = `${processed} / ${total}`;
  $("progressBar").style.width = `${percent}%`;
  $("progressHint").textContent = total
    ? processed === total
      ? "当天有排班的数据单已全部收口"
      : `还有 ${total - processed} 条数据单需要处理`
    : "当天没有可生成的数据单";
  $("pageSummary").textContent = total
    ? `${total} 场排班 · ${processed} 场已处理`
    : "按排班顺序补齐每一场直播数据。";
}

function renderHostFilter() {
  const select = $("hostFilter");
  const current = select.value;
  const sheets = state.selectedRoom
    ? state.sheets.filter((sheet) => sheet.roomName === state.selectedRoom)
    : state.sheets;
  const hosts = [...new Set(sheets.map((sheet) => sheet.hostName).filter(Boolean))];
  select.innerHTML = [
    '<option value="">全部主播</option>',
    ...hosts.map(
      (host) =>
        `<option value="${escapeHtml(host)}">${escapeHtml(host)}</option>`
    ),
  ].join("");
  if (hosts.includes(current)) select.value = current;
}

function renderRoomTabs() {
  const target = $("roomTabs");
  const rooms = [...new Set(state.sheets.map((sheet) => sheet.roomName).filter(Boolean))];
  if (!rooms.length) {
    target.innerHTML = "";
    return;
  }
  const counts = new Map();
  for (const sheet of state.sheets) {
    counts.set(sheet.roomName, (counts.get(sheet.roomName) || 0) + 1);
  }
  const allCount = state.sheets.length;
  target.innerHTML = [
    `
      <button
        class="room-tab${state.selectedRoom === "" ? " is-active" : ""}"
        type="button"
        role="tab"
        aria-selected="${state.selectedRoom === ""}"
        data-room=""
      >
        <span>全部直播间</span>
        <span class="room-tab-count">${allCount}</span>
      </button>
    `,
    ...rooms.map((room) => {
      const active = state.selectedRoom === room;
      return `
        <button
          class="room-tab${active ? " is-active" : ""}"
          type="button"
          role="tab"
          aria-selected="${active}"
          data-room="${escapeHtml(room)}"
        >
          <span>${escapeHtml(room)}</span>
          <span class="room-tab-count">${counts.get(room) || 0}</span>
        </button>
      `;
    }),
  ].join("");
}

function filteredSheets() {
  const host = $("hostFilter").value;
  const status = $("statusFilter").value;
  return state.sheets.filter(
    (sheet) =>
      (!state.selectedRoom || sheet.roomName === state.selectedRoom) &&
      (!host || sheet.hostName === host) &&
      (!status || sheet.status === status)
  );
}

function renderIssues() {
  const target = $("generationIssues");
  if (!state.issues.length) {
    target.hidden = true;
    target.innerHTML = "";
    return;
  }
  target.hidden = false;
  target.innerHTML = `
    <strong>${state.issues.length} 条排班未生成数据单</strong>
    ${state.issues
      .map((issue) => `<span>${escapeHtml(issue.message)}</span>`)
      .join("")}
  `;
}

function renderSheetList() {
  renderRoomTabs();
  renderHostFilter();
  renderIssues();
  const sheets = filteredSheets();
  $("sheetCount").textContent = String(sheets.length);
  if (!state.sheets.length) {
    $("sheetList").innerHTML = `
      <div class="detail-empty compact">
        <strong>当天没有排班数据单</strong>
        <p>请先在“直播排班”中安排场次。</p>
        <a class="button button-secondary" href="/schedule">前往排班</a>
      </div>
    `;
    return;
  }
  if (!sheets.length) {
    $("sheetList").innerHTML =
      '<div class="empty-state">没有符合当前筛选条件的数据单</div>';
    return;
  }
  $("sheetList").innerHTML = sheets
    .map((sheet) => {
      const status = statusMeta[sheet.status] || statusMeta.pending;
      const selected = Number(sheet.id) === Number(state.selectedId);
      const continuation = sheet.predecessorSheetId
        ? '<span class="sheet-tag is-continuation">接播</span>'
        : "";
      return `
        <button
          class="sheet-list-item${selected ? " is-selected" : ""}"
          type="button"
          data-sheet-id="${sheet.id}"
          aria-pressed="${selected}"
        >
          <span class="sheet-time">${escapeHtml(timeRange(sheet))}</span>
          <span class="sheet-list-main">
            <strong>${escapeHtml(sheet.hostName)}</strong>
            <span>${escapeHtml(sheet.roomName)} · ${escapeHtml(sheet.accountName)}</span>
            <small>${escapeHtml(sheet.productName || "产品待识别")} · ${escapeHtml(sheet.operatorName || "运营未填写")}</small>
          </span>
          <span class="sheet-list-state">
            ${continuation}
            <span class="sheet-status is-${status.tone}">${status.label}</span>
          </span>
        </button>
      `;
    })
    .join("");
}

function activeMetrics(sheet) {
  return {
    ...(sheet.normalizedMetrics || {}),
    ...(sheet.calculatedMetrics || {}),
    ...(sheet.finalMetrics || {}),
  };
}

function metricEntries(sheet, group) {
  const source = activeMetrics(sheet);
  return Object.entries(metricMeta)
    .filter(([, meta]) => meta.group === group)
    .filter(([key]) => group === "basic" || source[key])
    .map(([key, meta]) => [key, meta, source[key] || null]);
}

function metricAuditStep(label, value, kind) {
  return `
    <span class="metric-audit-step">
      <small>${escapeHtml(label)}</small>
      <strong>${escapeHtml(formatMetric(value, kind))}</strong>
    </span>
  `;
}

function chunkEntries(entries, size) {
  const chunks = [];
  for (let index = 0; index < entries.length; index += size) {
    chunks.push(entries.slice(index, index + size));
  }
  return chunks;
}

function renderEditableMetrics(sheet) {
  const target = $("basicMetrics");
  const source = activeMetrics(sheet);
  const hasRecognition = Object.keys(source).length > 0;
  if (!hasRecognition) {
    target.innerHTML =
      '<div class="empty-state">上传截图后显示基础数据</div>';
    return;
  }
  const editable = !["processing", "waiting_predecessor", "not_started"].includes(
    sheet.status
  );
  const cells = metricEntries(sheet, "basic").map(
    ([key, meta, metric]) => {
      const normalizedMetric = sheet.normalizedMetrics?.[key];
      const calculatedMetric = sheet.calculatedMetrics?.[key];
      const calculatedValue = calculatedMetric?.value;
      const normalizedValue = normalizedMetric?.value;
      const inputValue = formatMetricInputValue(metric?.value, meta.kind);
      const calculatedInputValue = formatMetricInputValue(
        calculatedValue,
        meta.kind
      );
      const isAdjusted =
        sheet.manualOverrides &&
        Object.prototype.hasOwnProperty.call(sheet.manualOverrides, key);
      const isContinuation = Boolean(sheet.predecessorSheetId);
      const predecessorValue =
        isContinuation &&
        Number.isFinite(Number(normalizedValue)) &&
        Number.isFinite(Number(calculatedValue))
          ? Number((Number(normalizedValue) - Number(calculatedValue)).toFixed(4))
          : null;
      const sourceLabel = meta.manual
        ? "人工录入"
        : isAdjusted
          ? "已修正"
          : isContinuation
            ? "接播扣减"
            : "OCR";
      const expanded = isAdjusted || (meta.manual && !metric);
      const auditSteps = [];
      if (Number.isFinite(Number(normalizedValue))) {
        auditSteps.push(
          metricAuditStep(
            isContinuation ? "OCR 累计值" : "OCR 识别值",
            normalizedValue,
            meta.kind
          )
        );
      }
      if (
        predecessorValue !== null &&
        Number.isFinite(Number(predecessorValue))
      ) {
        auditSteps.push(
          metricAuditStep("前序确认值", predecessorValue, meta.kind)
        );
      }
      if (
        Number.isFinite(Number(calculatedValue)) &&
        (isContinuation || isAdjusted)
      ) {
        auditSteps.push(
          metricAuditStep("系统计算值", calculatedValue, meta.kind)
        );
      }
      if (!auditSteps.length) {
        auditSteps.push(
          `<span class="metric-audit-note">${meta.manual ? "该指标由运营人工录入。" : "当前没有可核对的识别值。"}</span>`
        );
      }
      return {
        summary: `
          <button
            class="metric-review-cell${isAdjusted ? " is-adjusted" : ""}${expanded ? " is-expanded" : ""}"
            type="button"
            data-review-key="${key}"
            aria-expanded="${expanded}"
            aria-label="${expanded ? "收起" : "展开"}${escapeHtml(meta.label)}核对明细"
          >
            <span class="metric-review-cell-heading">
              <strong>${escapeHtml(meta.label)}</strong>
              <span class="metric-source is-${isAdjusted ? "adjusted" : meta.manual ? "manual" : isContinuation ? "continuation" : "ocr"}">${sourceLabel}</span>
            </span>
            <span class="metric-review-cell-result">
              <span class="metric-review-value">${escapeHtml(formatMetric(metric?.value, meta.kind))}</span>
              <span class="metric-review-toggle" aria-hidden="true">⌄</span>
            </span>
          </button>
        `,
        detail: `
          <div class="metric-review-detail" data-detail-key="${key}" ${expanded ? "" : "hidden"}>
            <div class="metric-audit-panel">
              <div class="metric-audit-flow">${auditSteps.join('<span class="metric-audit-operator">→</span>')}</div>
              <label class="metric-final-editor">
                <span>最终保存值</span>
                <span class="metric-input-wrap">
                  ${meta.kind === "currency" ? '<i aria-hidden="true">¥</i>' : ""}
                  <input
                    type="number"
                    step="any"
                    value="${inputValue}"
                    data-metric-key="${key}"
                    data-calculated-value="${calculatedInputValue}"
                    data-has-calculated="${Number.isFinite(calculatedValue)}"
                    aria-label="${escapeHtml(meta.label)}最终保存值"
                    placeholder="${meta.manual ? "请输入" : "未识别"}"
                    ${meta.manual ? "required" : ""}
                    ${editable ? "" : "disabled"}
                  />
                  ${meta.kind === "ratio" ? '<i aria-hidden="true">%</i>' : ""}
                </span>
              </label>
            </div>
          </div>
        `,
      };
    }
  );
  target.innerHTML = `
    <div class="metric-review-matrix">
      ${chunkEntries(cells, 1)
        .map(
          (row) => `
            <div class="metric-review-matrix-row">
              ${row.map((cell) => cell.summary).join("")}
              ${row.map((cell) => cell.detail).join("")}
            </div>
          `
        )
        .join("")}
    </div>
  `;
  target.onclick = (event) => {
    const cell = event.target.closest(".metric-review-cell");
    if (!cell || !target.contains(cell)) return;
    const row = cell.closest(".metric-review-matrix-row");
    const detail = row.querySelector(
      `[data-detail-key="${cell.dataset.reviewKey}"]`
    );
    const expanded = cell.getAttribute("aria-expanded") === "true";
    cell.setAttribute("aria-expanded", String(!expanded));
    cell.setAttribute(
      "aria-label",
      `${expanded ? "展开" : "收起"}${cell.querySelector("strong").textContent}核对明细`
    );
    cell.classList.toggle("is-expanded", !expanded);
    detail.hidden = expanded;
  };
}

function renderReadonlyMetrics(sheet, group, targetId, emptyText) {
  const target = $(targetId);
  const entries = metricEntries(sheet, group);
  target.innerHTML = entries.length
    ? `
      <div class="metric-result-matrix">
        ${entries
          .map(
            ([, meta, metric]) => `
              <div class="metric-result-cell">
                <span>${escapeHtml(meta.label)}</span>
                <strong>${escapeHtml(formatMetric(metric.value, meta.kind))}</strong>
              </div>
            `
          )
          .join("")}
      </div>
    `
    : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
}

function renderMetrics(sheet) {
  const durationHours = (sheet.endMinute - sheet.startMinute) / 60;
  $("hourlyDurationBadge").textContent = `${durationHours.toLocaleString("zh-CN", {
    maximumFractionDigits: 2,
  })} 小时`;
  renderEditableMetrics(sheet);
  renderReadonlyMetrics(
    sheet,
    "performance",
    "performanceMetrics",
    "基础数据完整后自动计算"
  );
  renderReadonlyMetrics(
    sheet,
    "hourly",
    "hourlyMetrics",
    "基础数据完整后自动计算"
  );
}

function renderDetail() {
  const sheet = selectedSheet();
  $("detailEmpty").hidden = Boolean(sheet);
  $("detailContent").hidden = !sheet;
  if (!sheet) return;

  const status = statusMeta[sheet.status] || statusMeta.pending;
  $("detailTime").textContent = timeRange(sheet);
  $("detailStatus").className = `sheet-status is-${status.tone}`;
  $("detailStatus").textContent = status.label;
  $("detailTitle").textContent = `${sheet.hostName} · ${sheet.roomName}`;
  $("detailMeta").textContent = [
    sheet.accountName,
    sheet.operatorName || "运营未填写",
    sheet.productName || "产品待识别",
  ].join(" · ");

  const predecessor = state.sheets.find(
    (item) => Number(item.id) === Number(sheet.predecessorSheetId)
  );
  const continuationNotice = $("continuationNotice");
  if (sheet.predecessorSheetId) {
    continuationNotice.hidden = false;
    continuationNotice.innerHTML = `
      <strong>接播数据单</strong>
      <span>累计指标将扣减${predecessor ? `前一场 ${escapeHtml(predecessor.hostName)}（${escapeHtml(timeRange(predecessor))}）` : "前序数据单"}的最终值。</span>
    `;
  } else {
    continuationNotice.hidden = true;
  }

  const warningNotice = $("warningNotice");
  const warnings = sheet.calculationWarnings || [];
  if (sheet.upstreamChanged || warnings.length) {
    warningNotice.hidden = false;
    warningNotice.innerHTML = [
      sheet.upstreamChanged
        ? "<strong>前序数据已变化，请重新核对本场结果。</strong>"
        : "",
      ...warnings.map((warning) => `<span>${escapeHtml(warning.message)}</span>`),
    ].join("");
  } else {
    warningNotice.hidden = true;
  }

  const hasSnapshot = Boolean(sheet.currentSnapshotId);
  $("uploadTitle").textContent = hasSnapshot
    ? "重新上传这场直播的截图"
    : "选择这场直播的截图";
  $("selectedFile").textContent = hasSnapshot
    ? "当前已有识别结果，重新上传会替换当前结果"
    : "支持 PNG、JPEG，最低 600 × 400";
  $("viewImageButton").disabled = !hasSnapshot;
  $("notStartedButton").disabled =
    state.uploading || sheet.status === "processing";
  const canConfirm =
    Object.keys(sheet.calculatedMetrics || {}).length > 0 &&
    !["processing", "waiting_predecessor", "not_started"].includes(sheet.status);
  $("confirmButton").disabled = !canConfirm || state.uploading;
  $("confirmButton").textContent =
    sheet.status === "completed" ? "保存修正" : "确认并完成";
  $("saveHint").textContent =
    sheet.status === "waiting_predecessor"
      ? "前序数据确认后会自动计算"
      : sheet.status === "completed"
        ? "已完成，可再次修正"
        : "确认后计入当天完成进度";

  if (sheet.status === "failed") {
    setUploadStatus("error", "上次识别失败", "请重新上传清晰原图");
  } else if (sheet.status === "processing") {
    setUploadStatus("busy", "正在识别", "通常需要几秒钟");
  } else if (hasSnapshot) {
    setUploadStatus("success", "截图已识别", "请核对下方指标");
  } else {
    setUploadStatus("", "等待上传");
  }
  renderMetrics(sheet);
}

function renderAll() {
  renderProgress();
  renderSheetList();
  renderDetail();
}

function applyFilters() {
  const visible = filteredSheets();
  if (
    !visible.some(
      (sheet) => Number(sheet.id) === Number(state.selectedId)
    )
  ) {
    state.selectedId = visible[0]?.id || null;
  }
  renderSheetList();
  renderDetail();
}

async function loadDay({ preserveSelection = true } = {}) {
  const date = $("historyDate").value;
  $("sheetList").innerHTML =
    '<div class="timeline-loading">正在生成当天数据单…</div>';
  try {
    const result = await api(
      `/api/live-data-sheets?date=${encodeURIComponent(date)}`
    );
    state.sheets = result.sheets || [];
    state.issues = result.issues || [];
    const rooms = [...new Set(state.sheets.map((sheet) => sheet.roomName).filter(Boolean))];
    if (state.selectedRoom && !rooms.includes(state.selectedRoom)) {
      state.selectedRoom = "";
    }
    const selectionStillExists = state.sheets.some(
      (sheet) => Number(sheet.id) === Number(state.selectedId)
    );
    if (!preserveSelection || !selectionStillExists) {
      state.selectedId =
        state.sheets.find(
          (sheet) => !["completed", "not_started"].includes(sheet.status)
        )?.id ||
        state.sheets[0]?.id ||
        null;
    }
    renderAll();
  } catch (error) {
    state.sheets = [];
    state.issues = [];
    $("sheetList").innerHTML = `
      <div class="detail-empty compact">
        <strong>数据单加载失败</strong>
        <p>${escapeHtml(error.message)}，请检查网络后重试。</p>
        <button class="button button-secondary" type="button" data-action="retry">重新加载</button>
      </div>
    `;
    renderProgress();
    renderDetail();
  }
}

async function loadDictionaries() {
  try {
    const [rooms, streamers] = await Promise.all([
      api("/api/schedules/rooms"),
      api("/api/schedules/streamers"),
    ]);
    state.rooms = rooms || [];
    state.streamers = (streamers || []).filter((streamer) => streamer.isActive);
  } catch {
    state.rooms = [];
    state.streamers = [];
  }
}

async function uploadFile(file) {
  const sheet = selectedSheet();
  if (!sheet || !file || state.uploading) return;
  if (!["image/png", "image/jpeg"].includes(file.type)) {
    setUploadStatus("error", "文件格式不支持", "请选择 PNG 或 JPEG");
    return;
  }
  state.uploading = true;
  $("uploadButton").disabled = true;
  $("pasteButton").disabled = true;
  $("confirmButton").disabled = true;
  setUploadStatus("busy", "正在上传并识别", file.name || "剪贴板截图");
  const form = new FormData();
  form.append("image", file, file.name || "clipboard.png");
  try {
    await api(`/api/live-data-sheets/${sheet.id}/upload`, {
      method: "POST",
      body: form,
    });
    showFeedback("截图识别完成，请核对真实指标");
    await loadDay();
  } catch (error) {
    setUploadStatus("error", "上传或识别失败", error.message);
  } finally {
    state.uploading = false;
    $("uploadButton").disabled = false;
    $("pasteButton").disabled = false;
    renderDetail();
  }
}

async function pasteFromClipboard() {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith("image/"));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      await uploadFile(
        new File([blob], "clipboard.png", { type: imageType })
      );
      return;
    }
    throw new Error("剪贴板中没有图片");
  } catch (error) {
    setUploadStatus(
      "error",
      "无法直接读取剪贴板",
      `${error.message}，也可以在页面按 Ctrl+V`
    );
  }
}

function collectManualOverrides(sheet) {
  const overrides = {};
  document
    .querySelectorAll("[data-metric-key]")
    .forEach((input) => {
      if (input.value === "") return;
      const value = Number(input.value);
      const hasCalculated = input.dataset.hasCalculated === "true";
      const calculated = hasCalculated
        ? Number(input.dataset.calculatedValue)
        : null;
      if (
        Number.isFinite(value) &&
        (!hasCalculated || value !== calculated)
      ) {
        overrides[input.dataset.metricKey] = value;
      }
    });
  return {
    ...sheet.manualOverrides,
    ...overrides,
  };
}

async function confirmSelected() {
  const sheet = selectedSheet();
  if (!sheet) return;
  const button = $("confirmButton");
  button.disabled = true;
  button.textContent = "正在保存…";
  try {
    await api(`/api/live-data-sheets/${sheet.id}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        manualOverrides: collectManualOverrides(sheet),
      }),
    });
    showFeedback("数据单已完成");
    await loadDay();
  } catch (error) {
    showFeedback(error.message, "error");
    renderDetail();
  }
}

function fillSelect(select, items, current, valueKey, labelKey) {
  const values = items.map((item) => ({
    value: String(item[valueKey]),
    label: String(item[labelKey]),
  }));
  if (current && !values.some((item) => item.value === current)) {
    values.unshift({ value: current, label: current });
  }
  select.innerHTML = values
    .map(
      (item) =>
        `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`
    )
    .join("");
  select.value = current;
}

function openContextDialog() {
  const sheet = selectedSheet();
  if (!sheet) return;
  fillSelect($("contextRoom"), state.rooms, sheet.roomName, "name", "name");
  fillSelect(
    $("contextHost"),
    state.streamers,
    sheet.hostName,
    "name",
    "name"
  );
  $("contextAccount").value = sheet.accountName;
  $("contextOperator").value = sheet.operatorName;
  $("contextProduct").value = sheet.productName;
  $("contextStart").value = minuteToInput(sheet.startMinute);
  $("contextEnd").value = minuteToInput(sheet.endMinute);
  $("contextNotes").value = sheet.notes || "";
  $("contextContinuation").value = sheet.continuationMode || "auto";
  const candidates = state.sheets.filter(
    (item) =>
      item.id !== sheet.id &&
      item.roomName === sheet.roomName &&
      item.accountName === sheet.accountName &&
      item.startMinute < sheet.startMinute
  );
  $("contextPredecessor").innerHTML = candidates
    .map(
      (item) =>
        `<option value="${item.id}">${escapeHtml(timeRange(item))} · ${escapeHtml(item.hostName)}</option>`
    )
    .join("");
  if (sheet.predecessorSheetId) {
    $("contextPredecessor").value = String(sheet.predecessorSheetId);
  }
  togglePredecessorField();
  $("contextDialog").showModal();
}

function togglePredecessorField() {
  $("predecessorField").hidden =
    $("contextContinuation").value !== "manual_yes";
}

async function saveContext(event) {
  event.preventDefault();
  const sheet = selectedSheet();
  if (!sheet) return;
  let startMinute = inputToMinute($("contextStart").value);
  let endMinute = inputToMinute($("contextEnd").value);
  if (endMinute <= startMinute) endMinute += 1440;
  const button = $("saveContextButton");
  button.disabled = true;
  button.textContent = "正在保存…";
  try {
    await api(`/api/live-data-sheets/${sheet.id}/context`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomName: $("contextRoom").value,
        hostName: $("contextHost").value,
        accountName: $("contextAccount").value,
        operatorName: $("contextOperator").value,
        productName: $("contextProduct").value,
        startMinute,
        endMinute,
        notes: $("contextNotes").value,
      }),
    });
    const mode = $("contextContinuation").value;
    await api(`/api/live-data-sheets/${sheet.id}/continuation`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        predecessorSheetId:
          mode === "manual_yes" ? Number($("contextPredecessor").value) : null,
      }),
    });
    $("contextDialog").close();
    showFeedback("数据单实际信息已更新");
    await loadDay();
  } catch (error) {
    showFeedback(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "保存调整";
  }
}

async function markNotStarted(event) {
  event.preventDefault();
  const sheet = selectedSheet();
  if (!sheet) return;
  try {
    await api(`/api/live-data-sheets/${sheet.id}/not-started`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: $("notStartedReason").value,
        notes: $("notStartedNotes").value,
      }),
    });
    $("notStartedDialog").close();
    event.target.reset();
    showFeedback("已标记未开播，计入当天完成进度");
    await loadDay();
  } catch (error) {
    showFeedback(error.message, "error");
  }
}

function openImage() {
  const sheet = selectedSheet();
  if (!sheet?.currentSnapshotId) return;
  $("imageLoading").hidden = false;
  $("snapshotImage").removeAttribute("src");
  $("snapshotImage").src = `/api/snapshots/${sheet.currentSnapshotId}/image`;
  $("imageDialog").showModal();
}

function bindEvents() {
  $("historyDate").addEventListener("change", () =>
    loadDay({ preserveSelection: false })
  );
  $("previousDateButton").addEventListener("click", () => {
    $("historyDate").value = addDays($("historyDate").value, -1);
    loadDay({ preserveSelection: false });
  });
  $("nextDateButton").addEventListener("click", () => {
    $("historyDate").value = addDays($("historyDate").value, 1);
    loadDay({ preserveSelection: false });
  });
  $("todayButton").addEventListener("click", () => {
    $("historyDate").value = shanghaiDate();
    loadDay({ preserveSelection: false });
  });
  $("refreshButton").addEventListener("click", () => loadDay());
  ["hostFilter", "statusFilter"].forEach((id) =>
    $(id).addEventListener("change", applyFilters)
  );
  $("roomTabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-room]");
    if (!tab) return;
    state.selectedRoom = tab.dataset.room || "";
    $("hostFilter").value = "";
    applyFilters();
  });
  $("sheetList").addEventListener("click", (event) => {
    const retry = event.target.closest('[data-action="retry"]');
    if (retry) {
      loadDay();
      return;
    }
    const item = event.target.closest("[data-sheet-id]");
    if (!item) return;
    state.selectedId = Number(item.dataset.sheetId);
    renderSheetList();
    renderDetail();
  });

  $("uploadButton").addEventListener("click", () => $("fileInput").click());
  $("dropzone").addEventListener("click", (event) => {
    if (!event.target.closest("button")) $("fileInput").click();
  });
  $("dropzone").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("fileInput").click();
    }
  });
  $("fileInput").addEventListener("change", (event) => {
    uploadFile(event.target.files[0]);
    event.target.value = "";
  });
  $("pasteButton").addEventListener("click", pasteFromClipboard);
  document.addEventListener("paste", (event) => {
    const file = [...(event.clipboardData?.files || [])].find((item) =>
      item.type.startsWith("image/")
    );
    if (file) {
      event.preventDefault();
      uploadFile(file);
    }
  });
  ["dragenter", "dragover"].forEach((type) =>
    $("dropzone").addEventListener(type, (event) => {
      event.preventDefault();
      $("dropzone").classList.add("is-dragging");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    $("dropzone").addEventListener(type, (event) => {
      event.preventDefault();
      $("dropzone").classList.remove("is-dragging");
    })
  );
  $("dropzone").addEventListener("drop", (event) =>
    uploadFile(event.dataTransfer.files[0])
  );

  $("confirmButton").addEventListener("click", confirmSelected);
  $("notStartedButton").addEventListener("click", () =>
    $("notStartedDialog").showModal()
  );
  $("editContextButton").addEventListener("click", openContextDialog);
  $("contextContinuation").addEventListener("change", togglePredecessorField);
  $("contextForm").addEventListener("submit", saveContext);
  $("notStartedForm").addEventListener("submit", markNotStarted);
  $("viewImageButton").addEventListener("click", openImage);
  $("snapshotImage").addEventListener("load", () => {
    $("imageLoading").hidden = true;
  });
  $("snapshotImage").addEventListener("error", () => {
    $("imageLoading").textContent = "图片读取失败，请稍后重试";
  });
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => $(button.dataset.closeDialog).close());
  });
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });
}

async function initialize() {
  $("historyDate").value = shanghaiDate();
  bindEvents();
  await loadDictionaries();
  await loadDay({ preserveSelection: false });
}

initialize();
