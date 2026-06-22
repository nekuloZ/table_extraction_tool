const $ = (id) => document.getElementById(id);

const metricMeta = {
  liveRevenue: { label: "直播间成交金额", kind: "currency", group: "core" },
  dealItems: { label: "成交件数", kind: "counter", group: "core" },
  dealPeople: { label: "成交人数", kind: "counter", group: "core" },
  clickConversionRate: {
    label: "商品点击-成交率（人数）",
    kind: "ratio",
    group: "core",
  },
  refundAmount: { label: "退款金额", kind: "currency", group: "core" },
  qianchuanSpend: { label: "千川消耗", kind: "currency", group: "core" },
  cumulativeViewers: { label: "累计观看人数", kind: "counter", group: "core" },
  exposureCount: { label: "曝光次数", kind: "counter", group: "core" },
  viewConversionRate: {
    label: "观看-成交率（人数）",
    kind: "ratio",
    group: "core",
  },
  exposureViewRate: {
    label: "曝光-观看率（次数）",
    kind: "ratio",
    group: "core",
    slot: "secondaryViewRate",
  },
  viewInteractionRate: {
    label: "观看-互动率（人数）",
    kind: "ratio",
    group: "core",
    slot: "secondaryViewRate",
  },
};

const state = {
  records: [],
  selectedId: null,
  uploading: false,
};

function shanghaiDate() {
  const parts = new Intl.DateTimeFormat("zh-CN", {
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

function formatTimestamp(value) {
  if (!value) return { time: "—", full: "—" };
  const date = new Date(value);
  return {
    time: new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date),
    full: new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date),
  };
}

function formatMetric(value, kind) {
  if (!Number.isFinite(value)) return "—";
  if (kind === "currency") {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: "CNY",
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (kind === "ratio") {
    return `${value.toLocaleString("zh-CN", { maximumFractionDigits: 4 })}%`;
  }
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 4 });
}

function formatSigned(value, kind) {
  const sign = value > 0 ? "+" : "";
  if (kind === "currency") {
    return `${sign}${formatMetric(value, kind)}`;
  }
  return `${sign}${value.toLocaleString("zh-CN", { maximumFractionDigits: 4 })}`;
}

