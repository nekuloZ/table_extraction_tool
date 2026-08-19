const QIANCHUAN_HOURLY_METRIC_SOURCES = Object.freeze({
  qianchuanHourlyGmv: "qianchuanGmv",
  qianchuanHourlyNetRevenue: "qianchuanNetRevenue",
  qianchuanHourlySpend: "qianchuanSpend",
  qianchuanHourlyExposure: "qianchuanExposureCount",
  qianchuanHourlyViewers: "qianchuanViewers",
  qianchuanHourlyOrders: "qianchuanTotalDealOrders",
  qianchuanHourlyNetOrders: "qianchuanNetDealOrders",
});

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function numericMetricValue(metrics, key) {
  const value = metrics?.[key]?.value;
  return Number.isFinite(value) ? value : null;
}

// 小时化必须基于数据单实际时段；接播的 base metrics 已在调用方完成累计扣减。
function deriveQianchuanHourlyValues(metrics, durationMinutes = 0) {
  const hours = Number(durationMinutes) / 60;
  if (!Number.isFinite(hours) || hours <= 0) return {};

  return Object.fromEntries(
    Object.entries(QIANCHUAN_HOURLY_METRIC_SOURCES)
      .map(([key, sourceKey]) => {
        const sourceValue = numericMetricValue(metrics, sourceKey);
        return [key, Number.isFinite(sourceValue) ? rounded(sourceValue / hours) : null];
      })
      .filter(([, value]) => value !== null)
  );
}

module.exports = {
  QIANCHUAN_HOURLY_METRIC_SOURCES,
  deriveQianchuanHourlyValues,
};
