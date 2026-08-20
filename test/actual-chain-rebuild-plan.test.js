const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildActualChainRebuildPlan,
} = require("../src/services/actual-chain-rebuild-plan");

function sheet(overrides = {}) {
  return {
    id: 1,
    business_date: "2026-08-17",
    room_id: 1,
    room_name: "水泵直播间",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    occurrence_state: "recorded",
    status: "completed",
    normalized_metrics: {
      liveRevenue: { value: 1000, kind: "currency" },
    },
    ...overrides,
  };
}

test("实际链重算干跑按实际时间把主播交接合并为一条可重算链", () => {
  const plan = buildActualChainRebuildPlan({
    startDate: "2026-08-17",
    endDate: "2026-08-17",
    rows: [
      sheet({ id: 1, host_name: "主播 A", start_minute: 600, end_minute: 720 }),
      sheet({ id: 2, host_name: "主播 B", start_minute: 720, end_minute: 840 }),
    ],
  });

  assert.equal(plan.readyChainCount, 1);
  assert.equal(plan.skippedChainCount, 0);
  assert.deepEqual(plan.ready[0].sheetIds, [1, 2]);
  assert.deepEqual(plan.topologyRange, {
    startDate: "2026-08-16",
    endDate: "2026-08-18",
  });
});

test("实际链重算遇到端点分叉只报告 topology_unconfirmed，不会挑一条重算", () => {
  const plan = buildActualChainRebuildPlan({
    startDate: "2026-08-17",
    endDate: "2026-08-17",
    rows: [
      sheet({ id: 1, start_minute: 600, end_minute: 720 }),
      sheet({ id: 2, start_minute: 720, end_minute: 840 }),
      sheet({ id: 3, start_minute: 720, end_minute: 900 }),
    ],
  });

  assert.equal(plan.readyChainCount, 0);
  assert.equal(plan.skippedChainCount, 1);
  assert.equal(plan.skipped[0].reason, "topology_unconfirmed");
  assert.deepEqual(plan.skipped[0].sheetIds, [1, 2, 3]);
});

test("实际链重算排除 waiting 数据单，避免它阻塞已录入实际链", () => {
  const plan = buildActualChainRebuildPlan({
    startDate: "2026-08-17",
    endDate: "2026-08-17",
    rows: [
      sheet({ id: 1, start_minute: 600, end_minute: 720 }),
      sheet({
        id: 2,
        start_minute: 720,
        end_minute: 840,
        occurrence_state: "waiting",
        has_actual_input: true,
      }),
    ],
  });

  assert.equal(plan.recordedSheetCount, 1);
  assert.equal(plan.excludedNonRecordedSheetCount, 1);
  assert.equal(plan.readyChainCount, 1);
  assert.equal(plan.skippedChainCount, 0);
  assert.deepEqual(plan.ready[0].sheetIds, [1]);
});
