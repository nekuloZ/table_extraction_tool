// 千川素材页适配器：封装表格解析、分页和模块级全屏，不负责运行态或扩展消息。
(function initCaptureLabPageAdapter(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureLabPageAdapter = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureLabPageAdapterApi() {
  function create(dependencies = {}) {
    const {
      document: pageDocument = globalThis.document,
      window: pageWindow = globalThis.window,
      wait,
      isQianchuanDashboardPage,
      tabLabels: TAB_LABELS = {},
      materialColumns: MATERIAL_COLUMNS = {},
      defaultMaterialColumns: DEFAULT_MATERIAL_COLUMNS = {},
      optionalMaterialTabs: OPTIONAL_MATERIAL_TABS = new Set(),
      materialTableStableAttempts: MATERIAL_TABLE_STABLE_ATTEMPTS = 18,
      materialTableStableIntervalMs: MATERIAL_TABLE_STABLE_INTERVAL_MS = 700,
    } = dependencies;
    const document = pageDocument;
    const window = pageWindow;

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
  if (tabType === "live_room") return ["直播间画面"];
  if (tabType === "aigc") return ["AIGC素材", "AIGC"];
  return ["视频"];
}

function isOptionalMaterialTab(tabType) {
  return OPTIONAL_MATERIAL_TABS.has(tabType);
}

function isSummaryOnlyMaterialTab(tabType) {
  return tabType === "aigc";
}

function materialTabNotFoundMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `没有找到${label}标签`;
}

function isMaterialTabNotFoundError(error, tabType) {
  return String(error?.message || "").includes(materialTabNotFoundMessage(tabType));
}

function materialTabEmptyMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `${label}没有识别到汇总行或素材表格`;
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
  const firstFound = (...indexes) =>
    indexes.find((index) => Number.isInteger(index) && index >= 0) ?? -1;

  assign(
    "materialInfo",
    firstFound(
      findExact(materialInfoLabelsForTab(tabType)),
      findMatched(materialInfoLabelsForTab(tabType), ["素材建议", "素材追投"])
    )
  );
  assign("reviewStatus", findExact(["审核状态"]));
  assign("materialSuggestion", findExact(["素材建议"]));
  assign("tags", findExact(["标签"]));
  assign("legacyVideoData", findMatched(["视频追投(旧版数据)", "视频追投旧版数据", "视频追投"]));
  assign("chaseStatus", findExact(["素材追投"]));
  assign("videoType", findExact(["视频类型"]));
  assign("createdAt", findExact(["创建时间"]));
  assign("impressions", findMatched(["整体展现次数", "整体展示次数", "展现次数", "展示次数", "曝光次数"]));
  assign("clicks", findMatched(["整体点击次数", "点击次数"], ["点击率"]));
  assign("clickRate", findMatched(["整体点击率", "点击率"], ["点击次数"]));
  assign("conversionRate", findMatched(["整体转化率", "转化率"]));
  assign("orders", findMatched(["整体成交订单数", "成交订单数"]));
  assign("revenueShare", findMatched(["整体成交金额占比", "成交金额占比"]));
  assign("revenue", findMatched(["整体成交金额", "成交金额"], ["占比"]));
  assign("spendShare", findMatched(["整体消耗占比", "消耗占比"]));
  assign("spend", findMatched(["整体消耗(元)", "整体消耗", "消耗(元)", "消耗"], ["占比"]));
  assign("baseSpend", findMatched(["基础消耗"]));
  assign("payRoi", findMatched(["整体支付ROI", "支付ROI"]));
  assign("averageOrderValue", findMatched(["客单价"]));
  assign("costPerOrder", findMatched(["整体成交订单成本", "成交订单成本"]));
  assign("actualPayAmount", findMatched(["用户实际支付金额", "实际支付金额"]));
  assign("cpm", findMatched(["整体千次展现费用", "千次展现费用"]));
  assign("clickCost", findMatched(["整体点击单价", "点击单价"]));
  assign("thousandImpressionRevenue", findExact(["千次展现成交金额"]));
  assign("thousandImpressionOrders", findExact(["千次展现成交订单"]));
  assign("netRoi", findMatched(["净成交ROI"]));
  assign("netRevenue", findMatched(["净成交金额"]));
  assign("netOrders", findMatched(["净成交订单数"]));
  assign("netCostPerOrder", findMatched(["净成交订单成本"]));
  assign("netSettlementRate", findMatched(["净成交金额结算率"]));
  assign("oneHourRefundRate", findMatched(["1小时内退款率", "1小时退款率", "1H退款率"]));
  assign("newFans", findMatched(["新增粉丝数"]));
  assign("comments", findMatched(["直播间评论次数", "评论次数"]));
  assign("likes", findMatched(["直播间点赞次数", "点赞次数"]));

  const metricCount = Object.keys(detected).filter((key) => key !== "materialInfo").length;
  if (metricCount < 3) return null;
  return detected;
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
  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed) && splitMaterialInfo(cells[fixed])) return fixed;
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
  const index = columns?.[key];
  if (!Number.isFinite(index)) return "";
  const actualIndex = index + offset;
  if (actualIndex < 0) return "";
  return cells[actualIndex] || "";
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
    baseSpend: valueAt(cells, "baseSpend", columns, offset),
    cpm: valueAt(cells, "cpm", columns, offset),
    clickCost: valueAt(cells, "clickCost", columns, offset),
    payRoi: valueAt(cells, "payRoi", columns, offset),
    actualPayAmount: valueAt(cells, "actualPayAmount", columns, offset),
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
    netRevenue: valueAt(cells, "netRevenue", columns, offset),
    netOrders: valueAt(cells, "netOrders", columns, offset),
    netCostPerOrder: valueAt(cells, "netCostPerOrder", columns, offset),
    netSettlementRate: valueAt(cells, "netSettlementRate", columns, offset),
    oneHourRefundRate: valueAt(cells, "oneHourRefundRate", columns, offset),
    newFans: valueAt(cells, "newFans", columns, offset),
    comments: valueAt(cells, "comments", columns, offset),
    likes: valueAt(cells, "likes", columns, offset),
    rawCells: cells,
  };
}

function recordFromVideoCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  const columns = columnsOverride;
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

  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed)) {
    const fixedTitle = cleanLiveRoomTitle(cells[fixed]);
    if (fixedTitle) {
      return {
        index: fixed,
        materialId: `live_room:${hashText(fixedTitle)}`,
        title: fixedTitle,
        generated: true,
      };
    }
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
  if (!columnsOverride) return null;
  if (isSummaryOrHeaderRow(cells)) return null;
  const columns = columnsOverride;
  const material = liveRoomMaterialInfo(cells, columns);
  if (!material) return null;
  const offset = material.index - Number(columns.materialInfo || 0);
  const record = recordWithMetricCells(cells, tabType, material, offset, columns);
  record.materialIdSource = material.generated ? "generated_from_live_room" : "native";
  return record;
}

function recordFromMaterialCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  if (tabType === "aigc") return null;
  if (tabType === "live_room") {
    return recordFromLiveRoomCells(cells, tabType, columnsOverride);
  }
  return recordFromVideoCells(cells, tabType, columnsOverride);
}

function rowCellsFromTable(table) {
  return Array.from(table.querySelectorAll("tbody tr, tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) =>
      Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      ).map(cellText)
    )
    .filter((cells) => cells.some(Boolean));
}

function materialRowsFromTable(table, tabType) {
  const rows = rowCellsFromTable(table);
  const columns = headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows.filter((cells) => Boolean(recordFromMaterialCells(cells, tabType, columns)));
}

function collectTableFragmentRows() {
  const rows = Array.from(document.querySelectorAll("table tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) => {
      const rect = row.getBoundingClientRect();
      const cells = Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      )
        .map(cellText);
      return {
        cells,
        left: rect.left,
        top: rect.top,
        centerY: rect.top + rect.height / 2,
      };
    })
    .filter((row) => row.cells.some(Boolean));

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

function recordsFromCellsRows(rows, tabType, columnsOverride = null) {
  const columns = columnsOverride || headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows
    .map((row) => recordFromMaterialCells(row.cells || row, tabType, columns))
    .filter(Boolean);
}

