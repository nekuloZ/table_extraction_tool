const assert = require("node:assert/strict");
const test = require("node:test");

const {
  projectionBaselineByScheduleId,
  qianchuanSnapshotFromSchedule,
  resolveScheduleProjectionChange,
} = require("../src/services/sheet-day-projection");

function snapshot({ endMinute = 720, scheduleRevision = 1, streamerId = null } = {}) {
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
    streamer_id: streamerId,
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

test("主播档案变更只安全预填无实际输入的等待中主数据单", () => {
  const pending = resolveScheduleProjectionChange({
    snapshot: snapshot({ streamerId: 42 }),
    existing: liveSheet({ actual_streamer_id: 12 }),
    qianchuan: qianchuanSheet(),
  });
  assert.equal(pending.operation, "update");

  const recorded = resolveScheduleProjectionChange({
    snapshot: snapshot({ streamerId: 42 }),
    existing: liveSheet({
      actual_streamer_id: 12,
      occurrence_state: "recorded",
      has_actual_input: true,
    }),
    qianchuan: qianchuanSheet(),
  });
  assert.equal(recorded.operation, "none");
});

test("新建千川预填单只保存显式实际数据单关联，不复制实际上下文", () => {
  const qianchuan = qianchuanSnapshotFromSchedule(snapshot({ streamerId: 42 }), {
    liveDataSheetId: 11,
  });

  assert.equal(qianchuan.live_data_sheet_id, 11);
  assert.deepEqual(qianchuan.actual_context, {});
  assert.equal(Object.hasOwn(qianchuan, "actual_streamer_id"), false);
  assert.equal(Object.hasOwn(qianchuan, "actual_streamer_name_snapshot"), false);
});
