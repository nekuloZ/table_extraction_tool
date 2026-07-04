const test = require("node:test");
const assert = require("node:assert/strict");
const { migrate } = require("../src/db/migrate");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("迁移失败且回滚失败时保留原始异常并附带 rollbackError", async () => {
  const fake = createFakePool((statement) => {
    if (statement === "BEGIN") return { rows: [] };
    if (statement === "ROLLBACK") throw new Error("rollback failed");
    if (/CREATE TABLE IF NOT EXISTS snapshots/i.test(statement)) {
      throw new Error("migration failed");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });

  await assert.rejects(
    migrate(fake.pool),
    (error) => {
      assert.equal(error.message, "migration failed");
      assert.equal(error.rollbackError?.message, "rollback failed");
      return true;
    }
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
  assert.ok(fake.released);
});
