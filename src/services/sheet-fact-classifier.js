function objectWithValues(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length);
}

function collectionWithValues(value) {
  if (Array.isArray(value)) return value.length > 0;
  return objectWithValues(value);
}

function numberValue(value) {
  const normalized = Number(value);
  return Number.isFinite(normalized) && normalized > 0;
}

function factSignals(sheet = {}) {
  const signals = [];
  if (objectWithValues(sheet.actual_context ?? sheet.actualContext)) signals.push("actual_context");
  if (objectWithValues(sheet.raw_metrics ?? sheet.rawMetrics)) signals.push("raw_metrics");
  if (objectWithValues(sheet.normalized_metrics ?? sheet.normalizedMetrics)) signals.push("normalized_metrics");
  if (objectWithValues(sheet.final_metrics ?? sheet.finalMetrics)) signals.push("final_metrics");
  if (objectWithValues(sheet.manual_overrides ?? sheet.manualOverrides)) signals.push("manual_overrides");
  if (numberValue(sheet.current_snapshot_id ?? sheet.currentSnapshotId)) signals.push("snapshot");
  if (collectionWithValues(sheet.snapshot_versions ?? sheet.snapshotVersions)) signals.push("snapshot_versions");
  if (numberValue(sheet.metric_version_count ?? sheet.metricVersionCount)) signals.push("metric_versions");
  if (numberValue(sheet.input_version_count ?? sheet.inputVersionCount)) signals.push("input_evidence");
  if (numberValue(sheet.material_batch_count ?? sheet.materialBatchCount)) signals.push("material_facts");
  if (String(sheet.continuation_mode ?? sheet.continuationMode ?? "auto") !== "auto") {
    signals.push("manual_continuation");
  }
  if (sheet.confirmed_at ?? sheet.confirmedAt) signals.push("completion_record");
  // `processing` / `needs_review` 只是数据单工作流状态。尤其接播等待时，
  // 系统会写入一个没有指标的 continuation_recompute 占位版本；不能把这种
  // 状态本身误判为已经发生的直播事实，否则请假取消会被永久拦截。
  return signals;
}

function classifySheetFact(sheet = {}) {
  const signals = factSignals(sheet);
  return {
    isFactual: signals.length > 0,
    signals,
  };
}

module.exports = {
  classifySheetFact,
  factSignals,
};
