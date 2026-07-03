const FIELD_ALIASES = {
  title: ["title", "标题", "素材标题", "视频标题"],
  materialId: ["materialId", "material_id", "素材ID", "素材 ID", "视频ID"],
  impressions: [
    "impressions",
    "整体展现次数",
    "整体展示次数",
    "展现",
    "展现次数",
    "展示次数",
    "曝光",
    "曝光次数",
  ],
  clicks: ["clicks", "整体点击次数", "点击", "点击次数"],
  clickRate: ["clickRate", "click_rate", "整体点击率", "点击率"],
  conversionRate: ["conversionRate", "conversion_rate", "整体转化率", "转化率"],
  orders: ["orders", "整体成交订单数", "成交订单", "成交订单数", "成交"],
  revenue: [
    "revenue",
    "整体成交金额(元)",
    "整体成交金额",
    "成交金额(元)",
    "成交金额",
    "支付金额",
    "GMV",
  ],
  revenueShare: ["revenueShare", "revenue_share", "整体成交金额占比", "成交金额占比"],
  spend: ["spend", "整体消耗(元)", "整体消耗", "消耗(元)", "消耗", "千川消耗"],
  spendShare: ["spendShare", "spend_share", "整体消耗占比", "消耗占比"],
  payRoi: ["payRoi", "pay_roi", "整体支付ROI", "支付ROI", "支付 ROI", "ROI"],
  averageOrderValue: [
    "averageOrderValue",
    "average_order_value",
    "客单价",
  ],
  costPerOrder: [
    "costPerOrder",
    "cost_per_order",
    "整体成交订单成本(元)",
    "整体成交订单成本",
    "成交订单成本(元)",
    "成交订单成本",
  ],
  thousandImpressionRevenue: [
    "thousandImpressionRevenue",
    "thousand_impression_revenue",
    "千次展现成交金额",
  ],
  thousandImpressionOrders: [
    "thousandImpressionOrders",
    "thousand_impression_orders",
    "千次展现成交订单",
  ],
  netRoi: ["netRoi", "net_roi", "净成交ROI", "净成交 ROI"],
  oneHourRefundRate: [
    "oneHourRefundRate",
    "one_hour_refund_rate",
    "1小时内退款率",
    "1小时退款率",
    "1h退款率",
    "1H退款率",
  ],
};

function pickValue(record, aliases) {
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(record, alias)) {
      return record[alias];
    }
  }
  return null;
}

function cleanText(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim().replace(/^"|"$/g, "").trim();
}

