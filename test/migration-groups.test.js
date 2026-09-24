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
    "schedule_configuration",
    "live_data",
    "daily_handoffs",
    "qianchuan_data",
    "qianchuan_materials",
    "capture",
    "browser_sessions",
    "account_target_connections",
    "connection_identity",
    "multi_session_capture",
    "competitors",
    "collaboration",
    "quick_replies",
    "sheet_lifecycle",
    "live_account_intervals",
    "sheet_input_versioning",
    "plugin_capture_lifecycle",
    "actual_data_sheet_foundation",
    "sheet_day_projection",
    "comparison_accounts",
    "account_product_periods",
    "schedule_sheet_sync",
    "competitor_profile_metadata",
    "competitor_profile_confirmation",
    "competitor_avatar_storage",
    "employee_auth",
    "capture_executor_auth",
    "collaboration_employee_audit",
    "sheet_screenshot_backup",
    "sheet_screenshot_delete",
    "streamer_lifecycle",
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
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS live_accounts/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS schedule_room_accounts/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS schedule_send_configs/i);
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
  assert.match(joinedSql, /actual_interval_confirmed_at TIMESTAMPTZ/i);
  assert.match(joinedSql, /live_data_sheets_confirmed_account_interval_idx/i);
  assert.match(joinedSql, /browser_session_connections_source_account_uidx/i);
  assert.match(joinedSql, /browser_session_account_target_rollout/i);
  assert.match(joinedSql, /account_target_smoke_at TIMESTAMPTZ/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS browser_session_connection_aliases/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS browser_session_connection_leases_v2/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS browser_session_connection_bindings/i);
  assert.match(joinedSql, /ADD COLUMN IF NOT EXISTS container_id TEXT/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS account_target_cutover_mappings/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS plugin_capture_contexts/i);
  assert.match(joinedSql, /CREATE TABLE IF NOT EXISTS plugin_capture_events/i);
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
