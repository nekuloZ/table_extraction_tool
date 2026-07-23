const assert = require("node:assert/strict");
const test = require("node:test");
const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("同行目标迁移允许达人号保存所属品类，同时兼容历史空品类目标", () => {
  const competitors = MIGRATION_GROUPS.find((group) => group.name === "competitors");
  const sql = competitors.migrations.join("\n");
  const legacyConstraint = "(target_kind = 'creator' AND primary_category = '')";
  const compatibleConstraint = "CHECK (primary_category = '' OR BTRIM(primary_category) <> '')";

  assert.match(sql, new RegExp(legacyConstraint.replace(/[()]/g, "\\$&")));
  assert.match(sql, /CHECK \(primary_category = '' OR BTRIM\(primary_category\) <> ''\)/);
  assert.ok(sql.lastIndexOf(compatibleConstraint) > sql.lastIndexOf(legacyConstraint));
});
