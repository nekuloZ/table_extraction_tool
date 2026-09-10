const { isDeepStrictEqual } = require("node:util");
const { planEmptyScheduleRow } = require("../domain/schedule-sheet-sync");
const { createScheduleSheetInspectionService } = require("./schedule-sheet-inspection-service");

// Internal single-row primitive; no route/worker is registered. Caller must reserve
// a durable attempt before invoking, and persist unknown without retrying a send.
function createScheduleSheetRowWriter({ sheets }) {
  const inspector = createScheduleSheetInspectionService({ sheets });
  return { async write({ draft: input, row, signal }) {
    if (typeof sheets.writeScheduleCells !== "function") throw Object.assign(new Error("SYNC_WRITES_DISABLED"), { code: "SYNC_WRITES_DISABLED" });
    const draft = structuredClone(input);
    const { target } = draft;
    const range = target.region === "left" ? `A${row}:G${row}` : `I${row}:O${row}`;
    // Validate coordinates before any requests.
    const probe = planEmptyScheduleRow({ draft, row });
    if (probe.reason === "row_invalid") return { ...probe, notDispatched: true };
    const permission = await sheets.checkEditPermission(target, { signal });
    if (permission.spreadsheetToken !== target.spreadsheetToken || permission.canEdit !== true)
      return { action: "conflict", reason: "document_edit_denied", notDispatched: true };
    const structure = await sheets.getStructure(target, { signal });
    if (!Array.isArray(structure.merged_cells) || structure.merged_cells.length)
      return { action: "conflict", reason: "merged_cells_present", notDispatched: true };
    const before = await inspector.inspectRange(target, range, { signal });
    if (structure.sheetId !== target.sheetId || before.revision !== structure.revision)
      return { action: "conflict", reason: "structure_changed", notDispatched: true };
    const evidence = { target, range: before.range, complete: !before.blockers.includes("sparse_range_evidence"),
      values: before.values[0], formulas: before.formulas[0], floatingImages: before.floatingImages };
    const plan = planEmptyScheduleRow({ draft, row, evidence });
    if (plan.action !== "append_candidate") return { ...plan, notDispatched: true };
    const startsAt = Date.parse(draft.scheduledStartAt);
    if (!Number.isFinite(startsAt) || Date.now() >= startsAt)
      return { action: "skip", reason: "already_started", notDispatched: true, row };
    // No range expansion, style changes, marker columns or automatic retries.
    try {
      const receipt = await sheets.writeScheduleCells(target, row, plan.cells, { signal, notAfter: startsAt });
      const after = await inspector.inspectRange(target, range, { signal });
      const expected = Array(7).fill(null);
      [0, 1, 3, 4].forEach((index, i) => { expected[index] = plan.cells[i].value; });
      const matches = rows => Array.isArray(rows) && rows.length === 1 && rows[0].length === 7 &&
        expected.every((value, i) => value === null ? rows[0][i] === null || rows[0][i] === "" : rows[0][i] === value);
      if (after.revision !== receipt.revision || !isDeepStrictEqual(before.sheet, after.sheet) ||
          !matches(after.values) || !matches(after.formulas) || after.floatingImages.length ||
          after.blockers.includes("sparse_range_evidence")) return { state: "unknown", reason: "readback_mismatch", row };
      return { state: "verified", row, target, values: draft.values, revision: after.revision };
    } catch (error) {
      if (error.code === "LARK_SHEETS_ALREADY_STARTED") return { action: "skip", reason: "already_started", notDispatched: true, row };
      // Even an error response may follow a partial write. Do not assume not-written.
      return { state: "unknown", reason: "write_or_readback_failed", row };
    }
  } };
}
module.exports = { createScheduleSheetRowWriter };