function formatChange(change, kind) {
  if (!change) return { text: "未识别到上一条可比数据", className: "" };
  if (change.changeType === "percentage-point") {
    const sign = change.delta > 0 ? "+" : "";
    return {
      text: `${sign}${change.delta.toFixed(2)} pp`,
      className: change.delta > 0 ? "is-up" : change.delta < 0 ? "is-down" : "",
    };
  }
  if (change.changeType === "new") {
    return {
      text: `新增 ${formatSigned(change.delta, kind)}`,
      className: change.delta > 0 ? "is-up" : change.delta < 0 ? "is-down" : "",
    };
  }
  const rateSign = change.growthRate > 0 ? "+" : "";
  return {
    text: `${formatSigned(change.delta, kind)} · ${rateSign}${change.growthRate.toFixed(2)}%`,
    className:
      change.delta > 0 ? "is-up" : change.delta < 0 ? "is-down" : "",
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
}

function setUploadStatus(mode, status, detail = "") {
  const feedback = $("uploadFeedback");
  feedback.className = `upload-feedback${mode ? ` is-${mode}` : ""}`;
  $("uploadStatus").textContent = status;
  $("uploadDetail").textContent = detail;
}

function renderMetricGroup(group, targetId, snapshot, comparison) {
  const target = $(targetId);
  const candidates = Object.entries(metricMeta).filter(
    ([, meta]) => meta.group === group
  );
  const slots = new Map();
  for (const entry of candidates) {
    const [key, meta] = entry;
    const slot = meta.slot || key;
    const current = slots.get(slot);
    if (!current || (!snapshot?.metrics?.[current[0]] && snapshot?.metrics?.[key])) {
      slots.set(slot, entry);
    }
  }
  const entries = [...slots.values()];
  target.innerHTML = entries
    .map(([key, meta]) => {
      const metric = snapshot?.metrics?.[key];
      const change = formatChange(comparison?.[key], meta.kind);
      return `
        <article class="metric-card">
          <span class="metric-label" title="${escapeHtml(meta.label)}">${escapeHtml(meta.label)}</span>
          <strong class="metric-value">${metric ? escapeHtml(formatMetric(metric.value, meta.kind)) : "—"}</strong>
          <span class="metric-change ${change.className}">${metric ? escapeHtml(change.text) : "未识别"}</span>
        </article>
      `;
    })
    .join("");
}

function renderTextModule(targetId, texts, emptyText) {
  const target = $(targetId);
  const filtered = [...new Set((texts || []).filter(Boolean))];
  target.innerHTML = filtered.length
    ? filtered
        .map((text) => `<span class="ocr-line">${escapeHtml(text)}</span>`)
        .join("")
    : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
}

function renderChannelModule(table) {
  const target = $("channelModule");
  const rows = table?.rows || [];
  if (!rows.length) {
    target.innerHTML = '<div class="empty-state">暂无可用的渠道表格</div>';
    return;
  }

  target.innerHTML = `
    <div class="data-table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>渠道</th>
            <th>流量占比</th>
            <th>成交占比</th>
            <th>千次观看成交</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
                <tr>
                  <th scope="row">${escapeHtml(row.channel)}</th>
                  <td>${escapeHtml(row.trafficShare || "—")}</td>
                  <td>${escapeHtml(row.revenueShare || "—")}</td>
                  <td class="money-cell">${escapeHtml(row.revenuePerThousand || "—")}</td>
                </tr>
              `
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderProductModule(card) {
  const target = $("productModule");
  if (!card?.title && !Object.keys(card?.metrics || {}).length) {
    target.innerHTML = '<div class="empty-state">暂无可用的商品数据</div>';
    return;
  }

  const productMetrics = [
    ["recentRevenue", "近 5 分钟成交"],
    ["recentClicks", "近 5 分钟点击"],
    ["totalRevenue", "累计成交金额"],
    ["unpaidOrders", "未支付订单"],
  ];
  target.innerHTML = `
    <article class="product-card">
      <div class="product-card-heading">
        <div>
          <span class="eyebrow">当前商品</span>
          <h3>${escapeHtml(card.title || "商品名称未识别")}</h3>
        </div>
        <div class="product-badges">
          ${card.cartIndex ? `<span>购物车 ${escapeHtml(card.cartIndex)}</span>` : ""}
          ${card.stock ? `<span>库存 ${escapeHtml(card.stock)}</span>` : ""}
        </div>
      </div>
      <div class="product-metrics">
        ${productMetrics
          .map(
            ([key, label]) => `
              <div>
                <span>${label}</span>
                <strong>${escapeHtml(card.metrics?.[key] || "—")}</strong>
              </div>
            `
          )
          .join("")}
      </div>
    </article>
  `;
}

function renderTrendModule(summary) {
  const target = $("trendModule");
  const diagnostics = summary?.diagnostics || [];
  const hasContent =
    diagnostics.length ||
    summary?.timeRange ||
    summary?.series?.length ||
    summary?.timeLabels?.length;
  if (!hasContent) {
    target.innerHTML = '<div class="empty-state">暂无可用的趋势诊断</div>';
    return;
  }

  const start = summary.timeLabels?.[0];
  const end = summary.timeLabels?.[summary.timeLabels.length - 1];
  target.innerHTML = `
    ${
      diagnostics.length
        ? `<div class="diagnosis-callout">
            <span class="diagnosis-icon">!</span>
            <div>
              <strong>诊断提示</strong>
              ${diagnostics.map((text) => `<p>${escapeHtml(text)}</p>`).join("")}
            </div>
          </div>`
        : ""
    }
    <dl class="trend-facts">
      <div>
        <dt>观察范围</dt>
        <dd>${escapeHtml(summary.timeRange || "未识别")}</dd>
      </div>
      <div>
        <dt>流量来源</dt>
        <dd>${escapeHtml((summary.series || []).join("、") || "未识别")}</dd>
      </div>
      <div>
        <dt>图表时段</dt>
        <dd>${escapeHtml(start && end ? `${start} — ${end}` : "未识别")}</dd>
      </div>
    </dl>
    <p class="module-footnote">折线走势和分钟级细节请通过“查看原图与 OCR”核对。</p>
  `;
}

function renderSnapshot(record) {
  const { snapshot, comparison } = record || {};
  if (!snapshot) {
    $("snapshotTitle").textContent = "今天还没有快照";
    $("snapshotMeta").innerHTML = "";
    $("viewDetailsButton").disabled = true;
    $("baselineBadge").textContent = "等待数据";
    renderMetricGroup("core", "coreMetrics", null, {});
    renderChannelModule(null);
    renderProductModule(null);
    renderTrendModule(null);
    return;
  }

  const time = formatTimestamp(snapshot.uploadedAt);
  $("snapshotTitle").textContent = `${time.full} 快照`;
  $("snapshotMeta").innerHTML = `
    <span>来源 ${escapeHtml(snapshot.sourceIp || "未知")}</span>
    <span>${snapshot.imageWidth} × ${snapshot.imageHeight}</span>
    <span>OCR ${(snapshot.ocrElapsedMs / 1000).toFixed(2)}s</span>
  `;
  $("viewDetailsButton").disabled = false;
  $("baselineBadge").textContent =
    Object.keys(comparison || {}).length > 0 ? "对比上一张" : "当天基线";
  renderMetricGroup("core", "coreMetrics", snapshot, comparison);
  renderChannelModule(snapshot.modules?.channels?.table);
  renderProductModule(snapshot.modules?.products?.card);
  renderTrendModule(snapshot.modules?.trend?.summary);
}

function historySummary(record) {
  const revenue = record.snapshot.metrics?.liveRevenue;
  const change = record.comparison?.liveRevenue;
  if (!revenue) return "核心金额未识别";
  const formatted = formatMetric(revenue.value, "currency");
  if (!change) return `${formatted} · 基线`;
  const direction = change.delta > 0 ? "positive" : change.delta < 0 ? "negative" : "";
  return `${formatted} · <span class="${direction}">${escapeHtml(formatSigned(change.delta, "currency"))}</span>`;
}

function renderHistory() {
  $("historyCount").textContent = state.records.length;
  if (state.records.length === 0) {
    $("historyList").innerHTML =
      '<div class="empty-state">今天还没有上传记录</div>';
    renderSnapshot(null);
    return;
  }

  $("historyList").innerHTML = state.records
    .map((record) => {
      const { snapshot } = record;
      const time = formatTimestamp(snapshot.uploadedAt);
      return `
        <button class="history-item ${snapshot.id === state.selectedId ? "is-active" : ""}" type="button" data-id="${snapshot.id}">
          <span class="history-time">
            <strong>${escapeHtml(time.time)}</strong>
            <span>#${snapshot.id}</span>
          </span>
          <span class="history-summary">${historySummary(record)}</span>
          <span class="history-source">
            <span>${escapeHtml(snapshot.sourceIp || "未知 IP")}</span>
            <span>${snapshot.status === "success" ? "识别完成" : "识别失败"}</span>
          </span>
        </button>
      `;
    })
    .join("");

  document.querySelectorAll(".history-item").forEach((button) => {
    button.addEventListener("click", () => selectRecord(Number(button.dataset.id)));
  });
}

function selectRecord(id) {
  state.selectedId = id;
  const record = state.records.find((item) => item.snapshot.id === id);
  renderSnapshot(record);
  renderHistory();
}

async function loadHistory() {
  const date = $("historyDate").value;
  setUploadStatus("busy", "正在读取当天历史");
  try {
    state.records = await api(`/api/snapshots?date=${encodeURIComponent(date)}`);
    if (
      !state.selectedId ||
      !state.records.some((record) => record.snapshot.id === state.selectedId)
    ) {
      state.selectedId = state.records[0]?.snapshot.id || null;
    }
    renderHistory();
    renderSnapshot(
      state.records.find((record) => record.snapshot.id === state.selectedId)
    );
    setUploadStatus(
      "success",
      state.records.length ? "历史记录已更新" : "等待今天的第一张截图",
      `${state.records.length} 条记录`
    );
  } catch (error) {
    setUploadStatus("error", error.message);
  }
}

async function uploadFile(file) {
  if (state.uploading) return;
  if (!file || !["image/png", "image/jpeg"].includes(file.type)) {
    setUploadStatus("error", "请选择 PNG 或 JPEG 图片");
    return;
  }

  state.uploading = true;
  $("dropzone").classList.remove("is-paste-ready");
  $("uploadButton").disabled = true;
  $("pasteButton").disabled = true;
  $("selectedFile").textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
  setUploadStatus("busy", "正在上传原图", "随后进行整图 OCR");
  const formData = new FormData();
  formData.append("image", file);

  try {
    const result = await api("/api/snapshots", {
      method: "POST",
      body: formData,
    });
    setUploadStatus(
      "success",
      "识别并保存完成",
      `OCR ${(result.snapshot.ocrElapsedMs / 1000).toFixed(2)}s`
    );
    $("historyDate").value = result.snapshot.businessDate;
    state.selectedId = result.snapshot.id;
    await loadHistory();
  } catch (error) {
    setUploadStatus("error", error.message, "请检查图片清晰度后重试");
  } finally {
    state.uploading = false;
    $("uploadButton").disabled = false;
    $("pasteButton").disabled = false;
    $("fileInput").value = "";
  }
}

async function openDetails(id) {
  const dialog = $("detailDialog");
  const image = $("snapshotImage");
  const loading = $("imageLoading");
  image.classList.remove("is-ready");
  image.removeAttribute("src");
  loading.hidden = false;
  $("rawText").textContent = "正在读取 OCR 结果…";
  dialog.showModal();

  try {
    const [detail, imageResult] = await Promise.all([
      api(`/api/snapshots/${id}`),
      api(`/api/snapshots/${id}/image-url`),
    ]);
    const time = formatTimestamp(detail.snapshot.uploadedAt);
    $("dialogTitle").textContent = `${time.full} · #${detail.snapshot.id}`;
    const detections = detail.snapshot.ocrRaw?.TextDetections || [];
    $("rawText").textContent =
      detections.map((item) => item.DetectedText).filter(Boolean).join("\n") ||
      "没有原始文字";
    image.onload = () => {
      loading.hidden = true;
      image.classList.add("is-ready");
    };
    image.onerror = () => {
      loading.textContent = "原图加载失败，请稍后重试";
    };
    image.src = imageResult.url;
  } catch (error) {
    loading.textContent = error.message;
    $("rawText").textContent = error.message;
  }
}

$("historyDate").value = shanghaiDate();
$("historyDate").addEventListener("change", () => {
  state.selectedId = null;
  loadHistory();
});
$("refreshButton").addEventListener("click", loadHistory);

const dropzone = $("dropzone");
const fileInput = $("fileInput");
const pasteButton = $("pasteButton");

function clipboardFile(blob) {
  const extension = blob.type === "image/jpeg" ? "jpg" : "png";
  return new File([blob], `clipboard-${Date.now()}.${extension}`, {
    type: blob.type,
  });
}

function waitForPaste() {
  dropzone.classList.add("is-paste-ready");
  pasteButton.focus();
  setUploadStatus(
    "busy",
    "等待粘贴截图",
    "现在按 Ctrl+V（Mac 请按 ⌘V）"
  );
}

async function pasteFromClipboard() {
  waitForPaste();
  if (!navigator.clipboard?.read) return;

  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith("image/"));
      if (!imageType) continue;
      uploadFile(clipboardFile(await item.getType(imageType)));
      return;
    }
    setUploadStatus("error", "剪贴板中没有图片", "请先复制截图");
  } catch {
    // HTTP 页面或浏览器权限限制时，保留 Ctrl+V 粘贴方式。
  }
}

