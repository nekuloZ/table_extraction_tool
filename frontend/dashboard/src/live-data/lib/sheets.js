import {
  accountKeyOf,
  accountLabelOf,
  buildAccountTimelineRows,
  filterAccountSheets,
} from "../../sheets/accountTimeline.js";

export { accountKeyOf, accountLabelOf };
import { buildSheetWeekAccountTabs, filterSheetWeekByAccount } from "../../lib/sheet-week.js";

export const PROCESSED_SHEET_STATUSES = new Set(["completed", "not_started"]);

export function isProcessedSheet(sheet) {
  return PROCESSED_SHEET_STATUSES.has(sheet?.status);
}

// 未开播数据单保留在后端审计中，但不应占用运营当天的数据单队列。
export function isHiddenLiveDataSheet(sheet) {
  return sheet?.status === "not_started";
}

export function listVisibleLiveDataSheets(sheets = []) {
  return sheets.filter((sheet) => !isHiddenLiveDataSheet(sheet));
}

export function canDeleteActualSegment(sheet) {
  return Number(sheet?.segmentNo ?? sheet?.segment_no ?? 1) > 1;
}

export function buildDayProgress(sheets = []) {
  const activeSheets = listVisibleLiveDataSheets(sheets).filter(
    (sheet) => !sheet.isScheduleOrphaned
  );
  const total = activeSheets.length;
  const processed = activeSheets.filter(isProcessedSheet).length;
  const remaining = Math.max(0, total - processed);
  const percent = total ? Math.round((processed / total) * 100) : 0;

  return {
    total,
    processed,
    remaining,
    percent,
    headerText:
      total > 0 ? `${total} 场排班 · ${processed} 场已处理` : "按排班顺序补齐每一场直播数据。",
    listText:
      total === 0
        ? "当天没有可生成的数据单"
        : processed === total
          ? "当天有排班的数据单已全部收口"
          : `还有 ${remaining} 条数据单需要处理`,
  };
}

export function buildLiveDataAccountTimelineRows(sheets = []) {
  return buildAccountTimelineRows(listVisibleLiveDataSheets(sheets));
}

export function buildLiveDataWeekAccountTabs(days = []) {
  return buildSheetWeekAccountTabs(days.map((day) => ({
    ...day, sheets: listVisibleLiveDataSheets(day.sheets || []),
  })));
}

export function filterLiveDataWeekByAccount(week, selectedAccountKey = "") {
  return filterSheetWeekByAccount({
    ...week,
    days: week.days.map((day) => ({
      ...day,
      sheets: listVisibleLiveDataSheets(day.sheets || []),
    })),
  }, selectedAccountKey);
}

export function chooseSelectedAccountKey(sheets = [], previousAccountKey = "") {
  const rows = buildLiveDataAccountTimelineRows(sheets);
  if (previousAccountKey && rows.some((row) => row.accountKey === previousAccountKey)) {
    return previousAccountKey;
  }
  return rows[0]?.accountKey || "";
}

export function chooseSelectedSheetId(
  sheets = [],
  previousId = null,
  { preserveSelection = true, selectedAccountKey = "" } = {}
) {
  const scopedSheets = filterSheetsForAccount(sheets, selectedAccountKey);
  const stillExists = scopedSheets.some((sheet) => Number(sheet.id) === Number(previousId));
  if (preserveSelection && stillExists) return previousId;
  const unfinished = scopedSheets.find((sheet) => !isProcessedSheet(sheet));
  return unfinished?.id ?? scopedSheets[0]?.id ?? null;
}

export function filterSheetsForAccount(sheets = [], selectedAccountKey = "") {
  return filterAccountSheets(listVisibleLiveDataSheets(sheets), selectedAccountKey);
}

export function listHostsForSheets(sheets = []) {
  return [
    ...new Set(
      listVisibleLiveDataSheets(sheets)
        .map((sheet) => sheet.hostName)
        .filter(Boolean)
    ),
  ];
}

export function filterSheets(
  sheets = [],
  { selectedAccountKey = "", hostFilter = "", statusFilter = "" } = {}
) {
  return filterSheetsForAccount(sheets, selectedAccountKey).filter(
    (sheet) =>
      (!hostFilter || sheet.hostName === hostFilter) &&
      (!statusFilter || sheet.status === statusFilter)
  );
}

export function buildSheetListModel(
  sheets = [],
  { selectedAccountKey = "", hostFilter = "", statusFilter = "" } = {}
) {
  const accountSheets = filterSheetsForAccount(sheets, selectedAccountKey);
  return {
    progress: buildDayProgress(accountSheets),
    accounts: buildLiveDataAccountTimelineRows(sheets).map(({ accountKey, accountId, accountName, sheets: rowSheets }) => ({
      accountKey,
      accountId,
      accountName,
      count: rowSheets.length,
    })),
    hosts: listHostsForSheets(accountSheets),
    filteredSheets: filterSheets(sheets, {
      selectedAccountKey,
      hostFilter,
      statusFilter,
    }),
  };
}
