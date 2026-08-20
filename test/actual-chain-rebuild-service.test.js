const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");

function recordedSheet(overrides = {}) {
  return {
    id: 701,
    business_date: "2026-08-17",
    room_id: 1,
    room_name: "水泵直播间",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    occurrence_state: "recorded",
    status: "completed",
    normalized_metrics: { liveRevenue: { value: 1000 } },
    ...overrides,
  };
}

test("实际链重算干跑把当前指标版本缺失作为 release gate，不进入 apply", async () => {
  const service = createLiveDataSheetService({
    repository: {
      async listByDateRange() {
        return [recordedSheet()];
      },
    },
    scheduleRepository: {},
    versionRepository: {
      async findCurrentVersion() {
        return null;
      },
    },
  });

  const plan = await service.inspectActualChainMetricRebuild({
    startDate: "2026-08-17",
    endDate: "2026-08-17",
  });

  assert.equal(plan.readyChainCount, 0);
  assert.equal(plan.skippedChainCount, 1);
  assert.deepEqual(plan.skipped[0].reasons, ["current_version_missing"]);
  assert.deepEqual(plan.skipped[0].missingCurrentVersionSheetIds, [701]);
});
