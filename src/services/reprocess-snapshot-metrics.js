const {
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../domain/live-data-sheet-metrics");
const { extractSnapshot } = require("../domain/extract-snapshot");

function durationMinutes(sheet) {
  return (
    Number(sheet.end_minute ?? sheet.endMinute) -
    Number(sheet.start_minute ?? sheet.startMinute)
  );
}

function rebuildStoredSheetMetrics({ sheet, rawMetrics, predecessor }) {
  const normalizedMetrics = normalizeMetrics(rawMetrics);
  // 重放脚本的接播来源由调用方按实际时段解析；绝不再读取历史
  // predecessor_sheet_id，避免旧排班/手工关系重新写回当前计算。
  const isContinuation = Boolean(predecessor) && predecessor?.status !== "not_started";
  const predecessorReady =
    !isContinuation || predecessor?.status === "completed";
  const duration = durationMinutes(sheet);
  const calculation = predecessorReady
    ? calculateMetrics(
        normalizedMetrics,
        isContinuation
          ? predecessor.normalized_metrics || predecessor.normalizedMetrics || {}
          : null,
        {
          isContinuation,
          durationMinutes: duration,
        }
      )
    : {
        metrics: {},
        warnings: [],
        waitingPredecessor: true,
      };
  const keepCompleted = sheet.status === "completed";

  return {
    raw_metrics: rawMetrics,
    normalized_metrics: normalizedMetrics,
    calculated_metrics: calculation.metrics,
    calculation_warnings: calculation.warnings,
    final_metrics: keepCompleted
      ? buildFinalMetrics(
          calculation.metrics,
          sheet.manual_overrides || sheet.manualOverrides || {},
          { durationMinutes: duration }
        )
      : {},
    status: calculation.waitingPredecessor
      ? "waiting_predecessor"
      : keepCompleted
        ? "completed"
        : "needs_review",
  };
}

async function reprocessStoredSnapshots({
  snapshots,
  getSheet,
  getActualPredecessor = async () => null,
  updateSnapshot,
  updateSheet,
}) {
  let updatedSheets = 0;

  for (const snapshot of snapshots) {
    const extracted = extractSnapshot({
      detections:
        snapshot.ocr_raw?.TextDetections ||
        snapshot.ocrRaw?.TextDetections ||
        [],
      width: Number(snapshot.image_width ?? snapshot.imageWidth),
      height: Number(snapshot.image_height ?? snapshot.imageHeight),
    });
    await updateSnapshot(snapshot.id, extracted);

    const sheetId =
      snapshot.live_data_sheet_id ?? snapshot.liveDataSheetId ?? null;
    if (!sheetId) continue;
    const sheet = await getSheet(sheetId);
    if (
      !sheet ||
      ["not_started", "processing"].includes(String(sheet.status || ""))
    ) {
      continue;
    }
    const predecessor = await getActualPredecessor(sheet);
    const rebuilt = rebuildStoredSheetMetrics({
      sheet,
      rawMetrics: extracted.metrics,
      predecessor,
    });
    await updateSheet(sheet.id, rebuilt);
    updatedSheets += 1;
  }

  return {
    reprocessedSnapshots: snapshots.length,
    updatedSheets,
  };
}

module.exports = {
  rebuildStoredSheetMetrics,
  reprocessStoredSnapshots,
};
