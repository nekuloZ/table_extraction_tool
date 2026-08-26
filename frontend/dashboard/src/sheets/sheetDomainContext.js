function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function streamerComparisonReturnTo(value) {
  const candidate = text(value);
  return candidate.startsWith("/streamer-comparison?") ? candidate : "";
}

export function parseSheetDomainContext(search = "", fallbackDate) {
  const params = new URLSearchParams(search);
  const date = params.get("date");
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : fallbackDate,
    room: params.get("room") || "",
    liveSheetId: positiveInteger(params.get("liveSheetId")),
    sheetId: positiveInteger(params.get("sheetId")),
    candidateId: positiveInteger(params.get("candidateId")),
    openContext: params.get("openContext") === "actual-streamer" ? "actual-streamer" : "",
    returnTo: streamerComparisonReturnTo(params.get("returnTo")),
  };
}

export function buildSheetContextSearch(search = "", { date, room, liveSheetId } = {}) {
  const params = new URLSearchParams(search);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date || "")) params.set("date", date);
  if (text(room)) params.set("room", text(room));
  else params.delete("room");
  const normalizedLiveSheetId = positiveInteger(liveSheetId);
  if (normalizedLiveSheetId) params.set("liveSheetId", String(normalizedLiveSheetId));
  else params.delete("liveSheetId");
  return params.toString();
}

export function buildDataSheetDomainDestination(path, context = {}) {
  const search = buildSheetContextSearch("", context);
  return search ? `${path}?${search}` : path;
}

export function resolveDomainSheetContext(
  sheets = [],
  { domain, room, liveSheetId, sheetId } = {}
) {
  const normalizedRoom = text(room);
  const normalizedLiveSheetId = positiveInteger(liveSheetId);
  const normalizedSheetId = positiveInteger(sheetId);
  const hasCounterpart = Boolean(normalizedLiveSheetId);
  const counterpart = hasCounterpart
    ? sheets.find((sheet) => Number(
      domain === "live" ? sheet.id : sheet.liveDataSheetId ?? sheet.live_data_sheet_id
    ) === normalizedLiveSheetId)
    : null;
  if (counterpart) {
    return {
      match: "counterpart",
      sheetId: Number(counterpart.id),
      room: counterpart.roomName || normalizedRoom,
    };
  }

  const direct = normalizedSheetId
    ? sheets.find((sheet) => Number(sheet.id) === normalizedSheetId)
    : null;
  if (direct) {
    return {
      match: "direct",
      sheetId: Number(direct.id),
      room: direct.roomName || normalizedRoom,
    };
  }

  const roomFirst = normalizedRoom
    ? sheets.find((sheet) => sheet.roomName === normalizedRoom)
    : null;
  if (roomFirst) {
    return {
      match: hasCounterpart ? "room_fallback" : "room",
      sheetId: Number(roomFirst.id),
      room: normalizedRoom,
    };
  }

  return {
    match: hasCounterpart && normalizedRoom ? "room_empty" : "none",
    sheetId: null,
    room: normalizedRoom,
  };
}
