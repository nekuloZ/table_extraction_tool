const LIVE_DATA_COMPLETE_STATUSES = new Set([
  "completed",
  "not_started",
]);

export function buildDailyDataAttention({
  liveSheets = [],
  qianchuanSheets = [],
} = {}) {
  const safeLiveSheets = Array.isArray(liveSheets) ? liveSheets : [];
  const safeQianchuanSheets = Array.isArray(qianchuanSheets)
    ? qianchuanSheets
    : [];
  const liveIncompleteCount = safeLiveSheets.filter(
    (sheet) => !LIVE_DATA_COMPLETE_STATUSES.has(sheet?.status)
  ).length;
  const qianchuanIncompleteCount = safeQianchuanSheets.filter(
    (sheet) => sheet?.status !== "completed"
  ).length;
  const needsAttention = liveIncompleteCount + qianchuanIncompleteCount > 0;
  const pendingParts = [
    liveIncompleteCount > 0 ? `直播 ${liveIncompleteCount} 场` : "",
    qianchuanIncompleteCount > 0
      ? `千川 ${qianchuanIncompleteCount} 场`
      : "",
  ].filter(Boolean);

  return {
    needsAttention,
    liveIncompleteCount,
    qianchuanIncompleteCount,
    label: needsAttention
      ? `今日数据待补：${pendingParts.join("，")}`
      : "今日直播与千川数据已填满",
  };
}
