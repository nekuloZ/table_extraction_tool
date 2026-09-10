const { createScheduleSheetInspectionService } = require("./schedule-sheet-inspection-service");
const { createScheduleSheetRowWriter } = require("./schedule-sheet-row-writer");

function fail(code) { throw Object.assign(new Error(code), { code }); }
function allocateRow(report, target) {
  const offset = target.region === "left" ? 0 : target.region === "right" ? 8 : -1;
  if (offset < 0 || report.sheet?.sheetId !== target.sheetId || report.coverage?.complete !== true ||
      !Array.isArray(report.blockers) || report.blockers.some(b => b !== "write_acceptance_not_verified") ||
      !Number.isSafeInteger(report.sheet.rowCount) || !Array.isArray(report.batches)) fail("SYNC_ALLOCATION_EVIDENCE_INVALID");
  let next = 1, lastOccupied = 1;
  for (const batch of report.batches) {
    const range = new RegExp(`^${target.sheetId}!A([1-9]\\d*):[A-Z]+([1-9]\\d*)$`).exec(batch.range);
    if (!range || Number(range[1]) !== next || batch.revision !== report.revision ||
        !Array.isArray(batch.values) || !Array.isArray(batch.formulas) ||
        batch.values.length !== Number(range[2]) - next + 1 || batch.formulas.length !== batch.values.length)
      fail("SYNC_ALLOCATION_EVIDENCE_INVALID");
    for (let i = 0; i < batch.values.length; i++, next++) {
      for (const cells of [batch.values[i], batch.formulas[i]]) {
        if (!Array.isArray(cells)) fail("SYNC_ALLOCATION_EVIDENCE_INVALID");
        for (let column = offset; column < offset + 7; column++) {
          if (!Object.hasOwn(cells, column) || cells[column] === undefined) fail("SYNC_ALLOCATION_EVIDENCE_INVALID");
          if (cells[column] !== null && cells[column] !== "") lastOccupied = next;
        }
      }
    }
  }
  if (next !== report.sheet.rowCount + 1) fail("SYNC_ALLOCATION_EVIDENCE_INVALID");
  if (lastOccupied >= report.sheet.rowCount) fail("SYNC_NO_EMPTY_ROW");
  return lastOccupied + 1;
}

// Internal only. ledger is the persistent sync service, not an in-memory lock.
function createScheduleSheetSyncExecutor({ ledger, sheets }) {
  const inspector = createScheduleSheetInspectionService({ sheets });
  const writer = createScheduleSheetRowWriter({ sheets });
  return { async execute({ operationId, expectedDraft, signal }) {
    if (typeof sheets.writeScheduleCells !== "function") fail("SYNC_WRITES_DISABLED");
    const reserved = await ledger.reserve({ operationId, expectedDraft });
    if (reserved.replay) return { replay: true, attempt: reserved.attempt };
    let enteredWriter = false;
    try {
      const draft = reserved.attempt.draft;
      const report = await inspector.inspectSheet(draft.target, { signal });
      const row = allocateRow(report, draft.target);
      await ledger.bindRow({ operationId, row });
      enteredWriter = true;
      const result = await writer.write({ draft, row, signal });
      const state = result.state === "verified" ? "succeeded" : result.notDispatched === true ? "not_written" : "unknown";
      const evidence = state === "succeeded" ? { ...result, complete: true, verification: "row_values" } :
        state === "not_written" ? { notDispatched: true } : undefined;
      const attempt = await ledger.recordOutcome({ operationId, state, evidence });
      return { result, attempt };
    } catch (error) {
      // Once writer is entered, unexpected failures conservatively retain the lease.
      await ledger.recordOutcome({ operationId, state: enteredWriter ? "unknown" : "not_written",
        evidence: enteredWriter ? undefined : { notDispatched: true } });
      throw error;
    }
  } };
}
module.exports = { createScheduleSheetSyncExecutor, allocateRow };
