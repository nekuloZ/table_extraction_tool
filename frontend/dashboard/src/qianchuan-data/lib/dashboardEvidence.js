const TREND_TIME_KEYS = [
  "timestamp",
  "Timestamp",
  "time",
  "Time",
  "date",
  "Date",
  "stat_time",
  "statTime",
];

const TREND_METRICS = [
  {
    key: "netRevenue",
    label: "净成交金额",
    sourceKeys: [
      "total_order_settle_amount_realtime_for_roi2_1h",
      "qianchuanNetRevenue",
      "netRevenue",
    ],
  },
  {
    key: "spend",
    label: "消耗",
    sourceKeys: ["stat_real_cost_for_roi2", "qianchuanSpend", "spend"],
  },
];

function readValue(row, keys) {
  for (const key of keys) {
    const candidate = row?.[key];
    const value = Number(
      candidate && typeof candidate === "object" ? candidate.value : candidate
    );
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function readTime(row = {}) {
  for (const key of TREND_TIME_KEYS) {
    const value = String(row[key] || "").trim();
    if (value) return value;
  }
  return "";
}

export function qianchuanTrendPoints(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row, index) => {
      const point = { id: `${readTime(row)}-${index}`, time: readTime(row) };
      let hasMetric = false;
      for (const metric of TREND_METRICS) {
        const value = readValue(row, metric.sourceKeys);
        point[metric.key] = value;
        hasMetric ||= value !== null;
      }
      return point.time && hasMetric ? point : null;
    })
    .filter(Boolean);
}

export function buildQianchuanDashboardEvidenceState(captures = []) {
  const latest = Array.isArray(captures) ? captures[0] || null : null;
  if (!latest) {
    return { status: "empty", latest: null, trendPoints: [] };
  }
  const trend = latest.trend || {};
  return {
    status: latest.status || "unknown",
    latest,
    trendPoints: qianchuanTrendPoints(trend.rows),
    metricCount: Number(latest.metricsCount || 0),
    trendAvailability: trend.availability || "not_captured",
    trendPointCount: Number(trend.pointCount || 0),
    actionAvailability: latest.actionLog?.availability || "not_captured",
    actionEventCount: Number(latest.actionLog?.eventCount || 0),
  };
}

export const QIANCHUAN_TREND_METRICS = TREND_METRICS;
