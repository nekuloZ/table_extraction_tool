const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("普通删除在外键解除前冻结直播与千川父子数据单", () => {
  const repository = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "src",
      "db",
      "repositories",
      "schedule-mutation-repository.js"
    ),
    "utf8"
  );
  const start = repository.indexOf("async deleteEntry(id, expectedRevision)");
  const end = repository.indexOf("async cancelEntry", start);
  const source = repository.slice(start, end);

  assert.ok(start >= 0);
  assert.match(source, /status = 'not_started',[\s\S]*occurrence_state = 'not_started'/);
  assert.match(source, /WHERE schedule_entry_id = \$1/);
  assert.match(source, /WHERE live_data_sheet_id = ANY\(\$1::bigint\[\]\)/);
  assert.ok(source.indexOf("UPDATE live_data_sheets") < source.indexOf("DELETE FROM schedule_entries"));
});
