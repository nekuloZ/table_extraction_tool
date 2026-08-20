const assert = require("node:assert/strict");
const test = require("node:test");

const {
  projectionBaselineByScheduleId,
} = require("../src/services/sheet-day-projection");

test("排班投影只以第 1 段数据单作为计划基线，不覆盖实际续播段", () => {
  const firstSegment = {
    id: 11,
    schedule_entry_id: 101,
    segment_no: 1,
    start_minute: 600,
    end_minute: 720,
  };
  const continuation = {
    id: 12,
    schedule_entry_id: 101,
    segment_no: 2,
    start_minute: 780,
    end_minute: 840,
    actual_context: { start_minute: 780, end_minute: 840 },
  };

  const baselines = projectionBaselineByScheduleId([firstSegment, continuation]);

  assert.equal(baselines.size, 1);
  assert.equal(baselines.get(101), firstSegment);
});
