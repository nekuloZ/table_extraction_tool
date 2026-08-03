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
