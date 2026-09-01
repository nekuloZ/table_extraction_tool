const {
  effectiveAccountIntervals,
  findAccountIntervalConflict,
  positiveInteger,
  shanghaiDateText,
} = require("../../domain/effective-account-interval");

function accountOverlapError(conflict) {
  const error = new Error("同一直播账号在其他直播间已有重叠时段");
  error.status = 409;
  error.expose = true;
  error.code = "ACCOUNT_INTERVAL_OVERLAP";
  error.details = {
    accountId: conflict.proposed.accountId,
    existing: conflict.existing,
    proposed: conflict.proposed,
  };
  return error;
}

function dateText(value) {
  return shanghaiDateText(value);
}

function addDays(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function rangeFor(rows = []) {
  const dates = rows.map((row) => dateText(row.business_date ?? row.businessDate ?? row.schedule_date ?? row.scheduleDate)).filter(Boolean).sort();
  if (!dates.length) return null;
  return { startDate: addDays(dates[0], -1), endDate: addDays(dates[dates.length - 1], 1) };
}

function normalizedIds(values = []) {
  return [...new Set(values.map(positiveInteger).filter(Boolean))].sort((left, right) => left - right);
}

async function lockAccounts(client, accountIds) {
  for (const accountId of normalizedIds(accountIds)) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`live-account:${accountId}`]);
  }
}

function createAccountIntervalRepository(pool) {
  return {
    async assertAvailable({
      scheduleEntries = [],
      actualSheets = [],
      excludeScheduleEntryIds = [],
      excludeLiveDataSheetIds = [],
    } = {}) {
      const proposedRows = [...scheduleEntries, ...actualSheets];
      const accountIds = normalizedIds(
        proposedRows.map((row) => row.account_id ?? row.accountId)
      );
      if (!accountIds.length) return;
      const range = rangeFor(proposedRows);
      if (!range) return;
      await lockAccounts(pool, accountIds);
      const schedules = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE account_id = ANY($1::bigint[])
            AND cancelled_at IS NULL
            AND schedule_date >= $2::date
            AND schedule_date <= $3::date
            AND NOT (id = ANY($4::bigint[]))
        `,
        [accountIds, range.startDate, range.endDate, normalizedIds(excludeScheduleEntryIds)]
      );
      // A confirmed actual segment replaces its scheduled source even when the
      // actual account was corrected. Fetch every source schedule in scope so
      // a legacy plan cannot reappear as a phantom interval.
      const actuals = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE (
              account_id = ANY($1::bigint[])
              OR schedule_entry_id = ANY($5::bigint[])
            )
            AND actual_interval_confirmed_at IS NOT NULL
            AND business_date >= $2::date
            AND business_date <= $3::date
            AND NOT (id = ANY($4::bigint[]))
        `,
        [
          accountIds,
          range.startDate,
          range.endDate,
          normalizedIds(excludeLiveDataSheetIds),
          normalizedIds([
            ...scheduleEntries.map((entry) => entry.id),
            ...schedules.rows.map((entry) => entry.id),
          ]),
        ]
      );
      const existing = effectiveAccountIntervals({
        scheduleEntries: schedules.rows,
        actualSheets: actuals.rows,
      });
      const proposed = effectiveAccountIntervals({
        scheduleEntries,
        actualSheets,
      });
      const conflict = findAccountIntervalConflict(existing, proposed);
      if (conflict) throw accountOverlapError(conflict);
    },
  };
}

module.exports = {
  accountOverlapError,
  createAccountIntervalRepository,
  lockAccounts,
};
