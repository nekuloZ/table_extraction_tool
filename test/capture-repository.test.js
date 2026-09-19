const test = require("node:test");
const assert = require("node:assert/strict");
const { createCaptureRepository } = require("../src/db/repositories/capture-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("executor registration uses one scoped insert and does not persist raw device credentials", async () => {
  const fake = createFakePool(() => ({ rows: [] }));
  const result = await createCaptureRepository(await fake.pool.connect()).createExecutor({
    executorType: "qianchuan_material", roomName: "fixture-room", accountName: "fixture-account",
    deviceId: "fixture-device", deviceCredentialHash: "hashed-proof", connectionId: 42,
    secretHash: "hashed-secret",
  });
  assert.equal(result, null);
  assert.equal(fake.calls.length, 1);
  assert.match(fake.calls[0].statement, /INSERT INTO capture_executors/);
  assert.match(fake.calls[0].statement, /connection\.owner_device_id = device\.id/);
  assert.match(fake.calls[0].statement, /device\.status = 'authorized'/);
  assert.match(fake.calls[0].statement, /connection\.connection_id = \$12/);
  assert.deepEqual(fake.calls[0].params.slice(-3), ["fixture-device", "hashed-proof", 42]);
});

test("采集仓库没有可领取任务时提交事务并释放连接", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT task.* FROM capture_tasks")) {
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE capture_tasks")) {
      throw new Error("task should not be updated");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createCaptureRepository(fake.pool);

  const result = await repository.claimNextTask(7);

  const statements = fake.calls.map((call) => call.statement);
  assert.equal(result, null);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(!statements.includes("ROLLBACK"));
  assert.ok(fake.released);
});

test("采集仓库领取任务失败时保留原始异常并附带 rollbackError", async () => {
  const fake = createFakePool((statement) => {
    if (statement === "BEGIN") return { rows: [] };
    if (statement === "ROLLBACK") throw new Error("rollback failed");
    if (statement.startsWith("SELECT task.* FROM capture_tasks")) {
      return { rows: [{ id: 42 }] };
    }
    if (statement.startsWith("UPDATE capture_tasks")) {
      throw new Error("claim update failed");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createCaptureRepository(fake.pool);

  await assert.rejects(
    repository.claimNextTask(7),
    (error) => {
      assert.equal(error.message, "claim update failed");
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
