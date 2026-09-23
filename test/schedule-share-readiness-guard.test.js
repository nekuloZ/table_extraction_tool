const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleShareRepository,
} = require("../src/db/repositories/schedule-share-repository");

function createPool(queryHandler) {
  const client = {
    async query(sql, params = []) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [] };
      return queryHandler(sql, params);
    },
    release() {},
  };
  return { async connect() { return client; } };
}

test("share create 在同一事务重算 readiness，阻断时不写 record", async () => {
  const statements = [];
  const repository = createScheduleShareRepository(
    createPool(async (sql, params) => {
      statements.push(sql);
      if (sql.includes("FROM schedule_share_records WHERE request_id")) return { rows: [] };
      if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
      if (sql.includes("INSERT INTO schedule_scope_revisions")) return { rows: [] };
      if (sql.includes("FROM schedule_rooms")) {
        return {
          rows: [{ slot_index: 1, name: "直播间 1", lark_chat_id: "oc_room", revision: 3, product_id: 2 }],
        };
      }
      if (sql.includes("FROM schedule_entries")) {
        return {
          rows: [{
            id: 18,
            // 就绪度只会阻断尚未开始的场次；使用固定未来日期，避免测试
            // 随真实日期推进而从 ACCOUNT_MISSING 偏离到后续 SQL 分支。
            schedule_date: "2099-08-20",
            start_minute: 600,
            room_id: 1,
            account_name: null,
            streamer_id: 5,
            streamer_id_resolved: 5,
            streamer_is_active: true,
            streamer_product_ids: [2],
            streamer_room_ids: [1],
          }],
        };
      }
      if (sql.includes("FROM schedule_scope_revisions")) {
        return { rows: [{ schedule_date: "2099-08-20", generation: 2 }] };
      }
      if (sql.includes("FROM schedule_share_records")) return { rows: [] };
      throw new Error(`unexpected SQL: ${sql}`);
    })
  );

  await assert.rejects(
    repository.createShareRecord({
      requestId: "share-readiness-guard",
      roomId: 1,
      scheduleDate: "2099-08-20",
      expectedGeneration: 2,
      expectedRoomRevision: 3,
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
      dispatchDeadlineAt: new Date("2099-08-20T01:00:00.000Z"),
      async buildSnapshot() {
        throw new Error("readiness 未通过时不应构建外发快照");
      },
    }),
    (error) => {
      assert.equal(error.code, "SCHEDULE_NOT_READY");
      assert.deepEqual(error.details.issues.map((issue) => issue.issueKey), [
        "ACCOUNT_MISSING:18",
      ]);
      return true;
    }
  );
  assert.equal(
    statements.some((sql) => sql.includes("INSERT INTO schedule_share_records")),
    false
  );
});
