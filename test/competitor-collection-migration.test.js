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
