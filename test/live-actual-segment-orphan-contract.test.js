const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("实际时段重叠检查忽略无实际输入的待归档孤儿", () => {
  const source = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "src",
      "db",
      "repositories",
      "live-actual-segment-repository.js"
    ),
    "utf8"
  );

  assert.match(source, /occurrence_state <> 'not_started'/);
  assert.match(
    source,
    /schedule_entry_id IS NULL[\s\S]*occurrence_state = 'waiting'[\s\S]*has_actual_input = FALSE/
  );
});
