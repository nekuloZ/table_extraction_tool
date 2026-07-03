const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleRepository } = require("../src/db/repositories/schedule-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("排班仓库导入替换失败时回滚并释放连接", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "ROLLBACK"].includes(statement)) return { rows: [] };
    if (statement.startsWith("DELETE FROM schedule_entries")) return { rows: [] };
    if (statement.startsWith("INSERT INTO schedule_entries")) {
      throw new Error("insert failed");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  await assert.rejects(
    repository.replaceGroup({
      scheduleDate: "2026-07-04",
      roomName: "水泵直播间",
      entries: [
        {
          startMinute: 600,
          endMinute: 720,
          hostNames: ["kimi"],
          accountName: "大号",
        },
      ],
    }),
    /insert failed/
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
  assert.ok(fake.released);
});

test("排班仓库复制空来源日期时不删除目标日期", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (
      statement.startsWith("SELECT * FROM schedule_entries") &&
      statement.includes("WHERE schedule_date = $1")
    ) {
      return { rows: [] };
    }
    if (statement.startsWith("DELETE FROM schedule_entries")) {
      throw new Error("target should not be deleted");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  const result = await repository.copyDay("2026-07-03", "2026-07-04");

  const statements = fake.calls.map((call) => call.statement);
  assert.deepEqual(result, []);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(!statements.some((statement) => statement.startsWith("DELETE FROM schedule_entries")));
  assert.ok(fake.released);
});