function parseNumberLike(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const raw = String(value).trim();
  if (!raw || raw === "-" || raw === "—") return null;

  const multiplier = raw.includes("万") ? 10_000 : 1;
  const cleaned = raw
    .replace(/[,\s￥¥%]/g, "")
    .replace(/万/g, "")
    .replace(/[^\d.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  return parsed * multiplier;
}

function parseIntegerLike(value) {
  const parsed = parseNumberLike(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  return Math.abs(parsed - rounded) < 0.000001 ? rounded : null;
}

function round(value, precision = 2) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** precision;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function finiteOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function setDerivedRatio(
  record,
  targetKey,
  numeratorKey,
  denominatorKey,
  options = {}
) {
  const numerator = finiteOrNull(record[numeratorKey]);
  const denominator = finiteOrNull(record[denominatorKey]);
  if (numerator === null || denominator === null) return;

  record[targetKey] =
    denominator > 0
      ? round(
          (numerator / denominator) * (options.multiplier || 1),
          options.precision || 2
        )
      : null;
}

function deriveMaterialMetrics(record, totals = {}) {
  const derived = { ...record };

  setDerivedRatio(derived, "clickRate", "clicks", "impressions", {
    multiplier: 100,
    precision: 4,
  });
  setDerivedRatio(derived, "conversionRate", "orders", "clicks", {
    multiplier: 100,
    precision: 4,
  });
  setDerivedRatio(derived, "payRoi", "revenue", "spend", {
    precision: 4,
  });
  setDerivedRatio(derived, "averageOrderValue", "revenue", "orders", {
    precision: 2,
  });
  setDerivedRatio(derived, "costPerOrder", "spend", "orders", {
    precision: 2,
  });
  setDerivedRatio(
    derived,
    "thousandImpressionRevenue",
    "revenue",
    "impressions",
    {
      multiplier: 1000,
      precision: 2,
    }
  );
  setDerivedRatio(
    derived,
    "thousandImpressionOrders",
    "orders",
    "impressions",
    {
      multiplier: 1000,
      precision: 4,
    }
  );

  const totalRevenue = finiteOrNull(totals.totalRevenue);
  const totalSpend = finiteOrNull(totals.totalSpend);
  const revenue = finiteOrNull(derived.revenue);
  const spend = finiteOrNull(derived.spend);

  if (totalRevenue !== null && revenue !== null) {
    derived.revenueShare =
      totalRevenue > 0 ? round((revenue / totalRevenue) * 100, 4) : null;
  }
  if (totalSpend !== null && spend !== null) {
    derived.spendShare =
      totalSpend > 0 ? round((spend / totalSpend) * 100, 4) : null;
  }

  return derived;
}

function normalizeMaterialRecord(record, options = {}) {
  const tabType = String(options.tabType || record.tabType || "video");
  const normalized = {
    tabType,
    materialId: cleanText(pickValue(record, FIELD_ALIASES.materialId)) || null,
    title: cleanText(pickValue(record, FIELD_ALIASES.title)),
    impressions: parseIntegerLike(pickValue(record, FIELD_ALIASES.impressions)),
    clicks: parseIntegerLike(pickValue(record, FIELD_ALIASES.clicks)),
    clickRate: parseNumberLike(pickValue(record, FIELD_ALIASES.clickRate)),
    conversionRate: parseNumberLike(
      pickValue(record, FIELD_ALIASES.conversionRate)
    ),
    orders: parseIntegerLike(pickValue(record, FIELD_ALIASES.orders)),
    revenue: parseNumberLike(pickValue(record, FIELD_ALIASES.revenue)),
    revenueShare: parseNumberLike(
      pickValue(record, FIELD_ALIASES.revenueShare)
    ),
    spend: parseNumberLike(pickValue(record, FIELD_ALIASES.spend)),
    spendShare: parseNumberLike(pickValue(record, FIELD_ALIASES.spendShare)),
    payRoi: parseNumberLike(pickValue(record, FIELD_ALIASES.payRoi)),
    averageOrderValue: parseNumberLike(
      pickValue(record, FIELD_ALIASES.averageOrderValue)
    ),
    costPerOrder: parseNumberLike(
      pickValue(record, FIELD_ALIASES.costPerOrder)
    ),
    thousandImpressionRevenue: parseNumberLike(
      pickValue(record, FIELD_ALIASES.thousandImpressionRevenue)
    ),
    thousandImpressionOrders: parseNumberLike(
      pickValue(record, FIELD_ALIASES.thousandImpressionOrders)
    ),
    netRoi: parseNumberLike(pickValue(record, FIELD_ALIASES.netRoi)),
    oneHourRefundRate: parseNumberLike(
      pickValue(record, FIELD_ALIASES.oneHourRefundRate)
    ),
    rawRow: record,
  };

  if (normalized.tabType === "live_room") {
    normalized.materialId = null;
    if (!normalized.title) normalized.title = "直播间画面";
  }

  return deriveMaterialMetrics(normalized, options.totals || {});
}

function splitDelimitedLine(line, delimiter) {
  const cells = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  cells.push(current.trim());
  return cells;
}

function parseMaterialCsv(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerDelimiter = lines[0].includes("|") ? "|" : ",";
  const headers = splitDelimitedLine(lines[0], headerDelimiter).map(cleanText);

  return lines.slice(1).map((line) => {
    const rowDelimiter = line.includes("|") ? "|" : headerDelimiter;
    const cells = splitDelimitedLine(line, rowDelimiter);
    return headers.reduce((record, header, index) => {
      record[header] = cleanText(cells[index] || "");
      return record;
    }, {});
  });
}

function normalizeMaterialRecords(records, options = {}) {
  if (!Array.isArray(records)) return [];
  return records
    .map((record) => normalizeMaterialRecord(record, options))
    .filter((record) => record.materialId || record.title || hasMetricValue(record));
}

function hasMetricValue(record) {
  const metricKeys = [
    "impressions",
    "clicks",
    "clickRate",
    "conversionRate",
    "orders",
    "revenue",
    "revenueShare",
    "spend",
    "spendShare",
    "payRoi",
    "averageOrderValue",
    "costPerOrder",
    "thousandImpressionRevenue",
    "thousandImpressionOrders",
    "netRoi",
    "oneHourRefundRate",
  ];
  return metricKeys.some(
    (key) => record[key] !== null && record[key] !== undefined
  );
}

function sum(records, key) {
  return records.reduce((total, record) => total + (Number(record[key]) || 0), 0);
}

function buildMaterialSummary(records) {
  const totalSpend = round(sum(records, "spend"));
  const totalRevenue = round(sum(records, "revenue"));
  const totalImpressions = Math.round(sum(records, "impressions"));
  const totalClicks = Math.round(sum(records, "clicks"));
  const totalOrders = Math.round(sum(records, "orders"));

  return {
    totalItems: records.length,
    totalSpend,
    totalRevenue,
    totalImpressions,
    totalClicks,
    totalOrders,
    payRoi: totalSpend > 0 ? round(totalRevenue / totalSpend, 4) : 0,
    activeItems: records.filter(
      (record) => (record.revenue || 0) > 0 || (record.orders || 0) > 0
    ).length,
    wasteItems: records.filter(
      (record) => (record.spend || 0) > 0 && (record.revenue || 0) === 0
    ).length,
  };
}

module.exports = {
  buildMaterialSummary,
  deriveMaterialMetrics,
  normalizeMaterialRecord,
  normalizeMaterialRecords,
  parseMaterialCsv,
};