function summaryLabelPattern(tabType) {
  if (tabType === "live_room") return /^共\s*\d+\s*(个)?(直播间画面|直播间)/;
  if (tabType === "aigc") {
    return /^(共\s*\d+\s*(个)?(AIGC素材|AIGC)|AIGC动态创意.*素材集合)$/i;
  }
  return /^共\s*\d+\s*(个)?视频/;
}

function isTabSummaryRow(cells, tabType) {
  return tabSummaryLabelIndex(cells, tabType) >= 0;
}

function tabSummaryLabelIndex(cells, tabType) {
  if (!Array.isArray(cells)) return -1;
  return cells.findIndex((cell) =>
    summaryLabelPattern(tabType).test(comparableText(cell))
  );
}

function totalItemsFromSummaryLabel(value) {
  const match = String(value || "").match(/共\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function aigcTotalItemsFromBanners() {
  const text = visibleText(document.body);
  const match = text.match(/AIGC动态创意为您提升在投素材数\s*(\d+)\s*条/);
  return match ? Number(match[1]) : null;
}

function totalItemsFromTabSummary(tabType, label) {
  const labelTotal = totalItemsFromSummaryLabel(label);
  if (Number.isFinite(labelTotal)) return labelTotal;
  if (tabType === "aigc") return aigcTotalItemsFromBanners() || 1;
  return labelTotal;
}

function isMetricLikeCell(value) {
  const text = comparableText(value);
  return /^[-—]?$/.test(text) || /^[￥¥]?\d[\d,]*(\.\d+)?%?$/.test(text);
}

function firstSummaryMetricIndex(cells, labelIndex) {
  for (let index = labelIndex + 1; index < cells.length; index += 1) {
    const value = comparableText(cells[index]);
    if (!value) continue;
    if (!isMetricLikeCell(value)) continue;

    const nextValues = cells
      .slice(index + 1, index + 5)
      .filter((cell) => comparableText(cell));
    const metricLikeNextCount = nextValues.filter(isMetricLikeCell).length;
    if (metricLikeNextCount >= 2) return index;
  }
  return -1;
}

function summaryMetricColumnsFromCells(cells, labelIndex) {
  const start = firstSummaryMetricIndex(cells, labelIndex);
  if (start < 0) return null;
  return {
    materialInfo: labelIndex,
    impressions: start,
    clicks: start + 1,
    clickRate: start + 2,
    conversionRate: start + 3,
    orders: start + 4,
    revenue: start + 5,
    revenueShare: start + 6,
    spend: start + 7,
    spendShare: start + 8,
    baseSpend: start + 9,
    payRoi: start + 10,
    costPerOrder: start + 11,
    actualPayAmount: start + 12,
    cpm: start + 13,
    clickCost: start + 14,
    netRoi: start + 20,
    netRevenue: start + 21,
    netOrders: start + 22,
    netCostPerOrder: start + 23,
    netSettlementRate: start + 24,
    oneHourRefundRate: start + 25,
  };
}

function tabSummaryFromCells(cells, tabType, columns) {
  if (!columns || !isTabSummaryRow(cells, tabType)) return null;
  const labelIndex = tabSummaryLabelIndex(cells, tabType);
  if (labelIndex < 0) return null;
  const label = String(cells[labelIndex] || "").trim();
  if (tabType === "aigc") {
    const offset = labelIndex - Number(columns.materialInfo || 0);
    const summary = recordWithMetricCells(
      cells,
      tabType,
      {
        materialId: null,
        title: label,
      },
      offset,
      columns
    );
    return {
      ...summary,
      totalItems: totalItemsFromTabSummary(tabType, label),
      label,
      rawCells: cells,
    };
  }
  const summaryColumns = summaryMetricColumnsFromCells(cells, labelIndex);
  if (!summaryColumns) return null;
  const summary = recordWithMetricCells(
    cells,
    tabType,
    {
      materialId: null,
      title: label,
    },
    0,
    summaryColumns
  );
  return {
    ...summary,
    totalItems: totalItemsFromSummaryLabel(label),
    label,
    rawCells: cells,
  };
}

function collectTabSummary(tabType) {
  const rows = collectTableFragmentRows();
  const columns =
    headerColumnsFromRows(rows, tabType) ||
    (tabType === "aigc" ? columnsForTab(tabType) : null);
  if (!columns) return null;
  for (const row of rows) {
    const cells = row.cells || row;
    const summary = tabSummaryFromCells(cells, tabType, columns);
    if (summary) return summary;
  }
  return null;
}

function collectMaterialRecords(tabType) {
  const tables = Array.from(document.querySelectorAll("table,.ovui-table"));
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
      const cellsRows = rowCellsFromTable(table);
      const columns = headerColumnsFromRows(cellsRows, tabType);
      const records = recordsFromCellsRows(cellsRows, tabType, columns);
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
  // 这里不能再用整页 visible text 兜底。
  // 千川页面未加载完成或 DOM 结构不匹配时，整页文案会被误识别成素材行，
  // 造成“39 条全 0”的污染数据。宁可失败，也不要保存假数据。
  const fallbackRecords = [];
  return {
    records: best?.records || fallbackRecords,
    meta: {
      source: best ? "table" : "none",
      tableCount: tables.length,
      tableIndex: best?.tableIndex ?? null,
      rowCount: best?.rowCount || fallbackRecords.length || 0,
      maxColumnCount: best?.maxColumnCount || 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function materialRecordKey(record) {
  return [
    record.tabType || "",
    record.materialId || "",
    comparableText(record.title || ""),
  ].join("::");
}

function dedupeMaterialRecords(records) {
  const byKey = new Map();
  for (const record of records) {
    const key = materialRecordKey(record);
    if (!key.replace(/:/g, "")) continue;
    if (!byKey.has(key)) {
      byKey.set(key, record);
    }
  }
  return Array.from(byKey.values());
}

function materialPageSignature(records) {
  return records.map(materialRecordKey).join("|");
}

function paginationRoot() {
  return (
    Array.from(document.querySelectorAll(".oc-table-pagination,.ovui-pagination"))
      .filter(isVisible)
      .at(-1) || document
  );
}

function isDisabledPaginationControl(element) {
  if (!element) return true;
  const ariaDisabled = String(element.getAttribute?.("aria-disabled") || "");
  const className = String(element.className || "");
  return Boolean(
    element.disabled ||
      ariaDisabled === "true" ||
      /disabled|disable|forbid|ban/i.test(className) ||
      element.closest?.("[disabled],[aria-disabled='true'],[class*='disabled']")
  );
}

function pageNumberFromElement(element) {
  const text = comparableText(cellText(element));
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function currentMaterialPageNumber() {
  const root = paginationRoot();
  const active = Array.from(
    root.querySelectorAll(
      ".ovui-page-turner__item-active,[class*='page'][class*='active'],[aria-current='page']"
    )
  )
    .filter(isVisible)
    .map(pageNumberFromElement)
    .find((value) => Number.isInteger(value));
  return active || 1;
}

function nextMaterialPageButton() {
  const root = paginationRoot();
  const current = currentMaterialPageNumber();
  const candidates = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  ).filter((element) => isVisible(element) && !isDisabledPaginationControl(element));
  const nextNumber = candidates.find(
    (element) => pageNumberFromElement(element) === current + 1
  );
  if (nextNumber) return nextNumber;

  return candidates.find((element) => {
    const text = comparableText(
      [
        cellText(element),
        element.getAttribute?.("aria-label"),
        element.getAttribute?.("title"),
        element.className,
      ].join(" ")
    ).toLowerCase();
    return (
      /下一页|下一|next|pageright|right|arrowright/.test(text) ||
      text === ">" ||
      text === "›" ||
      text === "»"
    );
  });
}

async function clickMaterialPage(pageNumber) {
  const root = paginationRoot();
  const target = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  )
    .filter(isVisible)
    .find((element) => pageNumberFromElement(element) === pageNumber);
  if (!target) return false;
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  return true;
}

async function clickNextMaterialPage() {
  const beforePage = currentMaterialPageNumber();
  const target = nextMaterialPageButton();
  if (!target) {
    return {
      moved: false,
      reason: "no_next_page_control",
      beforePage,
      afterPage: beforePage,
    };
  }
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  const afterPage = currentMaterialPageNumber();
  return {
    moved: true,
    reason: afterPage === beforePage ? "clicked_next_but_page_number_unchanged" : "",
    beforePage,
    afterPage,
  };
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

function findMaterialTypeTabByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      ".ovui-radio-group .ovui-radio-item,.ovui-radio-item,[role='tab'],[role='radio']"
    )
  ).filter(isVisible);
  const matches = (element) => {
    const text = comparableText(cellText(element));
    return labels.some((label) => text === comparableText(label));
  };
  return candidates.find(matches) || null;
}

function activeMaterialTypeTabText() {
  const active = Array.from(
    document.querySelectorAll(
      ".ovui-radio-item--checked,.ovui-radio-item[aria-checked='true'],[role='tab'][aria-selected='true'],[role='radio'][aria-checked='true']"
    )
  ).find(isVisible);
  return comparableText(cellText(active));
}

async function clickMaterialTypeTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  const normalizedLabels = labels.map(comparableText);
  const activeText = activeMaterialTypeTabText();
  if (normalizedLabels.includes(activeText)) return true;

  const target = findMaterialTypeTabByText(labels);
  if (!target) return false;
  target.click();
  await wait(1000);

  const nextActiveText = activeMaterialTypeTabText();
  return normalizedLabels.includes(nextActiveText);
}

async function clickByText(labels) {
  const target = findClickableByText(labels);
  if (!target) return false;
  target.click();
  await wait(900);
  return true;
}

const DASHBOARD_MODULE_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-full-screen"]';
const DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-off-screen"]';

function isDashboardPageLevelControl(element) {
  return Boolean(
    element?.closest?.(
      ".header-op,.op-item,.board-common-button,[class*='header-op']"
    )
  );
}

function dashboardModuleIconControl(icon) {
  if (!isVisible(icon) || isDashboardPageLevelControl(icon)) return null;
  const control =
    icon.closest?.(".board-common-icon-container-content") ||
    icon.closest?.(".board-common-icon-container") ||
    icon.closest?.(".custom-icon-op-wrapper") ||
    icon;
  if (!isVisible(control) || isDashboardPageLevelControl(control)) return null;
  return control;
}

function dashboardModuleIconControls(selector) {
  return Array.from(document.querySelectorAll(selector))
    .map((icon) => {
      const control = dashboardModuleIconControl(icon);
      if (!control) return null;
      const rect = control.getBoundingClientRect();
      return { element: control, rect };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        left.rect.top - right.rect.top ||
        right.rect.left - left.rect.left
    );
}

function dashboardModuleFullscreenButton() {
  const [candidate] = dashboardModuleIconControls(DASHBOARD_MODULE_FULLSCREEN_ICON);
  if (!candidate) return null;
  return {
    element: candidate.element,
    strategy: "module-icon:oc-icon-full-screen:first-visible",
  };
}

function dashboardModuleExitFullscreenButtons() {
  return dashboardModuleIconControls(DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON);
}

function clickDashboardModuleControl(element) {
  if (typeof element?.click !== "function") {
    throw new Error("千川大屏数据模块全屏按钮不可点击");
  }
  // 侧边抽屉可能覆盖同一屏幕坐标；直接点击已定位的 DOM 控件，避免坐标重新命中抽屉。
  element.click();
}

function isDashboardModuleFullscreenLike() {
  return dashboardModuleExitFullscreenButtons().length > 0;
}

async function waitForDashboardModuleFullscreen(attempts = 12) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isDashboardModuleFullscreenLike()) return true;
    await wait(300);
  }
  return false;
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
  if (isDashboardModuleFullscreenLike()) {
    return {
      clicked: false,
      alreadyFullscreen: true,
      strategy: "module-icon:already-fullscreen",
      moduleFullscreenLike: true,
    };
  }

  const target = dashboardModuleFullscreenButton();
  if (!target?.element) {
    throw new Error(
      "没有找到千川大屏数据模块内的「全屏」按钮：需要可见的 iconpark-icon[name='oc-icon-full-screen']，且不能是页面右上角全屏。"
    );
  }
  clickDashboardModuleControl(target.element);
  const moduleFullscreenLike = await waitForDashboardModuleFullscreen();
  if (!moduleFullscreenLike) {
    throw new Error(
      `已点击千川大屏数据模块全屏按钮，但没有检测到 oc-icon-off-screen，策略：${target.strategy}`
    );
  }
  return {
    clicked: true,
    strategy: target.strategy,
    moduleFullscreenLike,
  };
}

