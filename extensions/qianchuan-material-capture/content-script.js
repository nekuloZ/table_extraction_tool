const TAB_LABELS = {
  live_room: ["直播间画面", "直播间"],
  video: ["视频"],
};

const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const AUTO_CAPTURE_INTERVAL_MS = 60 * 60 * 1000;

const MATERIAL_COLUMNS = {
  video: {
    materialInfo: 1,
    reviewStatus: 3,
    materialSuggestion: 4,
    tags: 5,
    legacyVideoData: 6,
    chaseStatus: 7,
    videoType: 8,
    createdAt: 9,
    impressions: 10,
    clicks: 11,
    clickRate: 12,
    conversionRate: 13,
    orders: 14,
    revenue: 15,
    revenueShare: 16,
    spend: 17,
    spendShare: 18,
    cpm: 19,
    payRoi: 20,
    averageOrderValue: 21,
    costPerOrder: 22,
    thousandImpressionRevenue: 23,
    thousandImpressionOrders: 24,
    netRoi: 30,
    oneHourRefundRate: 35,
  },
  live_room: {
    materialInfo: 1,
    impressions: 3,
    clicks: 4,
    clickRate: 5,
    conversionRate: 6,
    orders: 7,
    revenue: 8,
    revenueShare: 9,
    spend: 10,
    spendShare: 11,
    payRoi: 13,
    averageOrderValue: 14,
    costPerOrder: 15,
    thousandImpressionRevenue: 16,
    thousandImpressionOrders: 17,
    netRoi: 23,
    oneHourRefundRate: 28,
  },
};

const DEFAULT_MATERIAL_COLUMNS = MATERIAL_COLUMNS.video;

let captureRunning = false;
let lastCompletedTaskId = null;
let labStartTimer = null;
let labIntervalTimer = null;
let labRunning = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextAlignedCaptureDelay(intervalMs, nowMs = Date.now()) {
  const safeIntervalMs = Math.max(60 * 1000, Number(intervalMs || 0));
  const remainder = nowMs % safeIntervalMs;
  return remainder === 0 ? 0 : safeIntervalMs - remainder;
}

function formatClockTime(date) {
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function clearCaptureLabTimers() {
  if (labStartTimer) window.clearTimeout(labStartTimer);
  if (labIntervalTimer) window.clearInterval(labIntervalTimer);
  labStartTimer = null;
  labIntervalTimer = null;
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || "插件消息处理失败"));
        return;
      }
      resolve(response);
    });
  });
}

function isQianchuanCapturePage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/uni-prom/detail")
  );
}

function pageMatchesTask(task = {}) {
  if (!task.qianchuanUrl) return false;
  try {
    const current = new URL(location.href);
    const target = new URL(task.qianchuanUrl);
    const currentAdId = current.searchParams.get("adId");
    const targetAdId = target.searchParams.get("adId");
    return (
      current.hostname === "qianchuan.jinritemai.com" &&
      current.hostname === target.hostname &&
      current.pathname === target.pathname &&
      Boolean(currentAdId) &&
      currentAdId === targetAdId
    );
  } catch {
    return false;
  }
}

function visibleText(element) {
  return Array.from(element.querySelectorAll("*"))
    .filter((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden";
    })
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function isVisible(element) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== "none" &&
    style.visibility !== "hidden"
  );
}

