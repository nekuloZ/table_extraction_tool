const assert = require("node:assert/strict");
const test = require("node:test");

const {
  projectionBaselineByScheduleId,
  resolveScheduleProjectionChange,
} = require("../src/services/sheet-day-projection");

function snapshot({ endMinute = 720, scheduleRevision = 1 } = {}) {
  return {
    schedule_entry_id: 101,
    room_id: 1,
    business_date: "2026-08-20",
    room_name: "吹风机直播间",
    host_name: "主播甲",
    account_name: "小小号",
    start_minute: 600,
    end_minute: endMinute,
    schedule_revision: scheduleRevision,
    schedule_notes: "",
  };
}

function liveSheet(overrides = {}) {
  return {
    id: 11,
    schedule_entry_id: 101,
    room_id: 1,
    business_date: "2026-08-20",
    room_name: "吹风机直播间",
    host_name: "主播甲",
    account_name: "小小号",
    start_minute: 600,
    end_minute: 720,
    source_schedule_revision: 1,
    source_schedule_fingerprint: "",
    schedule_notes: "",
    schedule_context: {
      room_id: 1,
      room_name: "吹风机直播间",
      host_name: "主播甲",
      account_name: "小小号",
      operator_name: "",
      start_minute: 600,
      end_minute: 720,
    },
    ...overrides,
  };
}

function qianchuanSheet(overrides = {}) {
  return {
    id: 21,
    live_data_sheet_id: 11,
    schedule_entry_id: 101,
    room_id: 1,
    business_date: "2026-08-20",
    room_name: "吹风机直播间",
    host_name: "主播甲",
    account_name: "小小号",
    start_minute: 600,
    end_minute: 720,
    source_schedule_revision: 1,
    source_schedule_fingerprint: "",
    schedule_context: {
      room_id: 1,
      room_name: "吹风机直播间",
      host_name: "主播甲",
      account_name: "小小号",
      operator_name: "",
      start_minute: 600,
      end_minute: 720,
    },
    ...overrides,
  };
}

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

test("排班投影按条目决定创建、更新、跳过或保留事实", () => {
  assert.equal(
    resolveScheduleProjectionChange({ snapshot: snapshot(), existing: null }).operation,
    "create"
  );
  assert.equal(
    resolveScheduleProjectionChange({
      snapshot: snapshot({ endMinute: 780, scheduleRevision: 2 }),
      existing: liveSheet(),
    }).operation,
    "update"
  );
  assert.equal(
    resolveScheduleProjectionChange({
      snapshot: snapshot(),
      existing: liveSheet(),
      qianchuan: qianchuanSheet(),
    }).operation,
    "none"
  );
});

test("千川或直播已有实际事实时，只保留本条排班的数据单对", () => {
  const qianchuanFact = resolveScheduleProjectionChange({
    snapshot: snapshot({ endMinute: 780, scheduleRevision: 2 }),
    existing: liveSheet(),
    qianchuan: qianchuanSheet({ raw_metrics: { gmv: 100 } }),
  });
  assert.equal(qianchuanFact.operation, "preserve");
  assert.deepEqual(qianchuanFact.preserved.facts, [{
    domain: "qianchuan",
    sheetId: 21,
    scheduleEntryId: 101,
    signals: ["raw_metrics"],
  }]);

  const liveFact = resolveScheduleProjectionChange({
    snapshot: snapshot({ endMinute: 780, scheduleRevision: 2 }),
    existing: liveSheet({ actual_context: { end_minute: 710 } }),
  });
  assert.equal(liveFact.operation, "preserve");
  assert.equal(liveFact.preserved.facts[0].domain, "live");
  assert.deepEqual(liveFact.preserved.facts[0].signals, ["actual_context"]);
});
