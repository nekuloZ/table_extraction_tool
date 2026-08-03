const assert = require("node:assert/strict");
const test = require("node:test");

const {
  isScheduleEntryLocked,
  scheduleEntryStartAt,
} = require("../src/domain/schedule-lock");

test("排班锁定以 Asia/Shanghai 的计划开始时间为边界", () => {
  const entry = {
    scheduleDate: "2026-08-04",
    startMinute: 600,
  };

  assert.equal(
    scheduleEntryStartAt(entry).toISOString(),
    "2026-08-04T02:00:00.000Z"
  );
  assert.equal(
    isScheduleEntryLocked(entry, new Date("2026-08-04T01:59:59.999Z")),
    false
  );
  assert.equal(
    isScheduleEntryLocked(entry, new Date("2026-08-04T02:00:00.000Z")),
    true
  );
});

test("排班锁定规则兼容数据库 snake_case 字段与跨午夜结束场次", () => {
  const entry = {
    schedule_date: "2026-08-04",
    start_minute: 1380,
    end_minute: 1560,
  };

  assert.equal(
    isScheduleEntryLocked(entry, new Date("2026-08-04T14:59:59.999Z")),
    false
  );
  assert.equal(
    isScheduleEntryLocked(entry, new Date("2026-08-04T15:00:00.000Z")),
    true
  );
});
