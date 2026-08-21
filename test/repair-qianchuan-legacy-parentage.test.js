const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildLegacyMigrationPlan,
  buildMissingChildPlan,
} = require("../scripts/repair-qianchuan-legacy-parentage");

const activeLive = {
  id: 101,
  schedule_entry_id: 55,
  status: "pending",
  occurrence_state: "waiting",
};

const activeLegacyQianchuan = {
  id: 201,
  schedule_entry_id: 55,
  live_data_sheet_id: null,
  status: "completed",
};

test("历史千川只在唯一活跃直播父单存在时迁移为子单", () => {
  assert.deepEqual(
    buildLegacyMigrationPlan({
      qianchuanSheet: activeLegacyQianchuan,
      candidateLiveSheets: [activeLive],
      existingChild: null,
    }),
    {
      qianchuanDataSheetId: 201,
      legacyScheduleEntryId: 55,
      candidateLiveDataSheetIds: [101],
      action: "migrate_legacy_child",
      canApply: true,
      reasons: [],
    }
  );
});

test("历史千川对应多个活跃直播段时保留人工确认，不自动重绑", () => {
  const plan = buildLegacyMigrationPlan({
    qianchuanSheet: activeLegacyQianchuan,
    candidateLiveSheets: [activeLive, { ...activeLive, id: 102 }],
    existingChild: null,
  });
  assert.equal(plan.action, "manual_parent_choice_required");
  assert.equal(plan.canApply, false);
  assert.deepEqual(plan.reasons, ["multiple_active_live_parents"]);
});

test("缺少旧千川候选的活跃直播单可以新建空白子单", () => {
  assert.deepEqual(
    buildMissingChildPlan({
      liveSheet: activeLive,
      existingChild: null,
      legacyQianchuanSheets: [],
    }),
    {
      liveDataSheetId: 101,
      action: "create_missing_child",
      canApply: true,
      reasons: [],
    }
  );
});

test("存在旧千川候选时不新建空白子单覆盖待人工确认的事实", () => {
  const plan = buildMissingChildPlan({
    liveSheet: activeLive,
    existingChild: null,
    legacyQianchuanSheets: [activeLegacyQianchuan],
  });
  assert.equal(plan.action, "skip_create");
  assert.equal(plan.canApply, false);
  assert.deepEqual(plan.reasons, ["legacy_qianchuan_candidate_exists"]);
});

test("处理中直播或千川单不进入历史迁移批次", () => {
  const qianchuanPlan = buildLegacyMigrationPlan({
    qianchuanSheet: { ...activeLegacyQianchuan, status: "processing" },
    candidateLiveSheets: [activeLive],
    existingChild: null,
  });
  assert.equal(qianchuanPlan.canApply, false);
  assert.deepEqual(qianchuanPlan.reasons, ["qianchuan_sheet_not_active"]);

  const livePlan = buildMissingChildPlan({
    liveSheet: { ...activeLive, status: "processing" },
    existingChild: null,
    legacyQianchuanSheets: [],
  });
  assert.equal(livePlan.canApply, false);
  assert.deepEqual(livePlan.reasons, ["live_sheet_not_active"]);
});
