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
  return {
    live: {
      needsAttention: liveIncompleteCount > 0,
      incompleteCount: liveIncompleteCount,
      label:
        liveIncompleteCount > 0
          ? `今日直播数据待补 ${liveIncompleteCount} 场`
          : "今日直播数据已填满",
    },
    qianchuan: {
      needsAttention: qianchuanIncompleteCount > 0,
      incompleteCount: qianchuanIncompleteCount,
      label:
        qianchuanIncompleteCount > 0
          ? `今日千川数据待补 ${qianchuanIncompleteCount} 场`
          : "今日千川数据已填满",
    },
  };
}
