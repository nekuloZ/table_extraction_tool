const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveActualSegmentRepository,
} = require("../src/db/repositories/live-actual-segment-repository");

test("修改实际时间由调用方事务传入 client 后排除自身检查重叠，且不自动关联千川", async () => {
  const calls = [];
  const sheet = {
    id: 8,
    schedule_entry_id: 1,
    revision: 3,
    business_date: "2026-06-22",
    room_id: 1,
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    operator_name: "陈豪",
    start_minute: 1500,
    end_minute: 1560,
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) {
        return { rows: [sheet] };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) {
        return { rows: [] };
      }
      if (text.includes("UPDATE live_data_sheets")) {
        return { rows: [{ ...sheet, start_minute: 1500, end_minute: 1590 }] };
      }
      return { rows: [] };
    },
    release() {
      calls.push({ text: "RELEASE" });
    },
  };
  const repository = createLiveActualSegmentRepository();

  const result = await repository.updateLiveContext({
    client,
    liveDataSheetId: 8,
    context: {
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      operator_name: "陈豪",
      product_name: "水泵",
      start_minute: 1500,
      end_minute: 1590,
      expected_revision: 3,
    },
  });

  assert.equal(result.liveSheet.end_minute, 1590);
  assert.equal(Object.hasOwn(result, "qianchuanSheet"), false);
  const overlap = calls.find((call) => call.text.includes("AND ($6::bigint IS NULL OR id <> $6)"));
  assert.deepEqual(overlap.params, [1, "大号", "2026-06-22", 1500, 1590, 8]);
  assert.match(overlap.text, /occurrence_state <> 'not_started'/);
  assert.equal(calls.some((call) => call.text.includes("qianchuan_data_sheets")), false);
});

test("实际时间重叠校验会把 PostgreSQL Date 业务日期规范化为 ISO 日期", async () => {
  const calls = [];
  const sheet = {
    id: 8,
    revision: 3,
    business_date: new Date("2026-08-21T00:00:00.000Z"),
    room_id: 1,
    account_name: "大号",
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) return { rows: [sheet] };
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("UPDATE live_data_sheets")) return { rows: [sheet] };
      return { rows: [] };
    },
  };
  const repository = createLiveActualSegmentRepository();

  await repository.updateLiveContext({
    client,
    liveDataSheetId: 8,
    context: {
      account_name: "大号",
      start_minute: 960,
      end_minute: 1200,
      expected_revision: 3,
    },
  });

  const overlap = calls.find((call) => call.text.includes("AND ($6::bigint IS NULL OR id <> $6)"));
  assert.equal(overlap.params[2], "2026-08-21");
});

test("实际信息修改会追加不可变的上下文审计版本", async () => {
  const calls = [];
  const current = {
    id: 8,
    schedule_entry_id: 1,
    revision: 3,
    business_date: "2026-06-22",
    room_id: 1,
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    start_minute: 600,
    end_minute: 660,
    actual_context: {},
  };
  const next = {
    ...current,
    revision: 4,
    host_name: "邓旋颖",
    start_minute: 620,
    end_minute: 700,
    actual_streamer_id: 12,
    actual_streamer_name_snapshot: "邓旋颖",
    has_actual_input: true,
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) return { rows: [current] };
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("UPDATE live_data_sheets")) return { rows: [next] };
      if (text.includes("INSERT INTO live_data_sheet_context_versions")) {
        return { rows: [{ id: 30, version_no: 2 }] };
      }
      return { rows: [] };
    },
  };
  const repository = createLiveActualSegmentRepository();

  await repository.updateLiveContext({
    client,
    liveDataSheetId: 8,
    context: {
      room_name: "直播间 1",
      host_name: "邓旋颖",
      account_name: "大号",
      start_minute: 620,
      end_minute: 700,
      actual_streamer_id: 12,
      actual_streamer_name_snapshot: "邓旋颖",
      audit_reason: "临时换主播",
      actor_id: "operator-1",
      actor_name: "运营",
    },
  });

  const audit = calls.find((call) =>
    call.text.includes("INSERT INTO live_data_sheet_context_versions")
  );
  assert.ok(audit);
  assert.deepEqual(audit.params.slice(0, 5), [
    8,
    "actual_info_update",
    "临时换主播",
    "operator-1",
    "运营",
  ]);
  assert.equal(JSON.parse(audit.params[5]).host_name, "曾广钰");
  assert.equal(JSON.parse(audit.params[6]).host_name, "邓旋颖");
  assert.equal(JSON.parse(audit.params[6]).actual_streamer_id, 12);
});

test("修改实际时间与其他续播段重叠时不写入", async () => {
  const calls = [];
  const client = {
    async query(text) {
      calls.push(text);
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: 8,
            schedule_entry_id: 1,
            revision: 3,
            room_id: 1,
            account_name: "大号",
            business_date: "2026-06-22",
          }],
        };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) {
        return { rows: [{ id: 9 }] };
      }
      return { rows: [] };
    },
    release() {
      calls.push("RELEASE");
    },
  };
  const repository = createLiveActualSegmentRepository();

  await assert.rejects(
    () => repository.updateLiveContext({
      client,
      liveDataSheetId: 8,
      context: { start_minute: 1500, end_minute: 1590, expected_revision: 3 },
    }),
    /不能与同账号、同直播间的已有数据单重叠/
  );
  assert.equal(calls.some((text) => String(text).includes("UPDATE live_data_sheets")), false);
});

