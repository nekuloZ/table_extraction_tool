const assert = require("node:assert/strict");
const test = require("node:test");
const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("同行目标迁移从首次启动起允许达人号保存所属品类", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");
  const legacyConstraint = "(target_kind = 'creator' AND primary_category = '')";
  const compatibleConstraint = "CHECK (primary_category = '' OR BTRIM(primary_category) <> '')";

  assert.doesNotMatch(sql, new RegExp(legacyConstraint.replace(/[()]/g, "\\$&")));
  assert.match(sql, /CHECK \(primary_category = '' OR BTRIM\(primary_category\) <> ''\)/);
  assert.ok(sql.indexOf(compatibleConstraint) >= 0);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS industry TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS sub_category TEXT NOT NULL DEFAULT ''/);
});

test("同行账号备注是档案字段，可独立持久化", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS account_note TEXT NOT NULL DEFAULT ''/);
});

test("终端会话迁移要求活跃容器唯一并持久化单调 revision", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS terminal_revision BIGINT NOT NULL DEFAULT 0/);
  assert.match(sql, /competitor_collection_sessions_active_container_unique_idx/);
  assert.match(sql, /active container mapping is not unique/);
});

test("v3 迁移将完整目录、店铺类目能力和同行目标身份分别持久化", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_platform_category_catalogs/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_platform_category_nodes/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_collection_session_capabilities/);
  assert.match(sql, /confirmation_attempt_id TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /canonical_platform_uid TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /competitor_watch_targets_active_canonical_uid_unique_idx/);
});

test("历史达人分类只按 run 已确认的目标 UID 回填，绝不按展示名匹配", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /WITH matched_profiles AS/);
  assert.match(sql, /run\.result_snapshot #>> '\{profile,uid\}'/);
  assert.match(sql, /target\.canonical_platform_uid = run\.target_snapshot ->> 'douyinAccountId'/);
  assert.match(sql, /SET\s+douyin_account_id = matched\.canonical_platform_uid/);
  assert.match(sql, /COALESCE\(profile\.douyin_account_id, ''\) = ''/);
  assert.doesNotMatch(sql, /target\.name = profile\.name/);
});

test("企业号候选查询作为一次性服务端任务持久化，不落入浏览器会话状态", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /CREATE TABLE IF NOT EXISTS competitor_identity_lookups/);
  assert.match(sql, /request_id TEXT NOT NULL UNIQUE/);
  assert.match(sql, /collection_session_id BIGINT NOT NULL\s+REFERENCES competitor_collection_sessions/);
  assert.match(sql, /candidates JSONB NOT NULL DEFAULT '\[\]'::jsonb/);
  assert.match(sql, /competitor_identity_lookups_claim_idx/);
});

test("投影恢复状态持久化 lease、冷却时间和有界 repair 索引", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /projection_lease_token TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /projection_lease_expires_at TIMESTAMPTZ/);
  assert.match(sql, /projection_retry_after TIMESTAMPTZ/);
  assert.match(sql, /projection_attempt_count INTEGER NOT NULL DEFAULT 0/);
  assert.match(sql, /competitor_collection_runs_projection_repair_idx/);
});

test("状态机收敛迁移持久化双截止、迟到收据和窄索引", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");

  assert.match(sql, /claim_deadline_at TIMESTAMPTZ/);
  assert.match(sql, /late_report_claim_token TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /terminal_report_claim_token TEXT NOT NULL DEFAULT ''/);
  assert.match(sql, /competitor_collection_runs_manual_claim_deadline_idx/);
  assert.match(sql, /trigger_type = 'manual'\s+AND status IN \('queued', 'retrying'\)/);
  assert.match(sql, /competitor_collection_runs_scheduled_execution_sla_idx/);
  assert.match(sql, /trigger_type = 'scheduled'\s+AND status IN \('queued', 'claimed', 'running', 'retrying'\)/);
});
