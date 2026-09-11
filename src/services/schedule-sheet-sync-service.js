const { isDeepStrictEqual } = require("node:util");
const { withTransaction } = require("../db/repositories/transaction");
const { createScheduleSheetDraft, classifyUnstartedSchedule } = require("../domain/schedule-sheet-sync");
const { createScheduleSheetSyncRepository } = require("../db/repositories/schedule-sheet-sync-repository");
const { createScheduleSheetSyncContextRepository } = require("../db/repositories/schedule-sheet-sync-context-repository");
function fail(code) { throw Object.assign(new Error(code), { code, status: 409, expose: true }); }
function operationId(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail("SYNC_OPERATION_ID_INVALID");
  return value.toLowerCase();
}
// Internal ledger only. No route registered and no Feishu call here.
// readContext MUST read authoritative entry/account/periods/targets on the supplied client.
function createScheduleSheetSyncService({ pool, readContext = createScheduleSheetSyncContextRepository().readContext, repository = createScheduleSheetSyncRepository(), now = Date.now }) {
  if (typeof readContext !== "function") throw new Error("SYNC_CONTEXT_READER_REQUIRED");
  return {
    activate: () => withTransaction(pool, client => repository.activate(client)),
    async preview(scheduleId) {
      if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) fail("SYNC_ID_INVALID");
      return withTransaction(pool, async client => {
        const context = await readContext(client, scheduleId);
        if (!context) fail("SYNC_SCHEDULE_MISSING");
        let eligibility = context.baselineMaxId == null ? "not_activated" : classifyUnstartedSchedule(context.entry, Number(context.baselineMaxId), now());
        const succeeded = await repository.succeeded(client, scheduleId);
        const active = succeeded ? [] : await repository.active(client, scheduleId, "");
        if (succeeded) eligibility = "already_synced";
        else if (active.length) eligibility = active.some(a => a.state === "unknown") ? "unknown" : "running";
        return { eligibility, draft: createScheduleSheetDraft(context) };
      });
    },
    async reserve({ operationId: rawId, expectedDraft }) {
      const key = operationId(rawId);
      if (!expectedDraft || !Number.isSafeInteger(expectedDraft.scheduleId) || expectedDraft.scheduleId <= 0) fail("SYNC_DRAFT_INVALID");
      try {
        return await withTransaction(pool, async client => {
          await repository.lockOperation(client, key);
          const existing = await repository.operation(client, key);
          if (existing) {
            if (!isDeepStrictEqual(existing.draft, expectedDraft)) fail("SYNC_OPERATION_REUSED");
            // Replays never grant another send, even if the old process crashed before sending.
            return { replay: true, attempt: existing };
          }
          const activation = await repository.activation(client);
          if (!activation) fail("SYNC_NOT_ACTIVATED");
          await repository.lockOperation(client, `schedule-sheet:${expectedDraft.scheduleId}`);
          const succeeded = await repository.succeeded(client, expectedDraft.scheduleId);
          if (succeeded) return { replay: true, attempt: succeeded };
          await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('schedule-sheet-sync-config',0))");
          const context = await readContext(client, expectedDraft.scheduleId);
          if (!context) fail("SYNC_SCHEDULE_MISSING");
          if (classifyUnstartedSchedule(context.entry, Number(activation.baseline_max_id), now()) !== "eligible") fail("SYNC_SCHEDULE_INELIGIBLE");
          const draft = createScheduleSheetDraft(context);
          if (!isDeepStrictEqual(draft, expectedDraft)) fail("SYNC_PREVIEW_STALE");
          const regionKey = JSON.stringify([draft.target.spreadsheetToken, draft.target.sheetId, draft.target.region]);
          if ((await repository.active(client, draft.scheduleId, regionKey)).length) fail("SYNC_ACTIVE_ATTEMPT");
          return { replay: false, attempt: await repository.reserve(client, key, draft, regionKey) };
        });
      } catch (error) {
        if (error.code === "23505") fail("SYNC_ACTIVE_ATTEMPT");
        throw error;
      }
    },
    async bindRow({ operationId: rawId, row }) {
      const key = operationId(rawId);
      if (!Number.isSafeInteger(row) || row < 2) fail("SYNC_ROW_INVALID");
      return withTransaction(pool, async client => {
        const attempt = await repository.operation(client, key, true);
        if (!attempt || attempt.state !== "running" || attempt.receipt != null) fail("SYNC_ROW_ALREADY_BOUND");
        const context = await readContext(client, attempt.draft.scheduleId);
        const activation = await repository.activation(client);
        if (!activation || !context || classifyUnstartedSchedule(context.entry, Number(activation.baseline_max_id), now()) !== "eligible" ||
            !isDeepStrictEqual(createScheduleSheetDraft(context), attempt.draft)) fail("SYNC_PREVIEW_STALE");
        const bound = await repository.bindRow(client, key, row);
        if (!bound) fail("SYNC_ROW_ALREADY_BOUND");
        return bound;
      });
    },
    // Only trusted adapter/recovery code may call this. Success requires exact readback.
    // 'not_written' requires proof no external request was dispatched; timeout is 'unknown'.
    async recordOutcome({ operationId: rawId, state, evidence }) {
      const key = operationId(rawId);
      if (!["unknown", "succeeded", "not_written"].includes(state)) fail("SYNC_OUTCOME_INVALID");
      return withTransaction(pool, async client => {
        const attempt = await repository.operation(client, key, true);
        if (!attempt) fail("SYNC_OPERATION_MISSING");
        if (state === "succeeded" && (!evidence || evidence.complete !== true ||
          !Number.isSafeInteger(evidence.row) || evidence.row < 2 ||
          (evidence.verification === "row_values" ? (attempt.receipt?.row !== evidence.row ||
            !Number.isSafeInteger(evidence.revision) || evidence.revision < 0) : evidence.marker !== attempt.draft.marker) || !isDeepStrictEqual(evidence.target, attempt.draft.target) ||
          !isDeepStrictEqual(evidence.values, attempt.draft.values))) fail("SYNC_READBACK_MISMATCH");
        if (state === "not_written" && (!["running", "not_written"].includes(attempt.state) || evidence?.notDispatched !== true)) fail("SYNC_NO_WRITE_PROOF_REQUIRED");
        const receipt = state === "succeeded" ? (evidence.verification === "row_values" ?
          { row: evidence.row, verification: "row_values", revision: evidence.revision } : { row: evidence.row, marker: evidence.marker }) :
          { ...(attempt.receipt?.row == null ? {} : { row: attempt.receipt.row }), state };
        if (["succeeded", "not_written"].includes(attempt.state)) {
          if (attempt.state !== state || !isDeepStrictEqual(attempt.receipt, receipt)) fail("SYNC_OUTCOME_CONFLICT");
          return attempt;
        }
        return repository.finish(client, key, state, receipt);
      });
    }
  };
}
module.exports = { createScheduleSheetSyncService };