test("新建实际续播段使用调用方事务生成下一段次，且不自动创建千川数据单", async () => {
  const calls = [];
  const sourceSheet = {
    id: 8,
    schedule_entry_id: 1,
    revision: 3,
    business_date: "2026-06-22",
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    operator_name: "陈豪",
    product_name: "水泵",
    schedule_notes: "原计划",
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT\n              sheet.*") && text.includes("FOR UPDATE OF sheet")) {
        return { rows: [sourceSheet] };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("MAX(segment_no)")) return { rows: [{ next_segment_no: 2 }] };
      if (text.includes("INSERT INTO live_data_sheets")) {
        return { rows: [{ ...sourceSheet, id: 9, segment_no: 2, start_minute: 1500, end_minute: 1590 }] };
      }
      return { rows: [] };
    },
    release() {
      calls.push({ text: "RELEASE" });
    },
  };
  const repository = createLiveActualSegmentRepository();

  const result = await repository.createActualSegment({
    client,
    sourceSheetId: 8,
    range: { start_minute: 1500, end_minute: 1590 },
  });

  assert.equal(result.liveSheet.segment_no, 2);
  assert.equal(Object.hasOwn(result, "qianchuanSheet"), false);
  assert.equal(calls.some((call) => call.text.includes("qianchuan_data_sheets")), false);
  const sourceLock = calls.find(
    (call) =>
      call.text.includes("SELECT\n              sheet.*") &&
      call.text.includes("FOR UPDATE OF sheet")
  );
  assert.deepEqual(sourceLock.params, [8]);
});

test("新增续播在实际主播尚未写入时，仅继承无覆盖排班的稳定身份", async () => {
  const calls = [];
  const sourceSheet = {
    id: 8,
    schedule_entry_id: 1,
    segment_no: 1,
    business_date: "2026-06-22",
    room_id: 1,
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    start_minute: 600,
    end_minute: 720,
    actual_streamer_id: null,
    actual_streamer_name_snapshot: null,
    actual_context: { host_name: "曾广钰" },
    scheduled_streamer_id: 42,
    scheduled_streamer_name: "曾广钰",
    scheduled_host_name_snapshot: "曾广钰",
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT\n              sheet.*") && text.includes("FOR UPDATE OF sheet")) {
        return { rows: [sourceSheet] };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("MAX(segment_no)")) return { rows: [{ next_segment_no: 2 }] };
      if (text.includes("INSERT INTO live_data_sheets")) {
        return { rows: [{ ...sourceSheet, id: 9, segment_no: 2, actual_streamer_id: 42 }] };
      }
      if (text.includes("INSERT INTO live_data_sheet_context_versions")) return { rows: [] };
      return { rows: [] };
    },
  };

  const repository = createLiveActualSegmentRepository();
  await repository.createActualSegment({
    client,
    sourceSheetId: 8,
    range: { start_minute: 760, end_minute: 900 },
  });

  const insert = calls.find((call) => call.text.includes("INSERT INTO live_data_sheets"));
  assert.equal(insert.params[17], 42);
  assert.equal(insert.params[18], "曾广钰");
});

test("主场后补实际主播时，只同步未出现人工身份的续播并追加审计", async () => {
  const calls = [];
  const current = {
    id: 8,
    revision: 3,
    schedule_entry_id: 1,
    segment_no: 1,
    room_id: 1,
    room_name: "直播间 1",
    host_name: "曾广钰",
    account_name: "大号",
    business_date: "2026-06-22",
    start_minute: 600,
    end_minute: 720,
    actual_streamer_id: null,
    actual_streamer_name_snapshot: null,
    actual_context: {},
  };
  const updated = {
    ...current,
    revision: 4,
    actual_streamer_id: 42,
    actual_streamer_name_snapshot: "曾广钰",
  };
  const childPrevious = {
    ...current,
    id: 9,
    revision: 1,
    segment_no: 2,
    start_minute: 760,
    end_minute: 900,
    actual_context: { host_name: "曾广钰" },
  };
  const childUpdated = {
    ...childPrevious,
    revision: 2,
    actual_streamer_id: 42,
    actual_streamer_name_snapshot: "曾广钰",
    previous_sheet: childPrevious,
  };
  const client = {
    async query(text, params) {
      calls.push({ text, params });
      if (text.includes("SELECT *") && text.includes("WHERE id = $1")) {
        return { rows: [current] };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("WITH candidates AS")) return { rows: [childUpdated] };
      if (text.includes("UPDATE live_data_sheets") && text.includes("actual_context")) {
        return { rows: [updated] };
      }
      if (text.includes("INSERT INTO live_data_sheet_context_versions")) return { rows: [{ id: 30 }] };
      return { rows: [] };
    },
  };

  const repository = createLiveActualSegmentRepository();
  const result = await repository.updateLiveContext({
    client,
    liveDataSheetId: 8,
    context: {
      room_name: "直播间 1",
      host_name: "曾广钰",
      account_name: "大号",
      start_minute: 600,
      end_minute: 720,
      actual_streamer_id: 42,
      actual_streamer_name_snapshot: "曾广钰",
    },
  });

  assert.equal(result.liveSheet.actual_streamer_id, 42);
  assert.equal(result.inheritedContinuations.length, 1);
  const propagation = calls.find((call) => call.text.includes("WITH candidates AS"));
  assert.deepEqual(propagation.params, [1, 1, 42, "曾广钰", "曾广钰"]);
  const audits = calls.filter((call) =>
    call.text.includes("INSERT INTO live_data_sheet_context_versions")
  );
  assert.equal(audits.at(-1).params[2], "由前序实际主播身份同步");
});
