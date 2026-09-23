const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("普通删除按千川、直播、排班顺序删除无实际输入的数据单", () => {
  const repository = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "src",
      "db",
      "repositories",
      "schedule-mutation-repository.js"
    ),
    "utf8"
  );
  const start = repository.indexOf("async deleteEntry(id, expectedRevision,");
  const end = repository.indexOf("async cancelEntry", start);
  const source = repository.slice(start, end);

  assert.ok(start >= 0);
  const qianchuanDelete = source.indexOf("DELETE FROM qianchuan_data_sheets");
  const liveDelete = source.indexOf("DELETE FROM live_data_sheets");
  const scheduleDelete = source.indexOf("DELETE FROM schedule_entries");
  assert.ok(qianchuanDelete >= 0);
  assert.ok(liveDelete >= 0);
  assert.ok(scheduleDelete >= 0);
  assert.match(source, /live_data_sheet_id IN \(\s*SELECT id\s*FROM live_data_sheets/);
  assert.match(source, /WHERE schedule_entry_id = \$1/);
  assert.doesNotMatch(source, /SET status = 'not_started'/);
  assert.ok(qianchuanDelete < liveDelete);
  assert.ok(liveDelete < scheduleDelete);
});

const { createScheduleMutationRepository } = require("../src/db/repositories/schedule-mutation-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

for (const compatibility of [false, true]) {
  test(`实际删除命令：${compatibility ? "兼容入口不删除数据单" : "默认入口保持关联删除顺序"}`, async () => {
    const row = {id: 71, revision: 3, room_id: 1, schedule_date: "2026-09-23",
      start_minute: 600, end_minute: 720};
    const fake = createFakePool(statement => {
      if (["BEGIN", "COMMIT", "SET LOCAL lock_timeout = '3s'"].includes(statement) ||
          statement.startsWith("SELECT pg_advisory_xact_lock")) return {rows: []};
      if (statement.startsWith("SELECT entries.* FROM schedule_entries entries") ||
          statement.startsWith("SELECT * FROM schedule_entries")) return {rows: [row]};
      if (statement.startsWith("DELETE FROM schedule_entries")) return {rows: [row]};
      if (statement.startsWith("DELETE FROM qianchuan_data_sheets") ||
          statement.startsWith("DELETE FROM live_data_sheets")) return {rows: []};
      throw new Error(`unexpected sql: ${statement}`);
    });
    const repository = createScheduleMutationRepository(fake.pool);
    const result = await repository.executeScheduleMutation({entryIds: [71]}, commands =>
      compatibility ? commands.deleteEntry(71, 3, {deleteAssociatedSheets: false}) : commands.deleteEntry(71, 3));
    assert.deepEqual(result, row);
    const deletions = fake.calls.filter(call => call.statement.startsWith("DELETE FROM"))
      .map(call => call.statement.match(/^DELETE FROM (\w+)/)[1]);
    assert.deepEqual(deletions, compatibility ? ["schedule_entries"] :
      ["qianchuan_data_sheets", "live_data_sheets", "schedule_entries"]);
    assert.ok(fake.calls.some(call => call.statement === "COMMIT"));
    assert.ok(fake.released);
  });
}
