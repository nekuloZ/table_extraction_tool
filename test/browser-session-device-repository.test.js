const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerRepository,
} = require("../src/db/repositories/browser-session-container-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("设备凭据只保存哈希，登记时不返回原始凭据", async () => {
  const fake = createFakePool((statement, params) => {
    if (statement.startsWith("INSERT INTO browser_session_devices")) {
      assert.deepEqual(params, ["installation-a", "运营电脑", "hashed-secret"]);
      return {
        rows: [{ id: "installation-a", label: "运营电脑", credential_hash: "hashed-secret", status: "pending" }],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  fake.pool.query = async (sql, params = []) => {
    const client = await fake.pool.connect();
    return client.query(sql, params);
  };
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.registerDevice({
    id: "installation-a",
    label: "运营电脑",
    credentialHash: "hashed-secret",
  });

  assert.equal(result.status, "registered");
  assert.equal(result.device.credential_hash, "hashed-secret");
});

test("连接租约在事务内锁定范围，活跃租约不会被另一设备覆盖", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connection_leases")) {
      assert.deepEqual(params, ["compass", "水泵直播间", "大号"]);
      return { rows: [{ device_id: "installation-a", expires_at: "2026-07-11T03:02:00.000Z" }] };
    }
    if (statement.startsWith("INSERT INTO browser_session_connection_leases")) {
      throw new Error("活跃租约不能被更新");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.acquireConnectionLease({
    connection: { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
    deviceId: "installation-b",
    now: new Date("2026-07-11T03:00:00.000Z"),
    ttlMs: 120000,
  });

  assert.deepEqual(result, { status: "conflict", expiresAt: "2026-07-11T03:02:00.000Z" });
  assert.equal(fake.released, true);
});
