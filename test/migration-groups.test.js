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
    "sheet_lifecycle",
    "sheet_input_versioning",
    "actual_data_sheet_foundation",
    "sheet_day_projection",
    "comparison_accounts",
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
  assert.match(joinedSql, /ADD COLUMN IF NOT EXISTS room_id SMALLINT/i);
  assert.match(joinedSql, /schedule room identity preflight failed/i);
  assert.match(joinedSql, /schedule overlap preflight failed/i);
  assert.match(joinedSql, /CREATE EXTENSION IF NOT EXISTS btree_gist/i);
  assert.match(joinedSql, /schedule_entries_room_time_excl/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS schedule_projection_tasks/i);
  assert.match(joinedSql, /schedule_projection_tasks_claim_idx/i);
  assert.match(joinedSql, /last_error_code TEXT/i);
  assert.match(joinedSql, /projection_type = 'data_sheets'/i);
  assert.match(joinedSql, /ADD COLUMN IF NOT EXISTS streamer_id BIGINT/i);
  assert.match(joinedSql, /ADD COLUMN IF NOT EXISTS host_name_snapshot TEXT/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS schedule_streamer_aliases/i);
  assert.match(joinedSql, /schedule_streamer_identity_issues/i);
  assert.match(joinedSql, /legacy_qualified_name/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS sheet_input_versions/i);
  assert.match(joinedSql, /sheet_metric_versions_input_adoption_idx/i);
  assert.match(joinedSql, /validate_sheet_metric_version_input_target/i);
  assert.match(joinedSql, /manual_calculated/i);
  assert.match(joinedSql, /occurrence_state IN \('waiting', 'recorded', 'not_started'\)/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS live_data_sheet_context_versions/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS qianchuan_live_sheet_link_versions/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS comparison_accounts/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS comparison_account_aliases/i);
  assert.doesNotMatch(
    joinedSql,
    /UPDATE qianchuan_data_sheets\s+SET live_data_sheet_id = NULL/i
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