async function waitForRecords(tabType, attempts = 12) {
  let latest = {
    ...collectMaterialRecords(tabType),
    tabSummary: collectTabSummary(tabType),
  };
  let previousSignature = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = collectMaterialRecords(tabType);
    const tabSummary = collectTabSummary(tabType);
    latest = {
      ...result,
      tabSummary,
    };

    const hasData = result.records.length || tabSummary;
    const signature = hasData
      ? materialTableStableSignature(result.records, tabSummary)
      : "";
    if (signature && signature === previousSignature) return latest;

    previousSignature = signature;
    await wait(hasData ? MATERIAL_TABLE_STABLE_INTERVAL_MS : 500);
  }
  return latest;
}

function materialTableStableSignature(records = [], tabSummary = null) {
  const summaryCells = Array.isArray(tabSummary?.rawCells)
    ? tabSummary.rawCells.join("|")
    : "";
  const recordSignature = records
    .slice(0, 8)
    .map((record) =>
      [
        record.materialId,
        record.title,
        record.impressions,
        record.clicks,
        record.orders,
        record.revenue,
        record.spend,
      ].join(":")
    )
    .join("|");
  return `${records.length}:${summaryCells}:${recordSignature}`;
}

async function collectAllMaterialPages(tabType) {
  const collectedRecords = [];
  const pages = [];
  let tabSummary = null;
  let previousSignature = "";
  let stopReason = "";
  const maxPages = 20;

  if (isSummaryOnlyMaterialTab(tabType)) {
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const summary = result.tabSummary || collectTabSummary(tabType);
    return {
      records: [],
      tabSummary: summary,
      meta: {
        source: "summary_only",
        pageCount: 1,
        pages: [
          {
            page: 1,
            recordCount: 0,
            hasTabSummary: Boolean(summary),
            source: result.meta?.source || "",
          },
        ],
        stopReason: "summary_only_tab",
        tableCount: result.meta?.tableCount,
        tableIndex: result.meta?.tableIndex ?? null,
        rowCount: result.meta?.rowCount || 0,
        maxColumnCount: result.meta?.maxColumnCount || 0,
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  await clickMaterialPage(1);

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const currentPage = currentMaterialPageNumber();
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const records = result.records || [];
    const signature = materialPageSignature(records);
    const summary = result.tabSummary || collectTabSummary(tabType);
    if (!tabSummary && summary) tabSummary = summary;

    pages.push({
      page: currentPage,
      recordCount: records.length,
      source: result.meta?.source || "",
      signature,
    });
    collectedRecords.push(...records);

    if (pageIndex > 0 && signature && signature === previousSignature) {
      stopReason = "duplicated_page_signature";
      break;
    }
    previousSignature = signature;

    const moveResult = await clickNextMaterialPage();
    pages[pages.length - 1].nextPage = moveResult;
    if (!moveResult.moved) {
      stopReason = moveResult.reason || "no_next_page";
      break;
    }
  }
  if (!stopReason && pages.length >= maxPages) {
    stopReason = "max_pages_reached";
  }

  return {
    records: dedupeMaterialRecords(collectedRecords),
    tabSummary,
    meta: {
      source: "all_pages",
      pageCount: pages.length,
      pages,
      stopReason,
      tableCount: pages.length ? undefined : 0,
      rowCount: collectedRecords.length,
      maxColumnCount: 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

    return {
      visibleText,
      isVisible,
      cellText,
      comparableText,
      isOptionalMaterialTab,
      isMaterialTabNotFoundError,
      materialTabEmptyMessage,
      collectMaterialRecords,
      collectTabSummary,
      clickMaterialTypeTab,
      clickByText,
      enterDashboardFullscreen,
      reloadPageAfterCapture,
      collectAllMaterialPages,
      materialRecordKey,
      dedupeMaterialRecords,
      materialTableStableSignature,
    };
  }

  return { create };
});

