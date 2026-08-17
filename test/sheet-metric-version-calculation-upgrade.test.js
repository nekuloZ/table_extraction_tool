const assert = require("node:assert/strict");
const test = require("node:test");

const { MIGRATION_GROUPS } = require("../src/db/migrations");

test("历史直播版本缺少千次曝光成本时追加系统重算版本，不覆盖原版本", () => {
  const group = MIGRATION_GROUPS.find(
    (item) => item.name === "sheet_input_versioning"
  );
  assert.ok(group);
  const sql = group.migrations.join("\n");

  assert.match(sql, /'system_recalculation'/);
  assert.match(sql, /costPerThousandExposure/);
  assert.match(sql, /ROUND\(\(spend_text::numeric \/ exposure_text::numeric\) \* 1000, 4\)/);
  assert.match(sql, /caused_by_metric_version_id/);
  assert.match(sql, /SET current_version_id = inserted\.id/);
  assert.match(sql, /input_version_id,\n        caused_by_metric_version_id/);
});
