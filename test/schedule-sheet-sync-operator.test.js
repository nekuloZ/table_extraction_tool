const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleSheetSyncOperator, fingerprint } = require("../src/services/schedule-sheet-sync-operator");
const { parseArgs } = require("../scripts/schedule-sheet-sync");
const draft = { scheduleId: 2, target: { sheetId: "sheet" }, values: { hostName: "主播" } };
const execute = { mode: "execute", scheduleId: 2, operationId: "00000000-0000-4000-8000-000000000001", expectedHash: fingerprint(draft), confirm: true };
function setup({ enabled = true, eligibility = "eligible" } = {}) {
  const calls = [];
  const operator = createScheduleSheetSyncOperator({ writesEnabled: enabled, ledger: {
    preview: async () => { calls.push("preview"); return { draft, eligibility }; },
    activate: async () => { calls.push("activate"); return { baseline_max_id: 55 }; },
  }, getExecutor: async () => { calls.push("factory"); return { execute: async input => {
    calls.push(input); return { attempt: { state: "succeeded", receipt: { row: 12 } } };
  } }; } });
  return { operator, calls };
}
test("默认只预览，无写开关也可用，不构造网络写入器", async () => {
  const f = setup({ enabled: false }); const result = await f.operator.run({ scheduleId: 2 });
  assert.equal(result.fingerprint, fingerprint(draft)); assert.deepEqual(f.calls, ["preview"]);
});
test("启用/发送必须同时打开开关和确认", async () => {
  for (const mode of ["activate", "execute"]) for (const enabled of [false, true]) for (const confirm of [false, true]) {
    if (enabled && confirm) continue;
    const f = setup({ enabled }); await assert.rejects(f.operator.run({ ...execute, mode, confirm }), { code: "SYNC_CONFIRMATION_REQUIRED" });
    assert.deepEqual(f.calls, []);
  }
});
test("启用只记录边界，不读表或发送", async () => {
  const f = setup(); assert.equal((await f.operator.run({ mode: "activate", confirm: true })).baselineMaxId, "55");
  assert.deepEqual(f.calls, ["activate"]);
});
test("指纹变化或历史排班阻止构造写入器", async () => {
  const f = setup(); await assert.rejects(f.operator.run({ ...execute, expectedHash: "a".repeat(64) }), { code: "SYNC_PREVIEW_STALE" });
  assert.deepEqual(f.calls, ["preview"]);
  const h = setup({ eligibility: "historical" }); await assert.rejects(h.operator.run(execute), { code: "SYNC_SCHEDULE_INELIGIBLE" });
  assert.deepEqual(h.calls, ["preview"]);
});
test("单条发送使用重读草稿而非用户传入值", async () => {
  const f = setup(); const result = await f.operator.run({ ...execute, draft: { fake: true } });
  assert.deepEqual(f.calls[2], { operationId: execute.operationId, expectedDraft: draft });
  assert.equal(result.row, 12); assert.equal(result.state, "succeeded");
});
test("错误参数拒绝，CLI不接受额外目标或重复开关", async () => {
  for (const args of [["--target", "other"], ["--confirm", "--confirm"], ["--schedule-id"], ["--schedule-id", "2.5"]]) assert.throws(() => parseArgs(args));
  assert.deepEqual(parseArgs(["--schedule-id", "2"]), { mode: "preview", scheduleId: 2 });
  const f = setup(); await assert.rejects(f.operator.run({ ...execute, operationId: "bad" }), { code: "SYNC_EXECUTE_ARGUMENTS_INVALID" });
  assert.deepEqual(f.calls, []);
});
