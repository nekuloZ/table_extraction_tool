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

export function adaptInterpretGroup(group) {
  const adapted = {
    key: group.id,
    label: group.label,
    rank: group.rank,
    type: group.type,
    flags: group.flags || [],
    sheets: group.sheets || [],
    durationHours: group.totalDurationMinutes ? group.totalDurationMinutes / 60 : 0,
    sheetCount: group.sheetCount,
  };
  for (const [key, metric] of Object.entries(group.metrics || {})) {
    adapted[key] = metric.value;
  }
  return adapted;
}
