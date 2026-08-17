const assert = require("node:assert/strict");
const test = require("node:test");

const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("Wave 2.b schema 同时定义稳定房间身份、字段所有权和版本子表", () => {
  const migrationGroup = MIGRATION_GROUPS.find(
    (group) => group.name === "sheet_lifecycle"
  );
  assert.ok(migrationGroup);
  const sql = migrationGroup.migrations.join("\n");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS room_id SMALLINT/);
  assert.match(sql, /schedule_context JSONB/);
  assert.match(sql, /actual_context JSONB/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS sheet_metric_versions/);
  assert.match(sql, /confirmed_version_id BIGINT/);
  assert.match(sql, /origin TEXT NOT NULL DEFAULT 'legacy_snapshot'/);
  assert.match(sql, /calculation_version TEXT NOT NULL DEFAULT 'legacy-v1'/);
  assert.match(sql, /ALTER COLUMN snapshot_id DROP NOT NULL/);
  assert.match(sql, /num_nonnulls\(live_data_sheet_id, qianchuan_data_sheet_id\) = 1/);
  assert.match(sql, /room identity preflight failed/);
});
