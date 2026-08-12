const DAY_MINUTES = 24 * 60;

function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function normalizeBusinessDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  return String(value ?? "");
}

function coveredBusinessDates(entry) {
  const scheduleDate = normalizeBusinessDate(
    entry?.scheduleDate ?? entry?.schedule_date
  );
  const start = Number(entry?.startMinute ?? entry?.start_minute);
  const end = Number(entry?.endMinute ?? entry?.end_minute);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    end <= start
  ) {
    throw new Error("schedule mutation requires a valid time range");
  }

  const dates = [];
  const finalOffset = Math.floor((end - 1) / DAY_MINUTES);
  for (let offset = Math.floor(start / DAY_MINUTES); offset <= finalOffset; offset += 1) {
    dates.push(addDays(scheduleDate, offset));
  }
  return dates;
}

function buildScheduleLockScopes(entries = []) {
  const unique = new Map();
  for (const entry of entries) {
    const roomId = Number(entry?.roomId ?? entry?.room_id);
    if (!Number.isInteger(roomId) || roomId < 1) {
      throw new Error("schedule mutation requires a stable roomId");
    }
    for (const businessDate of coveredBusinessDates(entry)) {
      const key = `${roomId}:${businessDate}`;
      unique.set(key, { roomId, businessDate });
    }
  }
  return [...unique.values()].sort(
    (left, right) =>
      left.roomId - right.roomId ||
      left.businessDate.localeCompare(right.businessDate)
  );
}

function projectionTaskKeys(entries = []) {
  const dates = new Set();
  for (const entry of entries) {
    for (const businessDate of coveredBusinessDates(entry)) {
      dates.add(businessDate);
    }
  }
  return [...dates]
    .sort()
    .flatMap((businessDate) => [
      { businessDate, projectionType: "live" },
      { businessDate, projectionType: "qianchuan" },
    ]);
}

module.exports = {
  buildScheduleLockScopes,
  coveredBusinessDates,
  normalizeBusinessDate,
  projectionTaskKeys,
};
