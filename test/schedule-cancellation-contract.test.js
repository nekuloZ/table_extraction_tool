const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

function source(...parts) {
  return fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");
}

test("请假取消保留排班审计，并将关联数据单改为未开播历史记录", () => {
  const migrations = source("src", "db", "migrations.js");
  const repository = source(
    "src",
    "db",
    "repositories",
    "schedule-mutation-repository.js"
  );
  const projection = source("src", "services", "sheet-day-projection.js");

  assert.match(migrations, /ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ/);
  assert.match(migrations, /ADD COLUMN IF NOT EXISTS cancellation_reason TEXT/);
  assert.match(repository, /async cancelEntry\(id, expectedRevision, cancellationReason\)/);
  assert.match(repository, /schedule_entry_id = NULL[\s\S]*status = 'not_started'/);
  assert.match(repository, /qianchuan_data_sheets[\s\S]*schedule_entry_id = NULL/);
  assert.match(repository, /cancelled_at IS NULL/);
  assert.equal(
    (repository.match(/version\.version_data -> 'baseMetrics'/g) || []).length,
    2,
    "空的 continuation_recompute 版本不能作为实际直播事实"
  );
  assert.match(repository, /COALESCE\(version\.version_data -> 'baseMetrics', '\{\}'::jsonb\) <> '\{\}'::jsonb/);
  assert.match(projection, /schedule_date = \$1::date[\s\S]*cancelled_at IS NULL/);
});

test("锁定排班菜单提供请假取消入口，并明确提示数据单后果", () => {
  const view = source("frontend", "dashboard", "src", "views", "ScheduleView.jsx");
  const actions = source(
    "frontend",
    "dashboard",
    "src",
    "schedule",
    "hooks",
    "useScheduleActions.js"
  );

  assert.match(view, /取消本场（请假）/);
  assert.match(view, /handleContextCancel/);
  assert.match(actions, /api\.post\(`\/api\/schedules\/\$\{entry\.id\}\/cancel`/);
  assert.match(actions, /未开播（请假取消）/);
  assert.match(actions, /已有实际直播数据时无法取消/);
});
