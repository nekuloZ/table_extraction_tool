const assert = require("node:assert/strict");
const test = require("node:test");
const {
  validateCollectionResultSnapshot,
} = require("../src/domain/competitor-collection-result");

function run() {
  return {
    page_route: "buyin",
    target_snapshot: {
      douyinAccountId: "44566369745",
      targetKind: "creator",
    },
  };
}

function recordsSnapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    sourceType: "buyin",
    target: { douyinAccountId: "44566369745", targetKind: "creator" },
    profile: { uid: "buyin-44566369745", name: "水泵店" },
    history: { headers: ["日期"], rows: [{ date: "2026-08-05" }], rowCount: 1, completeness: "complete" },
    recordCount: 1,
    ...overrides,
  };
}

test("结果契约接受与 run 固化身份一致的 records 与 no_data", () => {
  assert.equal(validateCollectionResultSnapshot({ run: run(), resultSnapshot: recordsSnapshot() }).ok, true);
  assert.equal(validateCollectionResultSnapshot({
    run: run(),
    resultSnapshot: recordsSnapshot({
      snapshotState: "no_data",
      profile: {},
      history: { headers: [], rows: [], rowCount: 0, completeness: "complete" },
      recordCount: 0,
    }),
  }).ok, true);
});

test("结果契约拒绝错误来源、目标身份和伪造行数", () => {
  for (const resultSnapshot of [
    recordsSnapshot({ sourceType: "compass" }),
    recordsSnapshot({ target: { douyinAccountId: "44566369746", targetKind: "creator" } }),
    recordsSnapshot({ recordCount: 2 }),
    recordsSnapshot({ schemaVersion: 2 }),
    recordsSnapshot({ history: { headers: ["日期"], rows: [{ date: "2026-08-05" }], rowCount: 1, completeness: "incomplete" } }),
  ]) {
    const result = validateCollectionResultSnapshot({ run: run(), resultSnapshot });
    assert.equal(result.ok, false);
    assert.equal(result.code, "PARSE_CONTRACT_VIOLATION");
  }
});
