function uploadMinuteInShanghai(value, fallback) {
  const parsed = new Date(value);
  const date = Number.isFinite(parsed.getTime()) ? parsed : fallback;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return Number(fields.hour || 0) * 60 + Number(fields.minute || 0);
}

function normalizeMinuteForSheet(row, minute) {
  const startMinute = Number(row.start_minute);
  const endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return minute;
  }
  if (endMinute >= 24 * 60 && minute < startMinute) {
    return minute + 24 * 60;
  }
  if (endMinute < startMinute && minute < startMinute) {
    return minute + 24 * 60;
  }
  return minute;
}

function sheetTimeScore(row, minute) {
  const startMinute = Number(row.start_minute || 0);
  const endMinute = Number(row.end_minute || 0);
  const normalizedMinute = normalizeMinuteForSheet(row, minute);
  if (
    Number.isFinite(startMinute) &&
    Number.isFinite(endMinute) &&
    normalizedMinute >= startMinute &&
    normalizedMinute < endMinute
  ) {
    return 0;
  }
  return Math.min(
    Math.abs(normalizedMinute - startMinute),
    Math.abs(normalizedMinute - endMinute)
  );
}

function sheetStrictlyContainsMinute(row, minute) {
  const startMinute = Number(row.start_minute);
  let endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return true;
  }
  if (endMinute < startMinute) endMinute += 24 * 60;
  const normalizedMinute = normalizeMinuteForSheet(row, minute);
  return normalizedMinute >= startMinute && normalizedMinute < endMinute;
}

function sheetInterval(row) {
  const startMinute = Number(row.start_minute);
  let endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return null;
  }
  if (endMinute < startMinute) endMinute += 24 * 60;
  return { startMinute, endMinute };
}

function normalizeMinuteForWindow(window, minute) {
  if (window.endMinute > 24 * 60 && minute < window.startMinute) {
    return minute + 24 * 60;
  }
  return minute;
}

function accountWindowsFromSheets(rows, gapMinutes = 0) {
  const intervals = rows
    .map((row) => ({ row, interval: sheetInterval(row) }))
    .filter((item) => item.interval)
    .sort(
      (left, right) =>
        left.interval.startMinute - right.interval.startMinute ||
        Number(left.row.id || 0) - Number(right.row.id || 0)
    );

  const windows = [];
  for (const item of intervals) {
    const { row, interval } = item;
    const current = windows[windows.length - 1];
    if (!current || interval.startMinute > current.endMinute + gapMinutes) {
      windows.push({
        startMinute: interval.startMinute,
        endMinute: interval.endMinute,
        rows: [row],
      });
      continue;
    }
    current.endMinute = Math.max(current.endMinute, interval.endMinute);
    current.rows.push(row);
  }
  return windows;
}

function windowContainsMinute(window, minute, graceMinutes = 0) {
  const normalizedMinute = normalizeMinuteForWindow(window, minute);
  return (
    normalizedMinute >= window.startMinute - graceMinutes &&
    normalizedMinute <= window.endMinute + graceMinutes
  );
}

function windowDistance(window, minute) {
  const normalizedMinute = normalizeMinuteForWindow(window, minute);
  if (
    normalizedMinute >= window.startMinute &&
    normalizedMinute <= window.endMinute
  ) {
    return 0;
  }
  return Math.min(
    Math.abs(normalizedMinute - window.startMinute),
    Math.abs(normalizedMinute - window.endMinute)
  );
}

function selectSheetForMaterialUpload(candidates, uploadMinute) {
  const windows = accountWindowsFromSheets(candidates);
  const matchedWindow =
    windows.find((window) => windowContainsMinute(window, uploadMinute)) ||
    [...windows].sort(
      (left, right) =>
        windowDistance(left, uploadMinute) -
          windowDistance(right, uploadMinute) ||
        left.startMinute - right.startMinute
    )[0];

  const rows = matchedWindow?.rows?.length ? matchedWindow.rows : candidates;
  const matched = [...rows].sort((left, right) => {
    const leftInside = sheetStrictlyContainsMinute(left, uploadMinute) ? 0 : 1;
    const rightInside = sheetStrictlyContainsMinute(right, uploadMinute) ? 0 : 1;
    return (
      leftInside - rightInside ||
      sheetTimeScore(left, uploadMinute) - sheetTimeScore(right, uploadMinute) ||
      Number(left.start_minute || 0) - Number(right.start_minute || 0) ||
      Number(left.id || 0) - Number(right.id || 0)
    );
  })[0];

  return { matched, matchedWindow };
}

function formatMinuteLabel(value) {
  const normalized = ((Number(value) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

module.exports = {
  accountWindowsFromSheets,
  formatMinuteLabel,
  selectSheetForMaterialUpload,
  uploadMinuteInShanghai,
  windowContainsMinute,
};