function cellText(cell) {
  return String(cell?.innerText || cell?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function comparableText(value) {
  return String(value || "")
    .replace(/[↑↓↕▲▼△▽]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function columnsForTab(tabType) {
  return MATERIAL_COLUMNS[tabType] || DEFAULT_MATERIAL_COLUMNS;
}

function materialInfoIndex(cells, columns) {
  const fixed = Number(columns.materialInfo);
  if (splitMaterialInfo(cells[fixed])) return fixed;
  return cells.findIndex((cell) => Boolean(splitMaterialInfo(cell)));
}

function splitMaterialInfo(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/素材\s*ID[:：]\s*([0-9A-Za-z_-]+)/i);
  if (!match) return null;
  return {
    materialId: match[1],
    title: text.slice(0, match.index).trim(),
  };
}

function hashText(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function valueAt(cells, key, columns, offset = 0) {
  const index = columns[key];
  if (!Number.isFinite(index)) return "";
  return cells[index + offset] || "";
}

function recordWithMetricCells(cells, tabType, material, offset) {
  const columns = columnsForTab(tabType);

  return {
    tabType,
    materialId: material.materialId,
    title: material.title,
    reviewStatus: valueAt(cells, "reviewStatus", columns, offset),
    materialSuggestion: valueAt(cells, "materialSuggestion", columns, offset),
    tags: valueAt(cells, "tags", columns, offset),
    legacyVideoData: valueAt(cells, "legacyVideoData", columns, offset),
    chaseStatus: valueAt(cells, "chaseStatus", columns, offset),
    videoType: valueAt(cells, "videoType", columns, offset),
    createdAt: valueAt(cells, "createdAt", columns, offset),
    impressions: valueAt(cells, "impressions", columns, offset),
    clicks: valueAt(cells, "clicks", columns, offset),
    clickRate: valueAt(cells, "clickRate", columns, offset),
    conversionRate: valueAt(cells, "conversionRate", columns, offset),
    orders: valueAt(cells, "orders", columns, offset),
    revenue: valueAt(cells, "revenue", columns, offset),
    revenueShare: valueAt(cells, "revenueShare", columns, offset),
    spend: valueAt(cells, "spend", columns, offset),
    spendShare: valueAt(cells, "spendShare", columns, offset),
    cpm: valueAt(cells, "cpm", columns, offset),
    payRoi: valueAt(cells, "payRoi", columns, offset),
    averageOrderValue: valueAt(cells, "averageOrderValue", columns, offset),
    costPerOrder: valueAt(cells, "costPerOrder", columns, offset),
    thousandImpressionRevenue: valueAt(
      cells,
      "thousandImpressionRevenue",
      columns,
      offset
    ),
    thousandImpressionOrders: valueAt(
      cells,
      "thousandImpressionOrders",
      columns,
      offset
    ),
    netRoi: valueAt(cells, "netRoi", columns, offset),
    oneHourRefundRate: valueAt(cells, "oneHourRefundRate", columns, offset),
    rawCells: cells,
  };
}

function recordFromVideoCells(cells, tabType) {
  const columns = columnsForTab(tabType);
  const infoIndex = materialInfoIndex(cells, columns);
  if (infoIndex < 0) return null;

  const material = splitMaterialInfo(cells[infoIndex]);
  if (!material) return null;
  const offset = infoIndex - Number(columns.materialInfo || 0);
  return recordWithMetricCells(cells, tabType, material, offset);
}

function isSummaryOrHeaderRow(cells) {
  const text = comparableText(cells.join(" "));
  if (!text) return true;
  if (/^共\d+/.test(text) || /条记录$/.test(text)) return true;
  return /^(视频|直播间画面|操作|审核状态|素材建议|标签|创建时间|整体展现)/.test(
    text
  );
}

function cleanLiveRoomTitle(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const compact = comparableText(text);
  if (!compact || compact === "-" || compact === "—") return "";
  if (/^\d+(\.\d+)?%?$/.test(compact)) return "";
  if (/^(分析|追投|编辑|操作|审核通过|未追投|已暂停|自选投放视频)$/.test(compact)) {
    return "";
  }
  if (
    /^(直播间画面|视频|审核状态|素材建议|标签|创建时间|整体|基础|用户|成交|消耗|ROI|千次)/.test(
      compact
    )
  ) {
    return "";
  }
  if (/^共\d+/.test(compact) || /条记录$/.test(compact)) return "";
  return text;
}

function liveRoomMaterialInfo(cells, columns) {
  const idIndex = materialInfoIndex(cells, columns);
  if (idIndex >= 0) {
    const material = splitMaterialInfo(cells[idIndex]);
    if (material) return { ...material, index: idIndex, generated: false };
  }

  const fixed = Number(columns.materialInfo);
  const fixedTitle = cleanLiveRoomTitle(cells[fixed]);
  if (fixedTitle) {
    return {
      index: fixed,
      materialId: `live_room:${hashText(fixedTitle)}`,
      title: fixedTitle,
      generated: true,
    };
  }

  const index = cells.findIndex((cell) => cleanLiveRoomTitle(cell));
  if (index < 0) return null;
  const title = cleanLiveRoomTitle(cells[index]);
  return {
    index,
    materialId: `live_room:${hashText(title || cells.join("|"))}`,
    title,
    generated: true,
  };
}

function recordFromLiveRoomCells(cells, tabType) {
  if (isSummaryOrHeaderRow(cells)) return null;
  const columns = columnsForTab(tabType);
  const material = liveRoomMaterialInfo(cells, columns);
  if (!material) return null;
  const offset = material.index - Number(columns.materialInfo || 0);
  const record = recordWithMetricCells(cells, tabType, material, offset);
  record.materialIdSource = material.generated ? "generated_from_live_room" : "native";
  return record;
}

function recordFromMaterialCells(cells, tabType) {
  if (tabType === "live_room") return recordFromLiveRoomCells(cells, tabType);
  return recordFromVideoCells(cells, tabType);
}

function rowCellsFromTable(table) {
  return Array.from(table.querySelectorAll("tbody tr, tr"))
    .filter(isVisible)
    .map((row) => Array.from(row.querySelectorAll("td,th")).map(cellText))
    .filter((cells) => cells.some(Boolean));
}

function materialRowsFromTable(table, tabType) {
  return rowCellsFromTable(table).filter((cells) =>
    Boolean(recordFromMaterialCells(cells, tabType))
  );
}

function collectTableFragmentRows() {
  const rows = Array.from(document.querySelectorAll("table tr, [role='row']"))
    .filter(isVisible)
    .map((row) => {
      const rect = row.getBoundingClientRect();
      const cells = Array.from(row.querySelectorAll("td,th,[role='cell']"))
        .map(cellText)
        .filter((text) => text !== "");
      return {
        cells,
        left: rect.left,
        top: rect.top,
        centerY: rect.top + rect.height / 2,
      };
    })
    .filter((row) => row.cells.length);

  const groups = [];
  rows
    .sort((left, right) => left.centerY - right.centerY || left.left - right.left)
    .forEach((row) => {
      const group = groups.find(
        (item) => Math.abs(item.centerY - row.centerY) <= 4
      );
      if (group) {
        group.parts.push(row);
        group.centerY =
          (group.centerY * (group.parts.length - 1) + row.centerY) /
          group.parts.length;
        return;
      }
      groups.push({ centerY: row.centerY, parts: [row] });
    });

  return groups.map((group) => {
    const cells = group.parts
      .sort((left, right) => left.left - right.left)
      .flatMap((part) => part.cells);
    return {
      cells,
      partCount: group.parts.length,
      maxColumnCount: cells.length,
    };
  });
}

function recordsFromCellsRows(rows, tabType) {
  return rows
    .map((row) => recordFromMaterialCells(row.cells || row, tabType))
    .filter(Boolean);
}

function materialRecordScore(record) {
  const rawText = String(record.rawCells?.[0] || "");
  const hasUsefulTitle = String(record.title || "").trim().length > 0;
  const hasMetricText = /整体|展现|点击|成交|消耗|ROI|审核/.test(rawText);
  const compactness = Math.max(0, 300 - rawText.length) / 300;
  return (hasUsefulTitle ? 100 : 0) + (hasMetricText ? 20 : 0) + compactness;
}

function collectVisibleMaterialRecords(tabType) {
  const elements = Array.from(
    document.querySelectorAll("tr,[role='row'],li,td,div,span")
  ).filter(isVisible);
  const bestByMaterialId = new Map();

  elements.forEach((element) => {
    const text = cellText(element);
    if (text.length < 12 || text.length > 1500) return;
    const idMatches = text.match(/素材\s*ID[:：]/gi) || [];
    if (tabType !== "live_room" && idMatches.length !== 1) return;
    if (tabType === "live_room" && idMatches.length > 1) return;

    const material =
      tabType === "live_room"
        ? liveRoomMaterialInfo([text], { materialInfo: 0 })
        : splitMaterialInfo(text);
    if (!material?.materialId) return;

    const record = {
      tabType,
      materialId:
        material.materialId ||
        (tabType === "live_room" ? `live_room:${hashText(material.title)}` : ""),
      title: material.title,
      rawCells: [text],
      source: "visible_text",
    };
    const previous = bestByMaterialId.get(material.materialId);
    if (!previous || materialRecordScore(record) > materialRecordScore(previous)) {
      bestByMaterialId.set(material.materialId, record);
    }
  });

  return Array.from(bestByMaterialId.values());
}

function collectMaterialRecords(tabType) {
  const tables = Array.from(document.querySelectorAll("table"));
  const fragmentRows = collectTableFragmentRows();
  const fragmentRecords = recordsFromCellsRows(fragmentRows, tabType);
  if (fragmentRecords.length) {
    return {
      records: fragmentRecords,
      meta: {
        source: "table_fragments",
        tableCount: tables.length,
        tableIndex: null,
        rowCount: fragmentRows.length,
        maxColumnCount: fragmentRows.reduce(
          (max, row) => Math.max(max, row.maxColumnCount || 0),
          0
        ),
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  const candidates = tables
    .map((table, tableIndex) => {
      const cellsRows = materialRowsFromTable(table, tabType);
      const records = recordsFromCellsRows(cellsRows, tabType);
      return {
        tableIndex,
        records,
        rowCount: cellsRows.length,
        maxColumnCount: cellsRows.reduce(
          (max, cells) => Math.max(max, cells.length),
          0
        ),
      };
    })
    .filter((candidate) => candidate.records.length);
  const best = candidates.sort(
    (left, right) => right.records.length - left.records.length
  )[0];
  const fallbackRecords = best ? [] : collectVisibleMaterialRecords(tabType);
  return {
    records: best?.records || fallbackRecords,
    meta: {
      source: best ? "table" : fallbackRecords.length ? "visible_text" : "none",
      tableCount: tables.length,
      tableIndex: best?.tableIndex ?? null,
      rowCount: best?.rowCount || fallbackRecords.length || 0,
      maxColumnCount: best?.maxColumnCount || 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function parseNumberLike(value) {
  const text = String(value || "");
  if (!text || text === "-" || text === "—") return 0;
  const multiplier = text.includes("万") ? 10000 : 1;
  const cleaned = text
    .replace(/[,\s￥¥%]/g, "")
    .replace(/万/g, "")
    .replace(/[^\d.-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed * multiplier : 0;
}

function spendOf(record) {
  const key = Object.keys(record).find((name) => name.includes("消耗"));
  return parseNumberLike(key ? record[key] : record.spend);
}

function sortBySpend(records) {
  return [...records].sort((left, right) => spendOf(right) - spendOf(left));
}

function isSpendDescending(records) {
  const values = records.map(spendOf).filter((value) => value > 0);
  if (values.length < 2) return true;
  return values.every((value, index) => index === 0 || values[index - 1] >= value);
}

function findClickableByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      "button,a,[role='tab'],[role='button'],th,td,span,div"
    )
  ).filter(isVisible);
  return (
    candidates.find((element) =>
      labels.some((label) => cellText(element) === label)
    ) ||
    candidates.find((element) =>
      labels.some((label) => cellText(element).includes(label))
    )
  );
}

function findTableHeaderByText(labels) {
  const expected = labels.map(comparableText).filter(Boolean);
  const headers = Array.from(
    document.querySelectorAll("th,[role='columnheader']")
  ).filter(isVisible);
  return (
    headers.find((element) =>
      expected.some((label) => comparableText(cellText(element)) === label)
    ) ||
    headers.find((element) =>
      expected.some((label) => comparableText(cellText(element)).includes(label))
    )
  );
}

async function clickByText(labels) {
  const target = findClickableByText(labels);
  if (!target) return false;
  target.click();
  await wait(900);
  return true;
}

async function clickTableHeader(labels) {
  const target = findTableHeaderByText(labels);
  if (!target) return false;
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  return true;
}

async function waitForRecords(tabType, attempts = 12) {
  let latest = collectMaterialRecords(tabType);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = collectMaterialRecords(tabType);
    latest = result;
    if (result.records.length) return result;
    await wait(500);
  }
  return latest;
}

async function sortCurrentTableBySpendDesc(tabType) {
  let result = await waitForRecords(tabType);
  const clicked = await clickTableHeader([
    "整体消耗(元)",
    "整体消耗",
    "整体消耗元",
  ]);
  if (!clicked) return result;

  result = await waitForRecords(tabType, 8);
  if (isSpendDescending(result.records)) return result;

  await clickTableHeader(["整体消耗(元)", "整体消耗", "整体消耗元"]);
  return waitForRecords(tabType, 8);
}

function ensureStatusPanel() {
  let panel = document.getElementById("qianchuan-material-capture-status");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "qianchuan-material-capture-status";
  panel.style.cssText = [
    "position: fixed",
    "right: 16px",
    "bottom: 16px",
    "z-index: 2147483647",
    "max-width: 360px",
    "padding: 12px 14px",
    "border-radius: 12px",
    "box-shadow: 0 16px 36px rgba(15, 23, 42, .18)",
    "background: #14213d",
    "color: white",
    "font-size: 13px",
    "line-height: 1.6",
    "font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  ].join(";");
  document.documentElement.appendChild(panel);
  return panel;
}

function setStatus(message, tone = "info") {
  const panel = ensureStatusPanel();
  panel.textContent = message;
  panel.style.background = tone === "error" ? "#991b1b" : tone === "success" ? "#047857" : "#14213d";
}

async function captureTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  setStatus(`正在切换到${labels[0]}...`);
  await clickByText(["素材"]);
  await clickByText(labels);
  setStatus(`正在点击「整体消耗(元)」排序，并读取${labels[0]}第一页...`);
  const table = await sortCurrentTableBySpendDesc(tabType);
  const records = sortBySpend(table.records);
  return {
    tabType,
    records,
    rawPayload: {
      pageUrl: location.href,
      pageTitle: document.title,
      tabType,
      tableCount: table.meta.tableCount,
      tableIndex: table.meta.tableIndex,
      rowCount: table.meta.rowCount,
      maxColumnCount: table.meta.maxColumnCount,
      source: table.meta.source,
      recordCount: records.length,
      capturedAt: new Date().toISOString(),
      pageScope: "first_page",
      sortBy: "spend_desc",
      uploadedBy: "qianchuan-material-capture-extension",
    },
  };
}

async function runPendingCapture() {
  if (captureRunning) return;
  captureRunning = true;
  let task = null;

  try {
    const response = await sendRuntimeMessage({
      type: "EXECUTOR_CLAIM_TASK",
      payload: {
        pageUrl: location.href,
        pageTitle: document.title,
      },
    });
    task = response.task;
    if (!task?.id || task.id === lastCompletedTaskId) {
      captureRunning = false;
      return;
    }
    if (!pageMatchesTask(task)) {
      if (task.qianchuanUrl) {
        setStatus("已领取任务，正在切换到对应千川推广页...");
        location.href = task.qianchuanUrl;
        return;
      }
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "page_mismatch",
          errorMessage: "当前页面与采集任务不匹配",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });
      captureRunning = false;
      return;
    }

    const sheet = task.sheet || {};
    setStatus(
      `开始抓取：${sheet.roomName || ""} · ${sheet.accountName || ""} · ${sheet.hostName || ""}`
    );
    const tabs = Array.isArray(task.tabs) && task.tabs.length
      ? task.tabs
      : ["live_room", "video"];
    const capturedTabs = [];

    for (const tabType of tabs) {
      const captured = await captureTab(tabType);
      if (!captured.records.length) {
        throw new Error(`${TAB_LABELS[tabType]?.[0] || tabType}没有识别到素材表格`);
      }
      capturedTabs.push(captured);
    }

    setStatus("素材数据已读取，正在上传...");
    const uploadResponse = await sendRuntimeMessage({
      type: "EXECUTOR_UPLOAD_TASK",
      payload: {
        taskId: task.id,
        pageUrl: location.href,
        pageTitle: document.title,
        payload: {
          tabs: capturedTabs,
          rawPayload: {
            pageUrl: location.href,
            pageTitle: document.title,
            uploadedAt: new Date().toISOString(),
          },
        },
      },
    });
    const batchCount = uploadResponse.data?.batches?.length || capturedTabs.length;
    setStatus(`上传成功：${batchCount} 个素材区域已保存。`, "success");
    lastCompletedTaskId = task.id;
  } catch (error) {
    if (task?.id) {
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "capture_failed",
          errorMessage: error.message || "素材抓取失败",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      }).catch(() => {});
    }
    setStatus(
      `${error.message || "素材抓取失败"}。已记录到系统，请在素材页查看失败原因。`,
      "error"
    );
  } finally {
    captureRunning = false;
  }
}

function collectFromTables(tabType = "video") {
  const result = collectMaterialRecords(tabType);
  return {
    records: sortBySpend(result.records),
    meta: {
      ...result.meta,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function fieldCompleteness(records = []) {
  const fields = [
    "materialId",
    "title",
    "impressions",
    "clicks",
    "orders",
    "revenue",
    "spend",
    "payRoi",
    "averageOrderValue",
    "costPerOrder",
    "thousandImpressionRevenue",
    "thousandImpressionOrders",
  ];
  if (!records.length) return 0;
  const filled = records.reduce(
    (sum, record) =>
      sum +
      fields.filter((field) => {
        const value = record[field];
        return value !== null && value !== undefined && String(value).trim() !== "";
      }).length,
    0
  );
  return Number((filled / (records.length * fields.length)).toFixed(4));
}

async function runCaptureLab({
  triggerType = "manual",
  intervalMs = null,
  tabs = ["live_room", "video"],
} = {}) {
  if (!isQianchuanCapturePage()) {
    throw new Error("请先打开千川推广详情页，再执行采集实验。");
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();
  const tabResults = [];

  try {
    for (const tabType of tabs) {
      const tabLabel = TAB_LABELS[tabType]?.[0] || tabType;
      try {
        const captured = await captureTab(tabType);
        const records = sortBySpend(captured.records || []);
        tabResults.push({
          tabType,
          status: records.length ? "succeeded" : "failed",
          recordCount: records.length,
          fieldCompleteness: fieldCompleteness(records),
          records,
          meta: captured.rawPayload || {},
          errorMessage: records.length ? "" : `${tabLabel}没有识别到素材表格`,
        });
      } catch (error) {
        tabResults.push({
          tabType,
          status: "failed",
          recordCount: 0,
          fieldCompleteness: 0,
          records: [],
          meta: {
            pageUrl: location.href,
            pageTitle: document.title,
            capturedAt: new Date().toISOString(),
          },
          errorMessage: error.message || "采集失败",
        });
      }
    }

    const failedTabs = tabResults.filter((tab) => tab.status === "failed");
    const totalRecords = tabResults.reduce((sum, tab) => sum + tab.recordCount, 0);
    const runStatus = totalRecords > 0 ? "succeeded" : "failed";
    const finishedAt = new Date();
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: runStatus,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: tabResults,
      errorCode: failedTabs.length
        ? runStatus === "succeeded"
          ? "tab_capture_partial"
          : "tab_capture_failed"
        : "",
      errorMessage: failedTabs.map((tab) => tab.errorMessage).filter(Boolean).join("；"),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "capture_lab",
        requestedTabs: tabs,
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };

    await sendRuntimeMessage({
      type: "CAPTURE_LAB_UPLOAD",
      payload,
    });
    setStatus(
      failedTabs.length
        ? `实验抓取完成：已抓到 ${totalRecords} 条；未识别 ${failedTabs.length} 个区域。`
        : `实验抓取成功：${totalRecords} 条记录。`,
      runStatus === "succeeded" ? "success" : "error"
    );
    return payload;
  } finally {
    labRunning = false;
  }
}

async function startCaptureLab(input = {}) {
  const intervalMs = Math.max(
    60 * 1000,
    Number(input.intervalMs || AUTO_CAPTURE_INTERVAL_MS)
  );
  const tabs = input.tabs || ["live_room", "video"];
  clearCaptureLabTimers();
  const delayMs = nextAlignedCaptureDelay(intervalMs);
  const firstRunAt = new Date(Date.now() + delayMs);

  setStatus(
    `采集实验已启动，将在 ${formatClockTime(firstRunAt)} 整点抓取，之后每 ${Math.round(
      intervalMs / 60000
    )} 分钟一次。`
  );

  const runScheduledCapture = () =>
    runCaptureLab({
      triggerType: "scheduled",
      intervalMs,
      tabs,
    }).catch((error) => {
      setStatus(error.message || "定时实验抓取失败", "error");
    });

  labStartTimer = window.setTimeout(() => {
    labStartTimer = null;
    runScheduledCapture();
    labIntervalTimer = window.setInterval(runScheduledCapture, intervalMs);
  }, delayMs);
}

function stopCaptureLab() {
  clearCaptureLabTimers();
  setStatus("采集实验已停止。", "success");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "EXECUTOR_RUN_NOW") {
    runPendingCapture()
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "执行失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_ONCE") {
    runCaptureLab({
      triggerType: "manual",
      intervalMs: message.payload?.intervalMs || null,
      tabs: message.payload?.tabs || ["live_room", "video"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "实验抓取失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_START") {
    startCaptureLab(message.payload || {})
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "启动实验失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_STOP") {
    stopCaptureLab();
    sendResponse({ ok: true });
    return true;
  }

  if (message?.type !== "QIANCHUAN_COLLECT_MATERIALS") return false;

  try {
    const tabType = message.tabType || "video";
    const result = collectFromTables(tabType);
    sendResponse({
      ok: true,
      tabType,
      records: sortBySpend(result.records),
      meta: result.meta,
    });
  } catch (error) {
    sendResponse({
      ok: false,
      error: error.message || "采集失败",
    });
  }
  return true;
});

if (isQianchuanCapturePage()) {
  window.setInterval(() => {
    sendRuntimeMessage({
      type: "EXECUTOR_HEARTBEAT",
      payload: {
        status: captureRunning ? "running" : "idle",
        pageUrl: location.href,
        pageTitle: document.title,
      },
    }).catch(() => {});
  }, HEARTBEAT_INTERVAL_MS);
}
