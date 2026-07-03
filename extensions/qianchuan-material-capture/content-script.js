const TAB_LABELS = {
  live_room: ["直播间画面", "直播间"],
  video: ["视频"],
  aigc: ["AIGC"],
};

const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const AUTO_CAPTURE_INTERVAL_MS = 60 * 60 * 1000;
const OPTIONAL_MATERIAL_TABS = new Set(["aigc"]);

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

MATERIAL_COLUMNS.aigc = MATERIAL_COLUMNS.video;

const DEFAULT_MATERIAL_COLUMNS = MATERIAL_COLUMNS.video;

let captureRunning = false;
let lastCompletedTaskId = null;
let labRunning = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    isQianchuanMaterialPage() ||
    isQianchuanDashboardPage() ||
    isCompassLiveDashboardPage()
  );
}

function isQianchuanMaterialPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/uni-prom/detail")
  );
}

function isQianchuanDashboardPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/board-next")
  );
}

function isCompassLiveDashboardPage() {
  return (
    location.hostname === "compass.jinritemai.com" &&
    location.pathname.startsWith("/screen/live/talent")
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

function materialInfoLabelsForTab(tabType) {
  if (tabType === "live_room") return ["直播间画面", "直播间"];
  if (tabType === "aigc") return ["AIGC", "素材"];
  return ["视频", "素材"];
}

function isOptionalMaterialTab(tabType) {
  return OPTIONAL_MATERIAL_TABS.has(tabType);
}

function headerColumnsFromCells(cells, tabType) {
  const normalized = cells.map(comparableText);
  const findExact = (labels) => {
    const labelSet = new Set(labels.map(comparableText));
    return normalized.findIndex((text) => labelSet.has(text));
  };
  const findMatched = (labels, reject = []) => {
    const normalizedLabels = labels.map(comparableText);
    const normalizedReject = reject.map(comparableText);
    return normalized.findIndex((text) => {
      if (!text) return false;
      if (normalizedReject.some((label) => text.includes(label))) return false;
      return normalizedLabels.some((label) => text === label || text.includes(label));
    });
  };

  const detected = {};
  const assign = (key, index) => {
    if (index >= 0) detected[key] = index;
  };

  assign("materialInfo", findMatched(materialInfoLabelsForTab(tabType)));
  assign("reviewStatus", findExact(["审核状态"]));
  assign("materialSuggestion", findExact(["素材建议"]));
  assign("tags", findExact(["标签"]));
  assign("legacyVideoData", findMatched(["视频追投"], ["旧版数据"]));
  assign("chaseStatus", findExact(["素材追投"]));
  assign("videoType", findExact(["视频类型"]));
  assign("createdAt", findExact(["创建时间"]));
  assign("impressions", findMatched(["整体展现次数", "展现次数", "曝光次数"]));
  assign("clicks", findMatched(["整体点击次数", "点击次数"], ["点击率"]));
  assign("clickRate", findMatched(["整体点击率", "点击率"], ["点击次数"]));
  assign("conversionRate", findMatched(["整体转化率", "转化率"]));
  assign("orders", findMatched(["整体成交订单数", "成交订单数"]));
  assign("revenueShare", findMatched(["整体成交金额占比", "成交金额占比"]));
  assign("revenue", findMatched(["整体成交金额", "成交金额"], ["占比"]));
  assign("spendShare", findMatched(["整体消耗占比", "消耗占比"]));
  assign("spend", findMatched(["整体消耗(元)", "整体消耗", "消耗(元)", "消耗"], ["占比"]));
  assign("payRoi", findMatched(["整体支付ROI", "支付ROI"]));
  assign("averageOrderValue", findExact(["客单价"]));
  assign("costPerOrder", findExact(["成交订单成本"]));
  assign("thousandImpressionRevenue", findExact(["千次展现成交金额"]));
  assign("thousandImpressionOrders", findExact(["千次展现成交订单"]));
  assign("netRoi", findMatched(["净成交ROI"]));
  assign("oneHourRefundRate", findMatched(["1小时退款率", "1H退款率"]));

  const metricCount = Object.keys(detected).filter((key) => key !== "materialInfo").length;
  if (metricCount < 3) return null;
  return { ...columnsForTab(tabType), ...detected };
}

function headerColumnsFromRows(rows, tabType) {
  for (const row of rows) {
    const cells = row.cells || row;
    const columns = headerColumnsFromCells(cells, tabType);
    if (columns) return columns;
  }
  return null;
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

function recordWithMetricCells(cells, tabType, material, offset, columnsOverride) {
  const columns = columnsOverride || columnsForTab(tabType);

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

function recordFromVideoCells(cells, tabType, columnsOverride) {
  const columns = columnsOverride || columnsForTab(tabType);
  const infoIndex = materialInfoIndex(cells, columns);
  if (infoIndex < 0) return null;

  const material = splitMaterialInfo(cells[infoIndex]);
  if (!material) return null;
  const offset = infoIndex - Number(columns.materialInfo || 0);
  return recordWithMetricCells(cells, tabType, material, offset, columns);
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

function recordFromLiveRoomCells(cells, tabType, columnsOverride) {
  if (isSummaryOrHeaderRow(cells)) return null;
  const columns = columnsOverride || columnsForTab(tabType);
  const material = liveRoomMaterialInfo(cells, columns);
  if (!material) return null;
  const offset = material.index - Number(columns.materialInfo || 0);
  const record = recordWithMetricCells(cells, tabType, material, offset, columns);
  record.materialIdSource = material.generated ? "generated_from_live_room" : "native";
  return record;
}

function recordFromMaterialCells(cells, tabType, columnsOverride) {
  if (tabType === "live_room") {
    return recordFromLiveRoomCells(cells, tabType, columnsOverride);
  }
  return recordFromVideoCells(cells, tabType, columnsOverride);
}

function rowCellsFromTable(table) {
  return Array.from(table.querySelectorAll("tbody tr, tr"))
    .filter(isVisible)
    .map((row) => Array.from(row.querySelectorAll("td,th")).map(cellText))
    .filter((cells) => cells.some(Boolean));
}

function materialRowsFromTable(table, tabType) {
  const rows = rowCellsFromTable(table);
  const columns = headerColumnsFromRows(rows, tabType);
  return rows.filter((cells) => Boolean(recordFromMaterialCells(cells, tabType, columns)));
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
  const columns = headerColumnsFromRows(rows, tabType);
  return rows
    .map((row) => recordFromMaterialCells(row.cells || row, tabType, columns))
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

const DASHBOARD_CLICKABLE_SELECTOR = [
  "button",
  "a",
  '[role="button"]',
  "[aria-label]",
  "[title]",
  ".semi-button",
  ".semi-button-content",
  '[class*="button"]',
  '[class*="Button"]',
  '[class*="icon"]',
  '[class*="Icon"]',
].join(",");

const DASHBOARD_FULLSCREEN_XPATHS = [
  '//*[@id="full-screen-main-content"]/div[1]/div[2]/div[1]/div[2]/div[4]/div[3]',
];

const DASHBOARD_PAGE_FULLSCREEN_SELECTORS = [
  '[data-e2e="oc_emptyKey_board-next"] .custom-icon-op-reference-span',
  '[data-e2e="oc_emptyKey_board-next"] .board-common-icon-container',
  '[data-e2e="oc_emptyKey_board-next"] iconpark-icon[name="oc-icon-full-screen"]',
  '[data-e2e="oc_emptyKey_board-next"]',
];

function dashboardElementText(element) {
  if (!element) return "";
  return [
    element.getAttribute?.("aria-label"),
    element.getAttribute?.("title"),
    cellText(element),
  ]
    .filter(Boolean)
    .join(" ");
}

function isDashboardTopRightControl(element) {
  if (!isVisible(element)) return false;
  const rect = element.getBoundingClientRect();
  return (
    rect.top >= 0 &&
    rect.top <= 130 &&
    rect.left >= window.innerWidth * 0.55 &&
    rect.right <= window.innerWidth + 8 &&
    rect.width <= 260 &&
    rect.height <= 90
  );
}

function closestDashboardControl(element) {
  let current = element;
  while (current && current !== document.body) {
    if (
      current.matches?.(DASHBOARD_CLICKABLE_SELECTOR) &&
      isDashboardTopRightControl(current)
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return isDashboardTopRightControl(element) ? element : null;
}

function elementByXPath(xpath) {
  try {
    return document.evaluate(
      xpath,
      document,
      null,
      XPathResult.FIRST_ORDERED_NODE_TYPE,
      null
    ).singleNodeValue;
  } catch {
    return null;
  }
}

function dashboardFullscreenButtonByXPath() {
  for (const xpath of DASHBOARD_FULLSCREEN_XPATHS) {
    const element = elementByXPath(xpath);
    if (!isVisible(element)) continue;
    const control = closestDashboardControl(element) || element;
    return {
      element: control,
      score: 10,
      strategy: "xpath",
    };
  }
  return null;
}

function dashboardFullscreenButtonByKnownDom() {
  for (const selector of DASHBOARD_PAGE_FULLSCREEN_SELECTORS) {
    const element = document.querySelector(selector);
    if (!isVisible(element)) continue;
    const control =
      element.closest?.(".custom-icon-op-wrapper") ||
      element.closest?.("[data-e2e='oc_emptyKey_board-next']") ||
      element;
    if (!isVisible(control)) continue;
    return {
      element: control,
      score: 20,
      strategy: `known-dom:${selector}`,
    };
  }
  return null;
}

function dashboardFullscreenCandidateScore(element, control) {
  const text = comparableText(
    `${dashboardElementText(element)} ${dashboardElementText(control)}`
  );
  if (!text.includes("全屏") || text.includes("退出全屏")) return 0;

  const rect = control.getBoundingClientRect();
  let score = 1;
  if (rect.top <= 80) score += 4;
  if (rect.left >= window.innerWidth * 0.75) score += 4;
  if (text === "全屏") score += 3;
  if (text.includes("刷新数据")) score -= 2;
  if (rect.width <= 120) score += 1;
  return score;
}

function dashboardFullscreenButtonByText() {
  const candidates = Array.from(
    document.querySelectorAll(
      [
        DASHBOARD_CLICKABLE_SELECTOR,
        "span",
        "div",
        "i",
        "svg",
        "use",
      ].join(",")
    )
  )
    .filter(isVisible)
    .map((element) => {
      const control = closestDashboardControl(element);
      if (!control) return null;
      const score = dashboardFullscreenCandidateScore(element, control);
      if (!score) return null;
      return { element: control, score, strategy: "text" };
    })
    .filter(Boolean);

  const unique = Array.from(
    candidates
      .reduce((map, candidate) => {
        const previous = map.get(candidate.element);
        if (!previous || candidate.score > previous.score) {
          map.set(candidate.element, candidate);
        }
        return map;
      }, new Map())
      .values()
  );

  unique.sort((left, right) => right.score - left.score);
  return unique[0] || null;
}

function dashboardFullscreenButtonByPoint() {
  const points = [
    [window.innerWidth - 44, 42],
    [window.innerWidth - 56, 42],
    [window.innerWidth - 38, 52],
    [window.innerWidth - 72, 42],
  ];

  for (const [x, y] of points) {
    const elements = document.elementsFromPoint(x, y);
    for (const element of elements) {
      const control = closestDashboardControl(element);
      if (!control) continue;
      const text = comparableText(dashboardElementText(control));
      if (text.includes("刷新") && !text.includes("全屏")) continue;
      return {
        element: control,
        score: 1,
        strategy: `top-right-point:${Math.round(x)},${Math.round(y)}`,
      };
    }
  }

  return null;
}

function dashboardFullscreenButton() {
  return (
    dashboardFullscreenButtonByKnownDom() ||
    dashboardFullscreenButtonByXPath() ||
    dashboardFullscreenButtonByText() ||
    dashboardFullscreenButtonByPoint()
  );
}

function clickElementAtCenter(element) {
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const target = document.elementFromPoint(x, y) || element;
  const pointerEvents = ["pointerover", "pointermove", "pointerdown", "pointerup"];
  pointerEvents.forEach((eventName) => {
    const EventConstructor = window.PointerEvent || window.MouseEvent;
    target.dispatchEvent(
      new EventConstructor(eventName, {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: x,
        clientY: y,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
        buttons: eventName === "pointerdown" ? 1 : 0,
      })
    );
  });
  ["mouseover", "mousemove", "mousedown", "mouseup", "click"].forEach(
    (eventName) => {
      target.dispatchEvent(
        new MouseEvent(eventName, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: eventName === "mousedown" ? 1 : 0,
        })
      );
    }
  );
}

function isDashboardFullscreenLike() {
  if (document.fullscreenElement) return true;
  return (
    window.screen?.height &&
    window.innerHeight >= window.screen.height - 80 &&
    window.innerWidth >= window.screen.width - 80
  );
}

function reloadPageAfterCapture(delayMs = 1200) {
  window.setTimeout(() => {
    window.location.reload();
  }, delayMs);
  return {
    reloadScheduled: true,
    delayMs,
  };
}

async function enterDashboardFullscreen() {
  if (!isQianchuanDashboardPage()) {
    throw new Error("请先打开千川大屏页面。");
  }
  const target = dashboardFullscreenButton();
  if (!target?.element) {
    throw new Error(
      "没有找到千川大屏页面内的「全屏」按钮：已尝试 data-e2e、XPath、文本、顶部右侧控件和右上角坐标兜底。"
    );
  }
  clickElementAtCenter(target.element);
  await wait(1800);
  return {
    clicked: true,
    strategy: target.strategy,
    browserFullscreenLike: isDashboardFullscreenLike(),
  };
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

let statusPanelHideTimer = null;
let statusPanelVersion = 0;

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
    "cursor: pointer",
    "opacity: 1",
    "transform: translateY(0)",
    "transition: opacity .2s ease, transform .2s ease",
    "font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  ].join(";");
  panel.title = "点击关闭";
  panel.addEventListener("click", () => hideStatusPanel(statusPanelVersion));
  document.documentElement.appendChild(panel);
  return panel;
}

function hideStatusPanel(version = statusPanelVersion) {
  const panel = document.getElementById("qianchuan-material-capture-status");
  if (!panel || version !== statusPanelVersion) return;
  panel.style.opacity = "0";
  panel.style.transform = "translateY(8px)";
  window.setTimeout(() => {
    if (version === statusPanelVersion) panel.remove();
  }, 220);
}

function setStatus(message, tone = "info") {
  statusPanelVersion += 1;
  if (statusPanelHideTimer) {
    window.clearTimeout(statusPanelHideTimer);
    statusPanelHideTimer = null;
  }
  const panel = ensureStatusPanel();
  panel.textContent = message;
  panel.style.background = tone === "error" ? "#991b1b" : tone === "success" ? "#047857" : "#14213d";
  panel.style.opacity = "1";
  panel.style.transform = "translateY(0)";

  const currentVersion = statusPanelVersion;
  const hideDelayMs = tone === "error" ? 12000 : tone === "success" ? 6000 : 10000;
  statusPanelHideTimer = window.setTimeout(
    () => hideStatusPanel(currentVersion),
    hideDelayMs
  );
}

async function captureTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  setStatus(`正在切换到${labels[0]}...`);
  await clickByText(["素材"]);
  const tabClicked = await clickByText(labels);
  if (!tabClicked) {
    throw new Error(`没有找到${labels[0]}标签`);
  }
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
      try {
        const captured = await captureTab(tabType);
        if (!captured.records.length) {
          if (isOptionalMaterialTab(tabType)) {
            setStatus(`${TAB_LABELS[tabType]?.[0] || tabType}没有识别到素材表格，已跳过可选采集。`);
            continue;
          }
          throw new Error(`${TAB_LABELS[tabType]?.[0] || tabType}没有识别到素材表格`);
        }
        capturedTabs.push(captured);
      } catch (error) {
        if (isOptionalMaterialTab(tabType)) {
          setStatus(`${error.message || "可选素材区域采集失败"}，已跳过可选采集。`);
          continue;
        }
        throw error;
      }
    }
    if (!capturedTabs.length) throw new Error("没有识别到可上传的素材表格");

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

async function runMaterialCaptureLab({
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video"],
} = {}) {
  if (!isQianchuanMaterialPage()) {
    throw new Error("请先打开千川推广详情页，再执行页面采集。");
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();
  const tabResults = [];

  try {
    for (const tabType of tabs) {
      const tabLabel = TAB_LABELS[tabType]?.[0] || tabType;
      const optionalTab = isOptionalMaterialTab(tabType);
      try {
        const captured = await captureTab(tabType);
        const records = sortBySpend(captured.records || []);
        tabResults.push({
          tabType,
          status: records.length ? "succeeded" : optionalTab ? "skipped" : "failed",
          recordCount: records.length,
          fieldCompleteness: fieldCompleteness(records),
          records,
          meta: captured.rawPayload || {},
          errorMessage: records.length
            ? ""
            : optionalTab
              ? `${tabLabel}没有识别到素材表格，已跳过可选采集`
              : `${tabLabel}没有识别到素材表格`,
        });
      } catch (error) {
        tabResults.push({
          tabType,
          status: optionalTab ? "skipped" : "failed",
          recordCount: 0,
          fieldCompleteness: 0,
          records: [],
          meta: {
            pageUrl: location.href,
            pageTitle: document.title,
            capturedAt: new Date().toISOString(),
          },
          errorMessage: optionalTab
            ? `${error.message || "采集失败"}，已跳过可选采集`
            : error.message || "采集失败",
        });
      }
    }

    const failedTabs = tabResults.filter((tab) => tab.status === "failed");
    const skippedTabs = tabResults.filter((tab) => tab.status === "skipped");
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
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId: "qianchuan_material",
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        requestedTabs: tabs,
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };

    await sendRuntimeMessage({
      type: "FORMAL_CAPTURE_UPLOAD",
      payload,
    });
    setStatus(
      failedTabs.length
        ? `采集完成：已抓到 ${totalRecords} 条；未识别 ${failedTabs.length} 个区域。`
        : skippedTabs.length
          ? `采集成功：${totalRecords} 条记录；已跳过 ${skippedTabs.length} 个可选区域。`
        : `采集成功：${totalRecords} 条记录。`,
      runStatus === "succeeded" ? "success" : "error"
    );
    return payload;
  } finally {
    labRunning = false;
  }
}

const SCREENSHOT_CAPTURE_PROFILES = {
  qianchuan_dashboard: {
    label: "千川大屏",
    tabType: "dashboard_screenshot",
    isCurrentPage: isQianchuanDashboardPage,
    prepareStatus: "正在尝试进入千川大屏模式...",
    captureStatus: "正在保存千川大屏截图到本地...",
    afterSuccess: () => {
      setStatus("千川大屏截图已上传，页面即将刷新以恢复下次采集入口。", "success");
      return reloadPageAfterCapture();
    },
    prepare: async () => {
      try {
        return await enterDashboardFullscreen();
      } catch (error) {
        const message = error.message || "千川页面全屏按钮未生效";
        throw new Error(`${message}，已停止截图。`);
      }
    },
  },
  compass_live_dashboard: {
    label: "直播大屏",
    tabType: "live_dashboard_screenshot",
    isCurrentPage: isCompassLiveDashboardPage,
    prepareStatus: "正在准备直播大屏截图...",
    captureStatus: "正在保存直播大屏截图到本地...",
    prepare: async () => ({
      clicked: false,
      strategy: "direct-screenshot",
    }),
  },
};

function screenshotUploadStatusMessage(uploadResult, filename) {
  const attachment = uploadResult?.data?.screenshotAttachment || uploadResult?.data;
  if (attachment?.status === "attached") {
    return {
      tone: "success",
      message: `截图已保存本地，并已归档到${attachment.targetLabel || "数据单"} #${attachment.sheetId}。`,
    };
  }
  if (attachment?.status === "skipped") {
    const reason =
      attachment.reason === "missing_scope"
        ? "执行器没有绑定直播间和账号，无法安全匹配排班数据单，未调用 OCR"
        : attachment.reason === "no_match"
          ? "上传时间未匹配到排班结束时间 ±5 分钟内的数据单，未调用 OCR"
          : attachment.reason === "ambiguous"
            ? "匹配到多个候选排班，未调用 OCR"
            : "当前页面未进入 OCR 归档范围";
    return {
      tone: attachment.reason === "no_match" ? "success" : "error",
      message: `截图已保存本地并上传系统：${reason}。`,
    };
  }
  if (attachment?.status === "failed") {
    return {
      tone: "error",
      message: `截图已保存本地，但自动归档失败：${attachment.errorMessage || attachment.reason || "未知错误"}。`,
    };
  }
  return {
    tone: "success",
    message: `截图已保存到本地：${filename || "Downloads"}。`,
  };
}

async function runScreenshotCaptureLab({
  profileId,
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
} = {}) {
  const profile = SCREENSHOT_CAPTURE_PROFILES[profileId];
  if (!profile) {
    throw new Error("未知截图页面类型。");
  }
  if (!profile.isCurrentPage()) {
    throw new Error(`请先打开${profile.label}页面，再执行截图采集。`);
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();

  try {
    setStatus(profile.prepareStatus);
    const prepareResult = await profile.prepare();
    setStatus(profile.captureStatus);
    const screenshotResponse = await sendRuntimeMessage({
      type: "CAPTURE_SCREENSHOT_DOWNLOAD",
      payload: {
        executorInstanceId,
        profileId,
        pageUrl: location.href,
        pageTitle: document.title,
        triggerType,
        startedAt: startedAt.toISOString(),
      },
    });
    const finishedAt = new Date();
    const screenshot = screenshotResponse.data || {};
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: "succeeded",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: [
        {
          tabType: profile.tabType,
          status: "succeeded",
          recordCount: 1,
          fieldCompleteness: 1,
          records: [],
          meta: {
            ...screenshot,
            prepare: prepareResult,
          },
          errorMessage: "",
        },
      ],
      summary: {
        status: "succeeded",
        tabCount: 1,
        durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
        failedTabs: 0,
        totalRecords: 1,
        succeededTabs: 1,
        averageFieldCompleteness: 1,
      },
      errorCode: "",
      errorMessage: "",
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId,
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        screenshot,
      },
    };

    const uploadResult = await sendRuntimeMessage({
      type: "FORMAL_CAPTURE_UPLOAD",
      payload,
    });
    const uploadStatus = screenshotUploadStatusMessage(
      uploadResult,
      screenshot.filename
    );
    setStatus(uploadStatus.message, uploadStatus.tone);
    const afterSuccessResult =
      typeof profile.afterSuccess === "function"
        ? profile.afterSuccess({ uploadResult, screenshot, payload })
        : null;
    if (afterSuccessResult) {
      payload.rawPayload.afterSuccess = afterSuccessResult;
    }
    return payload;
  } finally {
    labRunning = false;
  }
}

async function runDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "qianchuan_dashboard",
  });
}

async function runCompassLiveDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "compass_live_dashboard",
  });
}

async function runCaptureLab({
  executorInstanceId = "",
  profileId = "qianchuan_material",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video"],
} = {}) {
  if (profileId === "qianchuan_dashboard") {
    return runDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  if (profileId === "compass_live_dashboard") {
    return runCompassLiveDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  return runMaterialCaptureLab({
    executorInstanceId,
    roomName,
    accountName,
    triggerType,
    intervalMs,
    scheduleMode,
    scheduleMinute,
    tabs,
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "QIANCHUAN_CAPTURE_SCRIPT_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isCapturePage: isQianchuanCapturePage(),
    });
    return true;
  }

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
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || null,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "采集失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_SCHEDULED") {
    runCaptureLab({
      triggerType: "scheduled",
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || AUTO_CAPTURE_INTERVAL_MS,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "定时采集失败" })
      );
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
  const sendExecutorHeartbeat = () =>
    sendRuntimeMessage({
      type: "EXECUTOR_HEARTBEAT",
      payload: {
        status: captureRunning ? "running" : "idle",
        pageUrl: location.href,
        pageTitle: document.title,
      },
    }).catch(() => {});
  sendExecutorHeartbeat();
  window.setInterval(sendExecutorHeartbeat, HEARTBEAT_INTERVAL_MS);
}
