export async function api(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
}

export async function fetchInterpret(template, params, audience) {
  return api("/api/live-comparison/interpret", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template,
      params,
      audience,
      options: { includeRawSheets: true },
    }),
  });
}

export async function fetchSheetsByDate(date) {
  const payload = await api(`/api/live-data-sheets?date=${date}`);
  return payload?.sheets || [];
}

export async function loadScheduleOptions() {
  const [rooms, streamers] = await Promise.all([
    api("/api/schedules/rooms"),
    api("/api/schedules/streamers"),
  ]);
  return {
    rooms: (rooms || []).map((item) => item.name).filter(Boolean),
    streamers: (streamers || []).map((item) => item.name).filter(Boolean),
  };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function minutesToTime(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes) % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

export function adaptInterpretGroup(group) {
  const sheets = group.sheets || [];
  const roomName = group.roomName || (sheets[0] && sheets[0].roomName) || "";
  const hostName = group.hostName || (sheets[0] && sheets[0].hostName) || "";
  const accountName = group.accountName || (sheets[0] && sheets[0].accountName) || "";
  const startMinute = group.startMinute ?? null;
  const endMinute = group.endMinute ?? null;

  let timeRange = "—";
  if (Number.isFinite(startMinute) && Number.isFinite(endMinute)) {
    timeRange = `${minutesToTime(startMinute)} - ${minutesToTime(endMinute)}`;
  }

  const adapted = {
    key: group.id,
    label: group.label,
    roomName,
    hostName,
    accountName,
    timeRange,
    rank: group.rank,
    type: group.type,
    flags: group.flags || [],
    sheets,
    durationHours: group.totalDurationMinutes ? group.totalDurationMinutes / 60 : 0,
    sheetCount: group.sheetCount,
  };
  for (const [key, metric] of Object.entries(group.metrics || {})) {
    adapted[key] = metric.value;
  }
  return adapted;
}
