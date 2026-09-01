function read(row, snake, camel) {
  return row?.[snake] ?? row?.[camel];
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function shanghaiDateText(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value);
    const fields = Object.fromEntries(
      parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value])
    );
    return `${fields.year}-${fields.month}-${fields.day}`;
  }
  return String(value || "").slice(0, 10);
}

function businessDate(row) {
  return shanghaiDateText(
    read(row, "business_date", "businessDate") ??
    read(row, "schedule_date", "scheduleDate") ??
    ""
  );
}

function absoluteMinute(row, field) {
  const date = businessDate(row);
  const minute = Number(read(row, field, field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())));
  if (!date || !Number.isInteger(minute)) return null;
  const day = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(day) ? Math.floor(day / 60_000) + minute : null;
}

function intervalFrom(row, { basis, source, id, scheduleEntryId = null } = {}) {
  const accountId = positiveInteger(read(row, "account_id", "accountId"));
  const start = absoluteMinute(row, "start_minute");
  const end = absoluteMinute(row, "end_minute");
  if (!accountId || start === null || end === null || end <= start) return null;
  return {
    accountId,
    start,
    end,
    basis,
    source,
    id: positiveInteger(id ?? read(row, "id", "id")),
    scheduleEntryId: positiveInteger(
      scheduleEntryId ?? read(row, "schedule_entry_id", "scheduleEntryId")
    ),
  };
}

function confirmedActualRows(rows = []) {
  return rows.filter((row) => Boolean(read(row, "actual_interval_confirmed_at", "actualIntervalConfirmedAt")));
}

// A confirmed actual segment replaces the plan for its whole schedule entry.
// Unconfirmed or historical rows without account_id remain intentionally outside
// automatic matching and conflict checks.
function effectiveAccountIntervals({ scheduleEntries = [], actualSheets = [] } = {}) {
  const actuals = confirmedActualRows(actualSheets);
  const actualScheduleIds = new Set(
    actuals
      .map((row) => positiveInteger(read(row, "schedule_entry_id", "scheduleEntryId")))
      .filter(Boolean)
  );
  const intervals = [];

  for (const entry of scheduleEntries) {
    if (read(entry, "cancelled_at", "cancelledAt")) continue;
    const id = positiveInteger(read(entry, "id", "id"));
    if (id && actualScheduleIds.has(id)) continue;
    const interval = intervalFrom(entry, {
      basis: "schedule",
      source: "schedule_entry",
      id,
      scheduleEntryId: id,
    });
    if (interval) intervals.push(interval);
  }

  for (const sheet of actuals) {
    const interval = intervalFrom(sheet, {
      basis: "actual",
      source: "live_data_sheet",
      id: read(sheet, "id", "id"),
    });
    if (interval) intervals.push(interval);
  }
  return intervals;
}

function accountIntervalConflict(left, right) {
  return (
    left.accountId === right.accountId &&
    left.start < right.end &&
    left.end > right.start
  );
}

function findAccountIntervalConflict(existing = [], proposed = []) {
  const orderedExisting = [...existing].sort(
    (left, right) => left.accountId - right.accountId || left.start - right.start || (left.id || 0) - (right.id || 0)
  );
  const orderedProposed = [...proposed].sort(
    (left, right) => left.accountId - right.accountId || left.start - right.start || (left.id || 0) - (right.id || 0)
  );
  for (const candidate of orderedProposed) {
    const conflict = orderedExisting.find((current) => accountIntervalConflict(current, candidate));
    if (conflict) return { existing: conflict, proposed: candidate };
  }
  for (let index = 0; index < orderedProposed.length; index += 1) {
    const conflict = orderedProposed
      .slice(index + 1)
      .find((candidate) => accountIntervalConflict(orderedProposed[index], candidate));
    if (conflict) return { existing: orderedProposed[index], proposed: conflict };
  }
  return null;
}

module.exports = {
  absoluteMinute,
  effectiveAccountIntervals,
  findAccountIntervalConflict,
  positiveInteger,
  shanghaiDateText,
};
