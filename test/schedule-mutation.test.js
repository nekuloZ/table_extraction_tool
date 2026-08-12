const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildScheduleLockScopes,
  coveredBusinessDates,
  projectionTaskKeys,
} = require("../src/domain/schedule-mutation");

test("排班 mutation 用半开区间计算跨日覆盖的业务日期", () => {
  assert.deepEqual(
    coveredBusinessDates({
      scheduleDate: "2026-08-12",
      startMinute: 1380,
      endMinute: 1560,
    }),
    ["2026-08-12", "2026-08-13"]
  );
  assert.deepEqual(
    coveredBusinessDates({
      scheduleDate: "2026-08-12",
      startMinute: 600,
      endMinute: 1440,
    }),
    ["2026-08-12"]
  );
});

test("排班 mutation 接受 PostgreSQL 返回的 snake_case Date 字段", () => {
  assert.deepEqual(
    coveredBusinessDates({
      schedule_date: new Date("2026-08-12T00:00:00.000Z"),
      start_minute: 1380,
      end_minute: 1560,
    }),
    ["2026-08-12", "2026-08-13"]
  );
});

test("排班 mutation 保留 PostgreSQL DATE 的本地业务日，不误转为前一天", () => {
  assert.deepEqual(
    coveredBusinessDates({
      schedule_date: new Date(2026, 9, 1),
      start_minute: 600,
      end_minute: 720,
    }),
    ["2026-10-01"]
  );
});

test("范围锁按稳定 roomId 与业务日期去重并排序", () => {
  assert.deepEqual(
    buildScheduleLockScopes([
      {
        roomId: 2,
        scheduleDate: "2026-08-12",
        startMinute: 1380,
        endMinute: 1560,
      },
      {
        roomId: 1,
        scheduleDate: "2026-08-12",
        startMinute: 600,
        endMinute: 720,
      },
      {
        roomId: 2,
        scheduleDate: "2026-08-12",
        startMinute: 1200,
        endMinute: 1440,
      },
    ]),
    [
      { roomId: 1, businessDate: "2026-08-12" },
      { roomId: 2, businessDate: "2026-08-12" },
      { roomId: 2, businessDate: "2026-08-13" },
    ]
  );
});

test("投影任务按业务日期和投影类型生成去重键", () => {
  assert.deepEqual(
    projectionTaskKeys([
      {
        roomId: 1,
        scheduleDate: "2026-08-12",
        startMinute: 1380,
        endMinute: 1560,
      },
      {
        roomId: 2,
        scheduleDate: "2026-08-12",
        startMinute: 600,
        endMinute: 720,
      },
    ]),
    [
      { businessDate: "2026-08-12", projectionType: "live" },
      { businessDate: "2026-08-12", projectionType: "qianchuan" },
      { businessDate: "2026-08-13", projectionType: "live" },
      { businessDate: "2026-08-13", projectionType: "qianchuan" },
    ]
  );
});
