const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createCompetitorCollectionScheduler,
} = require("../src/services/competitor-collection-scheduler");

test("同行排程只在上海时间 07:00 分钟派发，重启重复派发由数据库幂等处理", async () => {
  const calls = [];
  const scheduler = createCompetitorCollectionScheduler({
    service: {
      async dispatchScheduledRuns(input) {
        calls.push(input);
        return [];
      },
    },
    now: () => new Date("2026-07-19T07:00:30+08:00"),
  });

  await scheduler.tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].scheduledFor.toISOString(), "2026-07-18T23:00:00.000Z");
});

test("同行排程不会在 07:00 之后启动时补跑当天任务", async () => {
  let called = false;
  const scheduler = createCompetitorCollectionScheduler({
    service: {
      async dispatchScheduledRuns() {
        called = true;
      },
    },
    now: () => new Date("2026-07-19T07:01:00+08:00"),
  });

  await scheduler.tick();
  assert.equal(called, false);
});
