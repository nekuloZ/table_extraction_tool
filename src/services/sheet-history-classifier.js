function hasScheduleEntryReference(sheet = {}) {
  const value = sheet.schedule_entry_id ?? sheet.scheduleEntryId;
  return value !== null && value !== undefined;
}

function historyClassification(sheet = {}, { liveSheet } = {}) {
  if (sheet.live_data_sheet_id !== undefined || sheet.liveDataSheetId !== undefined) {
    const liveDataSheetId = sheet.live_data_sheet_id ?? sheet.liveDataSheetId;
    if (
      liveDataSheetId === null ||
      liveDataSheetId === undefined ||
      sheet.live_source_missing === true ||
      sheet.liveSourceMissing === true ||
      liveSheet === null
    ) {
      return { isHistory: true, readOnlyReason: "MISSING_LIVE_SOURCE" };
    }
    if (liveSheet && !hasScheduleEntryReference(liveSheet)) {
      return { isHistory: true, readOnlyReason: "SOURCE_SCHEDULE_DELETED" };
    }
    return { isHistory: false, readOnlyReason: null };
  }
  return hasScheduleEntryReference(sheet)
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
  historyClassification,
  partitionSheetsByHistory,
};
