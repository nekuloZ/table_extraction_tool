function hasScheduleEntryReference(sheet = {}) {
  const value = sheet.schedule_entry_id ?? sheet.scheduleEntryId;
  return value !== null && value !== undefined;
}

function hasActualInput(sheet = {}) {
  return Boolean(sheet.has_actual_input ?? sheet.hasActualInput);
}

function historyClassification(sheet = {}, { liveSheet } = {}) {
  if (sheet.live_data_sheet_id !== undefined || sheet.liveDataSheetId !== undefined) {
    const liveDataSheetId = sheet.live_data_sheet_id ?? sheet.liveDataSheetId;
    // 千川可以先独立录入，随后才由运营显式关联实际直播数据单；未关联本身不是历史。
    if (liveDataSheetId === null || liveDataSheetId === undefined) {
      return hasScheduleEntryReference(sheet) || hasActualInput(sheet)
        ? { isHistory: false, readOnlyReason: null }
        : { isHistory: true, readOnlyReason: "SCHEDULE_DELETED" };
    }
    if (
      sheet.live_source_missing === true ||
      sheet.liveSourceMissing === true ||
      liveSheet === null
    ) {
      return { isHistory: true, readOnlyReason: "MISSING_LIVE_SOURCE" };
    }
    if (liveSheet && !hasScheduleEntryReference(liveSheet) && !hasActualInput(liveSheet)) {
      return { isHistory: true, readOnlyReason: "SOURCE_SCHEDULE_DELETED" };
    }
    return { isHistory: false, readOnlyReason: null };
  }
  return hasScheduleEntryReference(sheet) || hasActualInput(sheet)
    ? { isHistory: false, readOnlyReason: null }
    : { isHistory: true, readOnlyReason: "SCHEDULE_DELETED" };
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
  hasScheduleEntryReference,
  hasActualInput,
  historyClassification,
  partitionSheetsByHistory,
};
