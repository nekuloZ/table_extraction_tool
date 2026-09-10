const { isDeepStrictEqual } = require("node:util");

function conflict(code) {
  const error = new Error(code);
  Object.assign(error, { code, status: 409, expose: true });
  throw error;
}

// Internal read-only evidence collection, never an authorization to write.
// A range scan is not a whole-sheet scan or an atomic lock on a remote sheet.
function createScheduleSheetInspectionService({ sheets }) {
  const service = {
    async inspectSheet(target, { signal } = {}) {
      const sheet = await sheets.getSheet(target, { signal });
      const { rowCount, columnCount } = sheet;
      if (!Number.isSafeInteger(rowCount) || rowCount < 1 || !Number.isSafeInteger(columnCount) || columnCount < 1 ||
          columnCount > 5000 || rowCount * columnCount > 100000) conflict("LARK_SHEETS_SCAN_LIMIT");
      let lastColumn = "";
      for (let n = columnCount; n > 0; n = Math.floor((n - 1) / 26)) lastColumn = String.fromCharCode(65 + (n - 1) % 26) + lastColumn;
      const rowsPerBatch = Math.floor(5000 / columnCount);
      const structure = await sheets.getStructure(target, { signal });
      if (structure.sheetId !== target.sheetId || structure.title !== sheet.title ||
          structure.range !== `A1:${lastColumn}${rowCount}`) conflict("LARK_SHEETS_EVIDENCE_MISMATCH");
      const batches = [];
      let revision;
      for (let start = 1; start <= rowCount; start += rowsPerBatch) {
        if (signal?.aborted) conflict("LARK_SHEETS_ABORTED");
        const end = Math.min(rowCount, start + rowsPerBatch - 1);
        const batch = await service.inspectRange(target, `A${start}:${lastColumn}${end}`, { signal });
        if (batch.revision !== structure.revision) conflict("LARK_SHEETS_REVISION_CHANGED");
        if (!isDeepStrictEqual(sheet, batch.sheet)) conflict("LARK_SHEETS_STRUCTURE_CHANGED");
        if (revision !== undefined && revision !== batch.revision) conflict("LARK_SHEETS_REVISION_CHANGED");
        revision = batch.revision;
        batches.push(batch);
      }
      const finalSheet = await sheets.getSheet(target, { signal });
      if (!isDeepStrictEqual(sheet, finalSheet)) conflict("LARK_SHEETS_STRUCTURE_CHANGED");
      const permission = await sheets.checkEditPermission(target, { signal });
      if (permission.spreadsheetToken !== target.spreadsheetToken || typeof permission.canEdit !== "boolean")
        conflict("LARK_SHEETS_EVIDENCE_MISMATCH");
      const finalStructure = await sheets.getStructure(target, { signal });
      if (finalStructure.revision !== revision) conflict("LARK_SHEETS_REVISION_CHANGED");
      if (!isDeepStrictEqual(structure, finalStructure)) conflict("LARK_SHEETS_STRUCTURE_CHANGED");
      // Bracket the final metadata read with another version-bearing request.
      await sheets.readRange(target, "A1:A1", { signal, expectedRevision: revision });
      const blockers = new Set(batches.flatMap(batch => batch.blockers));
      blockers.delete("structure_protection_not_verified");
      const warnings = ["protected_ranges_not_verified"];
      if (structure.merged_cells.length) blockers.add("merged_cells_present");
      blockers.delete("write_permission_not_verified");
      if (!permission.canEdit) blockers.add("document_edit_denied");
      blockers.add("write_acceptance_not_verified");
      const complete = !blockers.has("sparse_range_evidence");
      if (complete) blockers.delete("whole_sheet_scan_not_verified");
      return { sheet, revision, batches, permission, structure, coverage: { range: `${target.sheetId}!A1:${lastColumn}${rowCount}`,
        requestedCells: rowCount * columnCount, complete }, blockers: [...blockers], warnings, safeToWrite: false };
    },
    async inspectRange(target, range, { signal } = {}) {
      const before = await sheets.getSheet(target, { signal });
      const values = await sheets.readRange(target, range, { signal });
      const options = { signal, expectedRevision: values.revision };
      const formulas = await sheets.readRange(target, range, { ...options, formula: true });
      const floating = await sheets.listFloatImages(target, { signal });
      const after = await sheets.getSheet(target, { signal });
      const finalValues = await sheets.readRange(target, range, options);
      // Also check the evidence here: a replacement adapter must not omit the guard.
      if (formulas.revision !== values.revision || finalValues.revision !== values.revision)
        conflict("LARK_SHEETS_REVISION_CHANGED");
      if (!isDeepStrictEqual(before, after)) conflict("LARK_SHEETS_STRUCTURE_CHANGED");
      if (!isDeepStrictEqual(values.values, finalValues.values)) conflict("LARK_SHEETS_VALUES_CHANGED");
      if (values.range !== `${target.sheetId}!${range}` || formulas.range !== values.range ||
          finalValues.range !== values.range || floating.sheetId !== target.sheetId || before.sheetId !== target.sheetId)
        conflict("LARK_SHEETS_EVIDENCE_MISMATCH");
      const blockers = ["structure_protection_not_verified", "whole_sheet_scan_not_verified", "write_permission_not_verified"];
      if (values.dense !== true || formulas.dense !== true || finalValues.dense !== true) blockers.push("sparse_range_evidence");
      if (floating.items.length) blockers.push("floating_images_present");
      return { sheet: before, range: values.range, revision: values.revision,
        values: values.values, formulas: formulas.values, floatingImages: floating.items,
        blockers, safeToWrite: false };
    },
  };
  return service;
}

module.exports = { createScheduleSheetInspectionService };
