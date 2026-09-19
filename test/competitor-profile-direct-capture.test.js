const test = require("node:test");
const assert = require("node:assert/strict");
const Controller = require("../extensions/qianchuan-material-capture/collector-page-capture-controller");
const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1";
const task = { target: { targetKind: "creator", canonicalPlatformUid: "dy1", confirmedProfile: {
  targetKind: "creator", canonicalPlatformUid: "dy1", profileUid: "stored", profileUrl: url,
} } };
function fixture({ currentUrl = url, changedAfter = false, completeness = "complete", kind = "profile_detail", delayed = 0 } = {}) {
  const messages = [];
  let checks = 0;
  const controller = Controller.create({
    chrome: { tabs: { get: async () => ({ id: 1, url: currentUrl }) } },
    collectorTaskPingMessage: "PING", collectorTaskCaptureMessage: "CAPTURE", wait: async () => {},
    sendTabMessage: async (_, message) => {
      messages.push(message.type);
      if (message.type === "PING") return { ok: true };
      if (message.type === "BUYIN_PROFILE_METADATA_READ") {
        checks++;
        if (checks <= delayed) return { ok: false, code: "PROFILE_METADATA_NOT_READY" };
        return { ok: true, data: { pageUid: changedAfter && checks > 1 ? "other" : "p1", profileUrl: url } };
      }
      assert.equal(message.type, "CAPTURE");
      assert.equal(message.payload.profile.uid, "p1");
      return { ok: true, data: { capture: { kind, payload: { opened: { uid: "p1" }, sceneTable: { completeness, rowCount: 2 } } } } };
    },
  });
  return { messages, run: (input = task) => controller.captureCollectorTaskForTab({ id: 1, url }, input, "buyin") };
}
test("confirmed task reads detail directly without search or navigation", async () => {
  const f = fixture();
  const result = await f.run();
  assert.equal(result.resultSnapshot.recordCount, 2);
  assert.deepEqual(f.messages, ["PING", "BUYIN_PROFILE_METADATA_READ", "CAPTURE", "BUYIN_PROFILE_METADATA_READ"]);
});
test('direct capture tolerates bootstrap URL and delayed profile card', async () => {
  const f = fixture({ currentUrl: url + '&__jarvis_terminal_session=1&__jarvis_container_id=c1', delayed: 2 });
  assert.equal((await f.run()).resultSnapshot.recordCount, 2);
  assert.equal(f.messages.filter(x => x === 'CAPTURE').length, 1);
});
test('profile readiness wait is bounded and never starts capture on timeout', async () => {
  const f = fixture({ delayed: 99 });
  await assert.rejects(f.run(), { code: 'PROFILE_METADATA_NOT_READY' });
  assert.equal(f.messages.includes('CAPTURE'), false);
  assert.equal(f.messages.filter(x => x === 'BUYIN_PROFILE_METADATA_READ').length, 21);
});
for (const [options, code] of [
  [{ currentUrl: url.replace("p1", "p2") }, "PROFILE_DIRECT_PAGE_MISMATCH"],
  [{ changedAfter: true }, "PROFILE_DIRECT_PAGE_MISMATCH"],
  [{ completeness: "partial" }, "HISTORY_PAGINATION_INCOMPLETE"],
  [{ kind: "search_list" }, "PROFILE_DIRECT_DETAIL_REQUIRED"],
]) test("direct capture fails closed " + JSON.stringify(options), async () => {
  const result = await fixture(options).run();
  assert.equal(result.failure.errorCode, code);
  assert.equal(result.resultSnapshot, undefined);
});
test("invalid saved identity fails before capture", async () => {
  const f = fixture();
  const result = await f.run({ target: { ...task.target, canonicalPlatformUid: "other" } });
  assert.equal(result.failure.errorCode, "PROFILE_DIRECT_INVALID_SNAPSHOT");
  assert.deepEqual(f.messages, ["PING"]);
});

for (const targetKind of ['creator', 'enterprise']) {
  test(`actual claimed snapshot uses douyinAccountId: ${targetKind}`, async () => {
    const input = { id: 295188, target: { targetKind, douyinAccountId: '28553792959',
      confirmedProfile: { ...task.target.confirmedProfile, targetKind, canonicalPlatformUid: '28553792959' } } };
    const result = await fixture().run(input);
    assert.equal(result.failure, undefined);
    assert.equal(result.resultSnapshot.recordCount, 2);
    for (const fields of [{ douyinAccountId: 'other' }, { douyinAccountId: '' },
      { canonicalPlatformUid: 'other' }]) {
      const f = fixture();
      const rejected = await f.run({ ...input, target: { ...input.target, ...fields } });
      assert.equal(rejected.failure.errorCode, 'PROFILE_DIRECT_INVALID_SNAPSHOT');
      assert.deepEqual(f.messages, ['PING']);
    }
  });
}
