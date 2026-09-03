const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("普通删除按千川、直播、排班顺序删除无实际输入的数据单", () => {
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
  const qianchuanDelete = source.indexOf("DELETE FROM qianchuan_data_sheets");
  const liveDelete = source.indexOf("DELETE FROM live_data_sheets");
  const scheduleDelete = source.indexOf("DELETE FROM schedule_entries");
  assert.ok(qianchuanDelete >= 0);
  assert.ok(liveDelete >= 0);
  assert.ok(scheduleDelete >= 0);
  assert.match(source, /live_data_sheet_id IN \(\s*SELECT id\s*FROM live_data_sheets/);
  assert.match(source, /WHERE schedule_entry_id = \$1/);
  assert.doesNotMatch(source, /SET status = 'not_started'/);
  assert.ok(qianchuanDelete < liveDelete);
  assert.ok(liveDelete < scheduleDelete);
});
