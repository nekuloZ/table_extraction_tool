const test = require("node:test");
const assert = require("node:assert/strict");
const Controller = require("../extensions/qianchuan-material-capture/collector-page-capture-controller");
const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1";
const task = { target: { targetKind: "creator", canonicalPlatformUid: "dy1", confirmedProfile: {
  targetKind: "creator", canonicalPlatformUid: "dy1", profileUid: "stored", profileUrl: url,
} } };
function fixture({ currentUrl = url, changedAfter = false, completeness = "complete", kind = "profile_detail" } = {}) {
  const messages = [];
  let checks = 0;
  const controller = Controller.create({
    chrome: { tabs: { get: async () => ({ id: 1, url: currentUrl }) } },
    collectorTaskPingMessage: "PING", collectorTaskCaptureMessage: "CAPTURE",
    sendTabMessage: async (_, message) => {
      messages.push(message.type);
      if (message.type === "PING") return { ok: true };
      if (message.type === "BUYIN_PROFILE_METADATA_READ") {
        checks++;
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
