function shanghaiDateText(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.valueOf())) {
      throw new TypeError("schedule date must be valid");
    }
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value);
    const values = Object.fromEntries(
      parts
        .filter((part) => ["year", "month", "day"].includes(part.type))
        .map((part) => [part.type, part.value])
    );
    return `${values.year}-${values.month}-${values.day}`;
  }

  const text = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new TypeError("schedule date must use YYYY-MM-DD");
  }
  return text;
}

function entryValue(entry, camelCaseName, snakeCaseName) {
  return entry?.[camelCaseName] ?? entry?.[snakeCaseName];
}

function scheduleEntryStartAt(entry) {
  const scheduleDate = shanghaiDateText(
    entryValue(entry, "scheduleDate", "schedule_date")
  );
  const startMinute = Number(entryValue(entry, "startMinute", "start_minute"));
  if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute >= 1440) {
    throw new TypeError("schedule start minute must be between 0 and 1439");
  }

  const midnight = Date.parse(`${scheduleDate}T00:00:00+08:00`);
  return new Date(midnight + startMinute * 60_000);
}

function isScheduleEntryLocked(entry, now = new Date()) {
  if (entryValue(entry, "lockedAt", "locked_at")) return true;
  const current = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(current.valueOf())) {
    throw new TypeError("now must be a valid date");
  }
  return current.valueOf() >= scheduleEntryStartAt(entry).valueOf();
}

module.exports = {
  isScheduleEntryLocked,
  scheduleEntryStartAt,
};
