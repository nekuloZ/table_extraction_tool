const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveActualSegmentRepository,
} = require("../src/db/repositories/live-actual-segment-repository");

test("千川同步失败时回滚直播数据单实际时间修改", async () => {
  const calls = [];
  const client = {
    async query(text) {
      calls.push(text);
      if (text === "BEGIN" || text === "ROLLBACK") return { rows: [] };
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) {
        return {
          rows: [
            {
              id: 8,
              schedule_entry_id: 1,
              revision: 1,
              business_date: "2026-06-22",
              room_name: "直播间 1",
              host_name: "曾广钰",
              account_name: "大号",
              operator_name: "陈豪",
              start_minute: 620,
              end_minute: 700,
            },
          ],
        };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) {
        return { rows: [] };
      }
      if (text.includes("UPDATE live_data_sheets")) {
        return {
          rows: [
            {
              id: 8,
              schedule_entry_id: 1,
              business_date: "2026-06-22",
              room_name: "直播间 1",
              host_name: "曾广钰",
              account_name: "大号",
              operator_name: "陈豪",
              start_minute: 620,
              end_minute: 700,
            },
          ],
        };
      }
      if (text.includes("INSERT INTO qianchuan_data_sheets")) {
        throw new Error("千川数据单写入失败");
      }
      return { rows: [] };
    },
    release() {
      calls.push("RELEASE");
    },
  };
  const repository = createLiveActualSegmentRepository({
    async connect() {
      return client;
    },
  });

  await assert.rejects(
    () =>
      repository.updateLiveContextAndSyncQianchuan({
        liveDataSheetId: 8,
        context: {
          room_name: "直播间 1",
          host_name: "曾广钰",
          account_name: "大号",
          operator_name: "陈豪",
          product_name: "水泵",
          start_minute: 620,
          end_minute: 700,
          notes: "",
        },
      }),
    /千川数据单写入失败/
  );

  assert.equal(calls[0], "BEGIN");
  assert.ok(calls.some((text) => String(text).includes("UPDATE live_data_sheets")));
  assert.ok(calls.some((text) => String(text).includes("INSERT INTO qianchuan_data_sheets")));
  assert.ok(calls.includes("ROLLBACK"));
  assert.equal(calls.includes("COMMIT"), false);
  assert.equal(calls.at(-1), "RELEASE");
});

test("修改实际时间在同一事务中排除自身后检查重叠并同步千川", async () => {
  const calls = [];
  const sheet = {
    id: 8,
    schedule_entry_id: 1,
    revision: 3,
    business_date: "2026-06-22",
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
      if (["BEGIN", "COMMIT"].includes(text)) return { rows: [] };
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) {
        return { rows: [sheet] };
      }
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) {
        return { rows: [] };
      }
      if (text.includes("UPDATE live_data_sheets")) {
        return { rows: [{ ...sheet, start_minute: 1500, end_minute: 1590 }] };
      }
      if (text.includes("INSERT INTO qianchuan_data_sheets")) {
        return { rows: [{ id: 18, live_data_sheet_id: 8 }] };
      }
      return { rows: [] };
    },
    release() {
      calls.push({ text: "RELEASE" });
    },
  };
  const repository = createLiveActualSegmentRepository({
    async connect() {
      return client;
    },
  });

  const result = await repository.updateLiveContextAndSyncQianchuan({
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
  assert.equal(result.qianchuanSheet.id, 18);
  assert.ok(calls.some((call) => call.text === "SELECT pg_advisory_xact_lock($1)"));
  const overlap = calls.find((call) => call.text.includes("AND ($4::bigint IS NULL OR id <> $4)"));
  assert.deepEqual(overlap.params, [1, 1500, 1590, 8]);
  assert.ok(calls.some((call) => call.text.includes("INSERT INTO qianchuan_data_sheets")));
  assert.ok(calls.some((call) => call.text === "COMMIT"));
});

test("修改实际时间与其他续播段重叠时回滚而不写入", async () => {
  const calls = [];
  const client = {
    async query(text) {
      calls.push(text);
      if (text === "BEGIN" || text === "ROLLBACK") return { rows: [] };
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) {
        return { rows: [{ id: 8, schedule_entry_id: 1, revision: 3 }] };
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
  const repository = createLiveActualSegmentRepository({
    async connect() {
      return client;
    },
  });

  await assert.rejects(
    () => repository.updateLiveContextAndSyncQianchuan({
      liveDataSheetId: 8,
      context: { start_minute: 1500, end_minute: 1590, expected_revision: 3 },
    }),
    /不能与同一排班的已有数据单重叠/
  );
  assert.equal(calls.some((text) => String(text).includes("UPDATE live_data_sheets")), false);
  assert.ok(calls.includes("ROLLBACK"));
});

test("新建实际续播段在事务内生成下一段次并创建千川数据单", async () => {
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
      if (["BEGIN", "COMMIT"].includes(text)) return { rows: [] };
      if (text.includes("SELECT *") && text.includes("FOR UPDATE")) return { rows: [sourceSheet] };
      if (text.includes("SELECT id") && text.includes("live_data_sheets")) return { rows: [] };
      if (text.includes("MAX(segment_no)")) return { rows: [{ next_segment_no: 2 }] };
      if (text.includes("INSERT INTO live_data_sheets")) {
        return { rows: [{ ...sourceSheet, id: 9, segment_no: 2, start_minute: 1500, end_minute: 1590 }] };
      }
      if (text.includes("INSERT INTO qianchuan_data_sheets")) return { rows: [{ id: 18 }] };
      return { rows: [] };
    },
    release() {
      calls.push({ text: "RELEASE" });
    },
  };
  const repository = createLiveActualSegmentRepository({ async connect() { return client; } });

  const result = await repository.createActualSegment({
    sourceSheetId: 8,
    range: { start_minute: 1500, end_minute: 1590 },
  });

  assert.equal(result.liveSheet.segment_no, 2);
  assert.equal(result.qianchuanSheet.id, 18);
  const sourceLock = calls.find(
    (call) => call.text.includes("SELECT *") && call.text.includes("FOR UPDATE")
  );
  assert.deepEqual(sourceLock.params, [8]);
  assert.ok(calls.some((call) => call.text === "SELECT pg_advisory_xact_lock($1)"));
  assert.ok(calls.some((call) => call.text === "COMMIT"));
});
