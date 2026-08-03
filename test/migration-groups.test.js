const assert = require("node:assert/strict");
const test = require("node:test");

const {
  flattenMigrationGroups,
  migrationGroupNames,
} = require("../src/db/migration-groups");
const { MIGRATION_GROUPS, MIGRATIONS } = require("../src/db/migrations");

test("迁移分组按业务域命名并展平成稳定执行序列", () => {
  assert.deepEqual(migrationGroupNames(MIGRATION_GROUPS), [
    "snapshots",
    "schedule",
    "live_data",
    "daily_handoffs",
    "qianchuan_data",
    "qianchuan_materials",
    "capture",
    "browser_sessions",
    "competitors",
    "collaboration",
    "quick_replies",
  ]);
  assert.deepEqual(flattenMigrationGroups(MIGRATION_GROUPS), MIGRATIONS);

  const joinedSql = MIGRATIONS.join("\n");
  assert.ok(
    joinedSql.indexOf("CREATE TABLE IF NOT EXISTS live_data_sheets") <
      joinedSql.indexOf("CREATE TABLE IF NOT EXISTS qianchuan_data_sheets")
  );
  assert.ok(
    joinedSql.indexOf("CREATE TABLE IF NOT EXISTS capture_tasks") <
      joinedSql.indexOf("ADD COLUMN IF NOT EXISTS executor_capture_task_id")
  );
});

test("迁移分组展平时拒绝重复名称和空迁移", () => {
  assert.throws(
    () =>
      flattenMigrationGroups([
        { name: "snapshots", migrations: ["SELECT 1"] },
        { name: "snapshots", migrations: ["SELECT 2"] },
      ]),
    /Duplicate migration group: snapshots/
  );

  assert.throws(
    () => flattenMigrationGroups([{ name: "empty", migrations: [] }]),
    /must contain migrations/
  );

  assert.throws(
    () => flattenMigrationGroups([{ name: "blank", migrations: ["   "] }]),
    /empty migration/
  );
});
