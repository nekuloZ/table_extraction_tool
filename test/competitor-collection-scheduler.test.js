const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionScheduler } = require("../src/services/competitor-collection-scheduler");

test("同行排程启动和每分钟均对数据库进行 12:00 对账", async () => {
  const calls = [];
  let timer;
  const scheduler = createCompetitorCollectionScheduler({
    service: { async reconcileScheduledRuns(input) { calls.push(input); return { created: 1 }; } },
    now: () => new Date("2026-07-19T12:05:00+08:00"),
    setIntervalFn(callback, interval) { timer = { callback, interval, unref() {} }; return timer; },
    clearIntervalFn() {},
  });
  await scheduler.tick();
  scheduler.start();
  await Promise.resolve();
  assert.equal(calls.length, 2);
  assert.equal(timer.interval, 60_000);
  await timer.callback();
  assert.equal(calls.length, 3);
});
