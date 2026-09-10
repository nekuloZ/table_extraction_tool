const { createHash } = require("node:crypto");
function fail(code) { throw Object.assign(new Error(code), { code }); }
function fingerprint(draft) { return createHash("sha256").update(JSON.stringify(draft)).digest("hex"); }
function createScheduleSheetSyncOperator({ ledger, getExecutor, writesEnabled = false }) {
  return { async run({ mode = "preview", scheduleId, operationId, expectedHash, confirm = false } = {}) {
    if (!["preview", "activate", "execute"].includes(mode)) fail("SYNC_MODE_INVALID");
    if (mode !== "preview" && (writesEnabled !== true || confirm !== true)) fail("SYNC_CONFIRMATION_REQUIRED");
    if (mode === "activate") {
      const activation = await ledger.activate();
      return { mode, baselineMaxId: String(activation.baseline_max_id), note: "已启用未播排班同步资格，ID快照仅供审计；未发送任何表格写入" };
    }
    if (!Number.isSafeInteger(scheduleId) || scheduleId <= 0) fail("SYNC_ID_INVALID");
    if (mode === "execute" && (!/^[a-f0-9]{64}$/.test(expectedHash || "") ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(operationId || ""))) fail("SYNC_EXECUTE_ARGUMENTS_INVALID");
    const preview = await ledger.preview(scheduleId);
    const hash = fingerprint(preview.draft);
    if (mode === "preview") return { mode, ...preview, fingerprint: hash };
    if (expectedHash !== hash) fail("SYNC_PREVIEW_STALE");
    if (preview.eligibility !== "eligible") fail("SYNC_SCHEDULE_INELIGIBLE");
    const executor = await getExecutor();
    const result = await executor.execute({ operationId, expectedDraft: preview.draft });
    return { mode, operationId, replay: result.replay === true, state: result.attempt?.state,
      row: result.attempt?.receipt?.row ?? result.result?.row ?? null, reason: result.result?.reason ?? null };
  } };
}
module.exports = { createScheduleSheetSyncOperator, fingerprint };