$("uploadButton").addEventListener("click", (event) => {
  event.stopPropagation();
  fileInput.click();
});
pasteButton.addEventListener("click", (event) => {
  event.stopPropagation();
  pasteFromClipboard();
});
dropzone.addEventListener("click", (event) => {
  if (event.target.closest("button")) return;
  dropzone.focus();
  waitForPaste();
});
dropzone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    waitForPaste();
  }
});
fileInput.addEventListener("change", () => uploadFile(fileInput.files[0]));
dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("is-dragging");
});
dropzone.addEventListener("dragleave", () =>
  dropzone.classList.remove("is-dragging")
);
dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("is-dragging");
  uploadFile(event.dataTransfer.files[0]);
});
window.addEventListener("paste", (event) => {
  const imageItem = [...(event.clipboardData?.items || [])].find(
    (item) => item.kind === "file" && item.type.startsWith("image/")
  );
  if (imageItem) {
    event.preventDefault();
    uploadFile(imageItem.getAsFile());
    return;
  }
  if (dropzone.classList.contains("is-paste-ready")) {
    setUploadStatus("error", "剪贴板中没有图片", "请先复制截图");
  }
});

$("historyList").addEventListener("dblclick", (event) => {
  const item = event.target.closest(".history-item");
  if (item) openDetails(Number(item.dataset.id));
});
$("snapshotTitle").addEventListener("click", () => {
  if (state.selectedId) openDetails(state.selectedId);
});
$("snapshotTitle").style.cursor = "pointer";
$("viewDetailsButton").addEventListener("click", () => {
  if (state.selectedId) openDetails(state.selectedId);
});

$("closeDialog").addEventListener("click", () => $("detailDialog").close());
$("detailDialog").addEventListener("click", (event) => {
  if (event.target === $("detailDialog")) $("detailDialog").close();
});

loadHistory();
