const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  MIGRATIONS,
  createSnapshotRepository,
  toShanghaiDate,
} = require("../src/db");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { migrationGroupNames } = require("../src/db/migration-groups");

test("上海日期在 UTC 前一日下午跨入新的一天", () => {
  assert.equal(
    toShanghaiDate(new Date("2026-06-20T16:30:00.000Z")),
    "2026-06-21"
  );
});

test("迁移包含快照 JSONB、来源 IP 和当天索引", () => {
  const sql = MIGRATIONS.join("\n");

  assert.match(sql, /source_ip INET/i);
  assert.match(sql, /metrics JSONB/i);
  assert.match(sql, /modules JSONB/i);
  assert.match(sql, /business_date, uploaded_at/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_entries/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_scope_revisions/i);
  assert.match(sql, /PRIMARY KEY \(room_id, schedule_date\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_share_records/i);
  assert.match(sql, /scope_generation BIGINT NOT NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_share_deliveries/i);
  assert.match(sql, /idempotency_key UUID NOT NULL UNIQUE/i);
  assert.match(sql, /dispatch_deadline_at TIMESTAMPTZ NOT NULL/i);
  assert.match(sql, /UNIQUE \(record_id, attempt_no, target_key\)/i);
  assert.match(sql, /schedule_share_records_room_created_idx/i);
  assert.match(sql, /send_config_id BIGINT/i);
  assert.match(sql, /send_config_name_snapshot TEXT/i);
  assert.match(sql, /schedule_share_records_config_created_idx/i);
  assert.match(sql, /schedule_share_deliveries_ready_claim_idx/i);
  assert.match(sql, /schedule_share_deliveries_sending_lease_idx/i);
  assert.match(sql, /host_names JSONB/i);
  assert.match(sql, /start_minute SMALLINT/i);
  assert.match(sql, /operator_handoff_minute SMALLINT/i);
  assert.match(sql, /handoff_operator_name TEXT/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_rooms/i);
  assert.match(sql, /slot_index SMALLINT/i);
  assert.match(sql, /lark_chat_id TEXT/i);
  assert.match(sql, /account_names JSONB/i);
  assert.match(sql, /jsonb_agg\(account_name ORDER BY first_seen/i);
  assert.match(sql, /generate_series\(1,\s*5\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_streamers/i);
  assert.match(sql, /room_names JSONB/i);
  assert.match(sql, /room_ids SMALLINT\[\]/i);
  assert.match(sql, /schedule_streamers_room_ids_check/i);
  assert.match(sql, /cardinality\(room_ids\) BETWEEN 1 AND 5/i);
  assert.match(
    sql,
    /legacy_room_names[\s\S]*?WHERE BTRIM\(legacy_room\.value\) <> ''\s+AND cardinality\(streamer\.room_ids\) = 0/i
  );
  assert.match(sql, /ALTER COLUMN room_name DROP NOT NULL/i);
  assert.match(sql, /cooperation_status TEXT/i);
  assert.match(sql, /trial_abandoned/i);
  assert.match(sql, /started_on DATE/i);
  assert.match(sql, /trial_started_on DATE/i);
  assert.match(sql, /notes TEXT/i);
  assert.match(sql, /is_active BOOLEAN/i);
  assert.match(sql, /schedule_streamers_name_lower_uidx/i);
  assert.match(sql, /DROP CONSTRAINT IF EXISTS schedule_entries_end_minute_check/i);
  assert.match(sql, /end_minute <= 2880/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS correction_count INTEGER/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS schedule_entry_corrections/i);
  assert.match(sql, /before_snapshot JSONB NOT NULL/i);
  assert.match(sql, /after_snapshot JSONB NOT NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS control_shift_snapshots/i);
  assert.match(sql, /handoff_minute SMALLINT NOT NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS control_shift_overrides/i);
  assert.match(sql, /updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS live_data_sheets/i);
  assert.match(sql, /schedule_entry_id BIGINT/i);
  assert.match(sql, /predecessor_sheet_id BIGINT/i);
  assert.match(sql, /raw_metrics JSONB/i);
  assert.match(sql, /normalized_metrics JSONB/i);
  assert.match(sql, /calculated_metrics JSONB/i);
  assert.match(sql, /final_metrics JSONB/i);
  assert.match(sql, /manual_overrides JSONB/i);
  assert.match(sql, /context_overridden BOOLEAN/i);
  assert.match(sql, /actual_interval_confirmed_at TIMESTAMPTZ/i);
  assert.match(sql, /live_data_sheets_confirmed_account_interval_idx/i);
  assert.match(sql, /segment_no INTEGER NOT NULL DEFAULT 1/i);
  assert.match(sql, /live_data_sheets_schedule_segment_uidx/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS daily_handoffs/i);
  assert.match(sql, /auto_handoff_minute SMALLINT/i);
  assert.match(sql, /override_reason TEXT/i);
  assert.match(sql, /browser_plugin_installations[\s\S]*capabilities JSONB/i);
  assert.match(sql, /browser_session_connections[\s\S]*account_id BIGINT/i);
  assert.match(sql, /browser_session_connections_source_account_uidx/i);
  assert.match(sql, /account_target_smoke_at TIMESTAMPTZ/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS browser_session_account_target_rollout/i);
  assert.match(sql, /browser_session_upload_attempts_connection_idx/i);
  assert.match(sql, /jsonb_array_length\(host_names\) = 1/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_data_sheets/i);
  assert.match(sql, /live_data_sheet_id BIGINT/i);
  assert.match(sql, /qianchuan_data_sheet_id BIGINT/i);
  assert.match(sql, /predecessor_sheet_id BIGINT/i);
  assert.match(sql, /continuation_mode TEXT/i);
  assert.match(sql, /waiting_predecessor/i);
  assert.match(sql, /qianchuan_data_sheets_date_time_idx/i);
  assert.match(sql, /qianchuan_data_sheets_predecessor_idx/i);
  assert.match(sql, /qianchuan_data_sheets_schedule_entry_idx/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS comparison_accounts/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS comparison_account_aliases/i);
  assert.match(sql, /PRIMARY KEY \(room_id, source, alias_key\)/i);
  assert.match(sql, /live_account_id BIGINT/i);
  assert.match(sql, /merged_into_account_id BIGINT/i);
  assert.match(sql, /live_accounts_active_normalized_name_uidx/i);
  assert.match(sql, /comparison_accounts_active_room_live_account_uidx/i);
  assert.match(sql, /ensure_live_comparison_account_alias/i);
  assert.match(sql, /CREATE TRIGGER live_data_sheets_comparison_account_alias/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_material_capture_tasks/i);
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_material_batches/i);
  assert.match(sql, /qianchuan_data_sheet_id BIGINT NOT NULL/i);
  assert.match(sql, /ALTER COLUMN qianchuan_data_sheet_id DROP NOT NULL/i);
  assert.match(sql, /ALTER COLUMN host_name DROP NOT NULL/i);
  assert.match(sql, /qianchuan_material_batches_scope_idx/i);
  assert.match(sql, /qianchuan_material_batches_capture_task_tab_idx/i);
  assert.match(sql, /qianchuan_material_batches_import_fingerprint_idx/i);
  assert.match(sql, /raw_payload->>'importFingerprint'/i);
  assert.match(sql, /business_date, room_name, account_name, tab_type/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS qianchuan_material_items/i);
  assert.match(sql, /material_id TEXT/i);
  assert.match(sql, /pay_roi NUMERIC/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS capture_executors/i);
  assert.match(sql, /executor_type TEXT NOT NULL/i);
  assert.match(sql, /secret_hash TEXT NOT NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS capture_tasks/i);
  assert.match(sql, /target_type TEXT NOT NULL/i);
  assert.match(sql, /idempotency_key TEXT UNIQUE/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS capture_artifacts/i);
  assert.match(sql, /executor_capture_task_id BIGINT/i);
  assert.match(sql, /qianchuan_material_batches_executor_task_tab_idx/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_profiles/i);
  assert.match(sql, /manual_tags JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_live_sessions/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_scrape_runs/i);
  assert.match(sql, /profile_uid TEXT NOT NULL/i);
  assert.match(sql, /average_online_users BIGINT/i);
  assert.match(sql, /UNIQUE \(profile_uid, live_key\)/i);
  assert.match(sql, /PARTITION BY\s+profile_uid,\s+live_started_at,\s+COALESCE\(duration_seconds,\s*-1\)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_access_accounts/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_access_account_categories/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_watch_targets/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_collection_runs/i);
  assert.match(sql, /connection_source_type, connection_room_name, connection_account_name/i);
  assert.match(sql, /competitor_collection_runs_scheduled_target_uidx/i);
  assert.match(sql, /WHERE trigger_type = 'scheduled'/i);
});

test("迁移定义按 schema 域分组并保持公开执行序列", () => {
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
  assert.equal(
    MIGRATIONS.length,
    MIGRATION_GROUPS.reduce((sum, group) => sum + group.migrations.length, 0)
  );
});

test("数据库事务入口统一复用 withTransaction", () => {
  const repositoriesDir = path.join(__dirname, "..", "src", "db", "repositories");
  const repositoryFiles = fs
    .readdirSync(repositoriesDir)
    .filter((name) => name.endsWith(".js") && name !== "transaction.js");

  for (const fileName of repositoryFiles) {
    const source = fs.readFileSync(path.join(repositoriesDir, fileName), "utf8");
    assert.doesNotMatch(source, /pool\.connect\(/, `${fileName} 不应直接取连接`);
    assert.doesNotMatch(source, /query\(["'`]BEGIN["'`]\)/, `${fileName} 不应手写 BEGIN`);
    assert.doesNotMatch(source, /query\(["'`]ROLLBACK["'`]\)/, `${fileName} 不应手写 ROLLBACK`);
  }

  const migrateSource = fs.readFileSync(
    path.join(__dirname, "..", "src", "db", "migrate.js"),
    "utf8"
  );
  assert.match(migrateSource, /withTransaction/);
  assert.doesNotMatch(migrateSource, /pool\.connect\(/);
  assert.doesNotMatch(migrateSource, /query\(["'`]BEGIN["'`]\)/);
  assert.doesNotMatch(migrateSource, /query\(["'`]ROLLBACK["'`]\)/);
});

test("仓库按同一天和递增 id 查询紧邻上一条", async () => {
  const queries = [];
  const pool = {
    async query(text, values) {
      queries.push({ text, values });
      return {
        rows: [
          {
            id: 9,
            business_date: "2026-06-21",
            metrics: { dealItems: { value: 1 } },
          },
        ],
      };
    },
  };
  const repository = createSnapshotRepository(pool);

  const previous = await repository.getPreviousSnapshot("2026-06-21", 10);

  assert.equal(previous.id, 9);
  assert.match(queries[0].text, /business_date = \$1/i);
  assert.match(queries[0].text, /id < \$2/i);
  assert.deepEqual(queries[0].values, ["2026-06-21", 10]);
});
