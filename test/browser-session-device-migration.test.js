const assert = require("node:assert/strict");
const test = require("node:test");

const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("浏览器会话迁移持久化设备凭据哈希和连接租约", () => {
  const group = MIGRATION_GROUPS.find((item) => item.name === "browser_sessions");
  const sql = group.migrations.join("\n");

  assert.match(sql, /CREATE TABLE IF NOT EXISTS browser_session_devices/);
  assert.match(sql, /credential_hash TEXT NOT NULL/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS device_id TEXT/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS browser_session_connection_leases/);
});
