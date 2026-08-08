const assert = require("node:assert/strict");
const test = require("node:test");

const { createCompetitorRepository } = require("../src/db/repositories/competitor-repository");

test("删除达人只按稳定抖音号同步软删除对应同行目标，并取消未执行任务", async () => {
  const queries = [];
  const client = {
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (/SELECT uid, douyin_account_id/.test(sql)) {
        return { rows: [{ uid: "profile-1", douyin_account_id: "douyin-1" }], rowCount: 1 };
      }
      if (/UPDATE competitor_watch_targets/.test(sql)) {
        return { rows: [{ id: 71 }], rowCount: 1 };
      }
      if (/DELETE FROM competitor_profiles/.test(sql)) {
        return { rows: [{ uid: "profile-1" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  const repository = createCompetitorRepository({
    async connect() { return client; },
  });

  assert.equal(await repository.deleteProfile("profile-1"), true);
  const targetDelete = queries.find(({ sql }) => /UPDATE competitor_watch_targets/.test(sql));
  const runCancel = queries.find(({ sql }) => /UPDATE competitor_collection_runs/.test(sql));

  assert.deepEqual(targetDelete.values, ["douyin-1"]);
  assert.match(targetDelete.sql, /canonical_platform_uid = \$1 OR douyin_account_id = \$1/);
  assert.deepEqual(runCancel.values, [[71]]);
  assert.match(runCancel.sql, /status = 'cancelled'/);
});
