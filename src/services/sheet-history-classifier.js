function hasScheduleEntryReference(sheet = {}) {
  const value = sheet.schedule_entry_id ?? sheet.scheduleEntryId;
  return value !== null && value !== undefined;
}

function hasActualInput(sheet = {}) {
  return Boolean(sheet.has_actual_input ?? sheet.hasActualInput);
}

function isNotStartedSheet(sheet = {}) {
  return String(sheet?.status || "") === "not_started" ||
    String(sheet?.occurrence_state ?? sheet?.occurrenceState ?? "") === "not_started";
}

function historyClassification(sheet = {}, { liveSheet } = {}) {
  // 排班删除是最高优先级：保留数据库证据供审计，但绝不再作为业务数据单。
  if (isNotStartedSheet(sheet)) {
    return { isHistory: true, readOnlyReason: "SCHEDULE_DELETED" };
  }
  if (sheet.live_data_sheet_id !== undefined || sheet.liveDataSheetId !== undefined) {
    const liveDataSheetId = sheet.live_data_sheet_id ?? sheet.liveDataSheetId;
    // 千川业务单只能是直播实际场次的子单。旧的无父单记录仍保留在库中，
    // 但不能再通过人工关联恢复为业务数据单。
    if (liveDataSheetId === null || liveDataSheetId === undefined) {
      return { isHistory: true, readOnlyReason: "MISSING_LIVE_SOURCE" };
    }
    if (
      sheet.live_source_missing === true ||
      sheet.liveSourceMissing === true ||
      liveSheet === null
    ) {
      return { isHistory: true, readOnlyReason: "MISSING_LIVE_SOURCE" };
    }
    // JOIN 元数据和批量读取使用同一父单判定，旧子单状态滞后也不放行。
    const source = liveSheet ?? {
      status: sheet.live_source_status ?? sheet.liveSourceStatus,
      occurrence_state: sheet.live_source_occurrence_state ?? sheet.liveSourceOccurrenceState,
      schedule_entry_id: sheet.live_source_schedule_entry_id ?? sheet.liveSourceScheduleEntryId,
      has_actual_input: sheet.live_source_has_actual_input ?? sheet.liveSourceHasActualInput,
    };
    const hasSourceContext = liveSheet !== undefined ||
      Object.hasOwn(sheet, "live_source_schedule_entry_id") ||
      Object.hasOwn(sheet, "liveSourceScheduleEntryId");
    if (isNotStartedSheet(source) ||
        (hasSourceContext && !hasScheduleEntryReference(source) && !hasActualInput(source))) {
      return { isHistory: true, readOnlyReason: "SOURCE_SCHEDULE_DELETED" };
    }
    return { isHistory: false, readOnlyReason: null };
  }
  return { isHistory: false, readOnlyReason: null };
}

function partitionSheetsByHistory(sheets = [], optionsForSheet = () => ({})) {
  const current = [];
  const history = [];
  for (const sheet of sheets) {
    const classification = historyClassification(sheet, optionsForSheet(sheet));
    const item = { ...sheet, read_only_reason: classification.readOnlyReason };
    if (classification.isHistory) history.push(item);
    else current.push(item);
  }
  return { current, history };
}

module.exports = {
  isNotStartedSheet,
  hasScheduleEntryReference,
  hasActualInput,
  historyClassification,
  partitionSheetsByHistory,
};
