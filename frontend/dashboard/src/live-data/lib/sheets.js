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
export function listSheetRooms(sheets = []) {
  return [
    ...new Set(
      listVisibleLiveDataSheets(sheets)
        .map((sheet) => sheet.roomName)
        .filter(Boolean)
    ),
  ];
}

export function buildRoomTabs(sheets = [], selectedRoom = "") {
  const counts = new Map();
  for (const sheet of listVisibleLiveDataSheets(sheets)) {
    if (!sheet.roomName) continue;
    counts.set(sheet.roomName, (counts.get(sheet.roomName) || 0) + 1);
  }
  if (selectedRoom && !counts.has(selectedRoom)) {
    counts.set(selectedRoom, 0);
  }
  return [...counts.entries()].map(([roomName, count]) => ({ roomName, count }));
}

export function chooseSelectedRoom(sheets = [], previousRoom = "") {
  const rooms = listSheetRooms(sheets);
  if (previousRoom && rooms.includes(previousRoom)) return previousRoom;
  return rooms[0] || "";
}

export function chooseSelectedSheetId(
  sheets = [],
  previousId = null,
  { preserveSelection = true, selectedRoom = "" } = {}
) {
  const scopedSheets = filterSheetsForRoom(sheets, selectedRoom);
  const stillExists = scopedSheets.some((sheet) => Number(sheet.id) === Number(previousId));
  if (preserveSelection && stillExists) return previousId;
  const unfinished = scopedSheets.find((sheet) => !isProcessedSheet(sheet));
  return unfinished?.id ?? scopedSheets[0]?.id ?? null;
}

export function filterSheetsForRoom(sheets = [], selectedRoom = "") {
  const visibleSheets = listVisibleLiveDataSheets(sheets);
  return selectedRoom
    ? visibleSheets.filter((sheet) => sheet.roomName === selectedRoom)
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
  { selectedRoom = "", hostFilter = "", statusFilter = "" } = {}
) {
  return filterSheetsForRoom(sheets, selectedRoom).filter(
    (sheet) =>
      (!hostFilter || sheet.hostName === hostFilter) &&
      (!statusFilter || sheet.status === statusFilter)
  );
}

export function buildSheetListModel(
  sheets = [],
  { selectedRoom = "", hostFilter = "", statusFilter = "" } = {}
) {
  const roomSheets = filterSheetsForRoom(sheets, selectedRoom);
  return {
    progress: buildDayProgress(roomSheets),
    rooms: listSheetRooms(sheets),
    hosts: listHostsForSheets(roomSheets),
    filteredSheets: filterSheets(sheets, {
      selectedRoom,
      hostFilter,
      statusFilter,
    }),
  };
}
