const { withTransaction } = require("../db/repositories/transaction");
const { normalizeSheetSyncTarget } = require("../domain/schedule-sheet-sync");
const { createScheduleSheetSyncContextRepository } = require("../db/repositories/schedule-sheet-sync-context-repository");
const { createScheduleSheetSyncRepository } = require("../db/repositories/schedule-sheet-sync-repository");
function fail(code) { throw Object.assign(new Error(code), { code, status: 409, expose: true }); }
function createScheduleSheetSyncConfigurationService({ pool, repository = createScheduleSheetSyncContextRepository(), ledger = createScheduleSheetSyncRepository() }) {
  return {
    list: () => withTransaction(pool, client => repository.listTargets(client)),
    async save({ target: raw, expectedRevision }) {
      const target = normalizeSheetSyncTarget(raw);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail("SYNC_TARGET_REVISION_INVALID");
      return withTransaction(pool, async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('schedule-sheet-sync-config',0))");
        const targets = await repository.listTargets(client);
        const current = targets.find(t => Number(t.roomId) === target.roomId && Number(t.productId) === target.productId && t.month === target.month);
        if (Number(current?.revision || 0) !== expectedRevision) fail("SYNC_TARGET_REVISION_CONFLICT");
        if (targets.some(t => Number(t.productId) !== target.productId && t.spreadsheetToken === target.spreadsheetToken)) fail("SYNC_WORKBOOK_PRODUCT_CONFLICT");
        if (targets.some(t => t.spreadsheetToken === target.spreadsheetToken && t.sheetId === target.sheetId && t.month !== target.month)) fail("SYNC_SHEET_MONTH_CONFLICT");
        // One product workbook, one month sheet, regardless of room/left/right.
        if (targets.some(t => Number(t.productId) === target.productId &&
          ((t.spreadsheetToken !== target.spreadsheetToken) || (t.month === target.month && t.sheetId !== target.sheetId)))) fail("SYNC_PRODUCT_WORKBOOK_CONFLICT");
        for (const t of [current, target].filter(Boolean)) {
          const key = JSON.stringify([t.spreadsheetToken,t.sheetId,t.region]);
          if ((await ledger.active(client, -1, key)).length) fail("SYNC_ACTIVE_ATTEMPT");
        }
        const saved = await repository.saveTarget(client, target, expectedRevision);
        if (!saved) fail("SYNC_TARGET_REVISION_CONFLICT");
        return { ...target, revision: Number(saved.revision) };
      });
    }
  };
}
module.exports = { createScheduleSheetSyncConfigurationService };
