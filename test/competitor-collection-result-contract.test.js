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

const directProfile = { profileUrl: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=opaque-buyin-id' };

for (const shape of ['camel', 'snake']) {
  for (const targetKind of ['enterprise', 'creator']) {
    test(`${shape} ${targetKind}: frozen Buyin profile determines result route, not legacy account route`, () => {
      const target = { douyinAccountId: '44566369745', targetKind, confirmedProfile: directProfile };
      const frozenRun = shape === 'camel'
        ? { pageRoute: targetKind === 'enterprise' ? 'compass' : 'buyin', targetSnapshot: target }
        : { page_route: targetKind === 'enterprise' ? 'compass' : 'buyin', target_snapshot: target };
      const original = JSON.stringify(frozenRun);
      const snapshot = recordsSnapshot({ target: { douyinAccountId: target.douyinAccountId, targetKind } });
      assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: snapshot }).ok, true);
      assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: { ...snapshot, sourceType: 'compass' } }).ok, false);
      assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: {
        ...snapshot, snapshotState: 'no_data', profile: {}, recordCount: 0,
        history: { headers: [], rows: [], completeness: 'complete' },
      } }).ok, true);
      for (const invalid of [
        { ...snapshot, target: { ...snapshot.target, douyinAccountId: 'wrong-account' } },
        { ...snapshot, target: { ...snapshot.target, targetKind: 'wrong-kind' } },
        { ...snapshot, recordCount: 2 },
        { ...snapshot, history: { ...snapshot.history, completeness: 'incomplete' } },
      ]) assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: invalid }).ok, false);
      assert.equal(JSON.stringify(frozenRun), original, 'never rewrite historical run route');
    });
  }
}

test('enterprise without frozen profile still requires Compass; a returned profile cannot select the route', () => {
  const frozenRun = { page_route: 'compass', target_snapshot: { douyinAccountId: '44566369745', targetKind: 'enterprise' } };
  const snapshot = recordsSnapshot({ sourceType: 'compass', target: frozenRun.target_snapshot });
  assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: snapshot }).ok, true);
  assert.equal(validateCollectionResultSnapshot({ run: frozenRun, resultSnapshot: {
    ...snapshot, sourceType: 'buyin', confirmedProfile: directProfile,
  } }).ok, false);
});

test('invalid frozen profile never enables direct routing or falls back to legacy success', () => {
  for (const confirmedProfile of [
    {}, { profileUrl: 'https://example.com/profile?uid=wrong' },
    { profileUrl: directProfile.profileUrl + '&token=synthetic' },
  ]) {
    const target = { douyinAccountId: '44566369745', targetKind: 'enterprise', confirmedProfile };
    for (const sourceType of ['buyin', 'compass']) {
      assert.equal(validateCollectionResultSnapshot({
        run: { pageRoute: 'compass', targetSnapshot: target },
        resultSnapshot: recordsSnapshot({ sourceType, target }),
      }).ok, false);
    }
  }
});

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
