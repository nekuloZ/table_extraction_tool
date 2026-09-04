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

function normalizedText(value) {
  return String(value || "").trim();
}

function stablePositiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// accountId 是当前模型的主身份。旧数据缺少 accountId 时，不能仅凭同名账号跨直播间合并，
// 因此退回到直播间与账号名称的组合键，保留审计边界。
export function accountKeyOf(sheet = {}) {
  const accountId = stablePositiveId(sheet.accountId ?? sheet.account_id);
  if (accountId !== null) return `account:${accountId}`;

  const roomId = stablePositiveId(sheet.roomId ?? sheet.room_id);
  const roomScope = roomId !== null
    ? `room:${roomId}`
    : `room-name:${normalizedText(sheet.roomName) || "unresolved"}`;
  return `legacy:${roomScope}\u0000${normalizedText(sheet.accountName) || "账号未确认"}`;
}

export function accountLabelOf(sheet = {}) {
  return normalizedText(sheet.accountName) || "账号未确认";
}

export function buildLiveDataAccountTimelineRows(sheets = []) {
  const rows = new Map();
  for (const sheet of listVisibleLiveDataSheets(sheets)) {
    const accountKey = accountKeyOf(sheet);
    const row = rows.get(accountKey) || {
      accountKey,
      accountId: stablePositiveId(sheet.accountId ?? sheet.account_id),
      accountName: accountLabelOf(sheet),
      sheets: [],
    };
    row.sheets.push(sheet);
    rows.set(accountKey, row);
  }

  return [...rows.values()]
    .map((row) => ({
      ...row,
      sheets: [...row.sheets].sort((left, right) => (
        Number(left.startMinute) - Number(right.startMinute)
        || Number(left.endMinute) - Number(right.endMinute)
        || Number(left.id) - Number(right.id)
      )),
    }))
    .sort((left, right) => (
      left.accountName.localeCompare(right.accountName, "zh-CN")
      || left.accountKey.localeCompare(right.accountKey)
    ));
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
  const visibleSheets = listVisibleLiveDataSheets(sheets);
  return selectedAccountKey
    ? visibleSheets.filter((sheet) => accountKeyOf(sheet) === selectedAccountKey)
    : visibleSheets;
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
