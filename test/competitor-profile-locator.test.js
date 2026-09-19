const test = require("node:test");
const assert = require("node:assert/strict");
const Controller = require("../extensions/qianchuan-material-capture/collector-page-capture-controller");
const PageMessages = require("../extensions/qianchuan-material-capture/competitor-page-message-controller");
const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1";
const lookup = { purpose: "profile_confirmation", accountName: "同名",
  expectedIdentity: { targetKind: "creator", canonicalPlatformUid: "dy1" } };
function fixture({ identity = "dy1", searchUrl = url, finalUrl = url, afterReadUrl = finalUrl, metadataUid = "p1", searchKind = "search_list", searchError = "", metadataPending = 0 } = {}) {
  const messages = [], removed = [], created = [];
  let metadataRead = false;
  let metadataAttempts = 0;
  const page = PageMessages.create({
    captureCollectorTask: async () => { throw new Error("同行采集任务缺少有效 run ID"); },
    captureBuyinCompetitor: async payload => {
      assert.equal(payload.keyword, "dy1");
      assert.equal(payload.targetKind, "creator");
      assert.equal(payload.task, undefined);
      if (searchError) throw new Error(searchError);
      return { kind: searchKind, payload: {
        selectedItem: { uid: "p1", profileUrl: searchUrl, douyinAccountId: identity, name: "同名" },
      } };
    },
  });
  const controller = Controller.create({
    wait: async () => {},
    chrome: { scripting: { executeScript: async () => {} }, tabs: {
      create: async options => { created.push(options); return { id: 2 }; },
      get: async () => ({ id: 2, status: "complete", url: metadataRead ? afterReadUrl : finalUrl }),
      remove: async id => { removed.push(id); },
    } },
    collectorTaskPingMessage: "PING", collectorTaskCaptureMessage: "SEARCH",
    sendTabMessage: async (_id, message) => {
      messages.push(message.type);
      if (message.type === "PING") return { ok: true };
      if (message.type === "BUYIN_COMPETITOR_CAPTURE") {
        return new Promise(resolve => assert.equal(page.handle(message, resolve), true));
      }
      if (message.type === "BUYIN_PROFILE_METADATA_READ") {
        assert.equal(message.payload.requireAvatar, true);
        if (metadataAttempts++ < metadataPending) return { ok: false, code: "PROFILE_METADATA_NOT_READY" };
        metadataRead = true; return { ok: true, data: {
        pageUid: metadataUid, profileUrl: url, name: "最终页面名称", avatar: "",
      } }; }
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
  assert.deepEqual(f.messages, ["PING", "BUYIN_COMPETITOR_CAPTURE", "PING", "BUYIN_PROFILE_METADATA_READ"]);
});

test("confirmation retries metadata hydration and stops after a bounded wait", async () => {
  const f = fixture({ metadataPending: 2 });
  assert.equal((await f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin")).name, "最终页面名称");
  assert.equal(f.messages.filter(type => type === "BUYIN_PROFILE_METADATA_READ").length, 3);
  const missing = fixture({ metadataPending: 100 });
  await assert.rejects(missing.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"), { code: "PROFILE_METADATA_NOT_READY" });
  assert.equal(missing.messages.filter(type => type === "BUYIN_PROFILE_METADATA_READ").length, 21);
  assert.deepEqual(missing.removed, [2]);
});

test("search execution failure preserves the actual page error", async () => {
  const f = fixture({ searchError: "search input unavailable" });
  await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
    { code: "PROFILE_CONFIRMATION_SEARCH_FAILED", message: "search input unavailable" });
  assert.equal(f.created.length, 0);
});

test("existing search navigation parameters are removed before opening profile", async () => {
  const f = fixture({ searchUrl: url + "&enter_from=1&scene=1&author_type=1" });
  const profile = await f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin");
  assert.equal(f.created[0].url, url);
  assert.equal(profile.profileUrl, url);
});

for (const searchUrl of [url + "&uid=p2", url + "&redirect=evil", url.replace("p1", "p2"),
  url.replace("buyin.jinritemai.com", "example.com"), url.replace("https:", "http:"),
  url + "#fragment", url.replace("daren-profile", "login")]) {
  test("unsafe or mismatched search URL is rejected: " + searchUrl, async () => {
    const f = fixture({ searchUrl });
    await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
      { code: "PROFILE_CONFIRMATION_PAGE_MISMATCH" });
    assert.equal(f.created.length, 0);
  });
}

test("non-list search responses cannot confirm identity even with a candidate", async () => {
  const f = fixture({ searchKind: "search_not_ready" });
  await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
    { code: "PROFILE_CONFIRMATION_SEARCH_UNAVAILABLE" });
  assert.equal(f.created.length, 0);
});
test("same name wrong identity never opens a detail tab", async () => {
  const f = fixture({ identity: "other" });
  await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
    { code: "PROFILE_CONFIRMATION_IDENTITY_MISMATCH" });
  assert.equal(f.created.length, 0);
});
for (const options of [{ finalUrl: url.replace("p1", "p2") }, { metadataUid: "p2" }, { afterReadUrl: url.replace("p1", "p2") }]) {
  test("changed page is rejected and temporary tab closed " + JSON.stringify(options), async () => {
    const f = fixture(options);
    await assert.rejects(f.controller.confirmProfileForLookup({ id: 1 }, lookup, "buyin"),
      { code: "PROFILE_CONFIRMATION_PAGE_MISMATCH" });
    assert.deepEqual(f.removed, [2]);
  });
}
