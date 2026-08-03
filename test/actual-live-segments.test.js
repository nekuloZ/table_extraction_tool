const assert = require("node:assert/strict");
const test = require("node:test");

const {
  normalizeActualSegmentRange,
} = require("../src/domain/actual-live-segments");

test("实际直播段以原排班日的连续分钟支持跨午夜续播", () => {
  assert.deepEqual(
    normalizeActualSegmentRange({ startMinute: 1500, endMinute: 1590 }),
    { startMinute: 1500, endMinute: 1590 }
  );
});

test("实际直播段不能超过原排班日次日 24:00", () => {
  assert.throws(
    () => normalizeActualSegmentRange({ startMinute: 2880, endMinute: 2885 }),
    /实际直播时段无效/
  );
});
