const test = require("node:test");
const assert = require("node:assert/strict");
const Controller = require("../extensions/qianchuan-material-capture/collector-page-capture-controller");
const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1";
const lookup = { purpose: "profile_confirmation", accountName: "同名",
  expectedIdentity: { targetKind: "creator", canonicalPlatformUid: "dy1" } };
function fixture({ identity = "dy1", finalUrl = url, metadataUid = "p1" } = {}) {
  const messages = [], removed = [], created = [];
  const controller = Controller.create({
    chrome: { scripting: { executeScript: async () => {} }, tabs: {
      create: async options => { created.push(options); return { id: 2 }; },
      get: async () => ({ id: 2, status: "complete", url: finalUrl }),
      remove: async id => { removed.push(id); },
    } },
    collectorTaskPingMessage: "PING", collectorTaskCaptureMessage: "SEARCH",
    sendTabMessage: async (_id, message) => {
      messages.push(message.type);
      if (message.type === "PING") return { ok: true };
      if (message.type === "SEARCH") return { ok: true, data: { capture: { kind: "search_list", payload: {
        selectedItem: { uid: "p1", profileUrl: url, douyinAccountId: identity, name: "同名" },
      } } } };
      if (message.type === "BUYIN_PROFILE_METADATA_READ") return { ok: true, data: {
        pageUid: metadataUid, profileUrl: url, name: "最终页面名称", avatar: "",
      } };
      throw new Error("unexpected message");
    },
  });
  return { controller, messages, removed, created };
}
test("exact creator identity opens final metadata only and closes owned detail tab", async () => {
  const f = fixture();
  const profile = await f.controller.confirmProfileForLookup({ id: 1, windowId: 9 }, lookup, "buyin");
  assert.equal(profile.canonicalPlatformUid, "dy1");
  assert.equal(profile.name, "最终页面名称");
  assert.equal(profile.profileUrl, url);
  assert.equal(f.created[0].windowId, 9);
  assert.deepEqual(f.removed, [2]);
  assert.deepEqual(f.messages, ["PING", "SEARCH", "PING", "BUYIN_PROFILE_METADATA_READ"]);
});
test("same name wrong identity never opens a detail tab", async () => {
  const f = fixture({ identity: "other" });
  await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
    { code: "PROFILE_CONFIRMATION_IDENTITY_MISMATCH" });
  assert.equal(f.created.length, 0);
});
for (const options of [{ finalUrl: url.replace("p1", "p2") }, { metadataUid: "p2" }]) {
  test("changed page is rejected and temporary tab closed " + JSON.stringify(options), async () => {
    const f = fixture(options);
    await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
      { code: "PROFILE_CONFIRMATION_PAGE_MISMATCH" });
    assert.deepEqual(f.removed, [2]);
  });
}
