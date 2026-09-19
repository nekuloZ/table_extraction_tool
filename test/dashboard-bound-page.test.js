const assert = require("node:assert/strict");
const test = require("node:test");
const Locator = require("../extensions/qianchuan-material-capture/capture-tab-locator");
const Scope = require("../extensions/qianchuan-material-capture/live-dashboard-page-scope");

const profiles = [
  { id: "compass_live_dashboard", base: "https://compass.jinritemai.com/screen/live/talent", sameTargetUrl: Scope.sameCompassLiveDashboardUrl },
  { id: "qianchuan_dashboard", base: "https://qianchuan.jinritemai.com/board-next", sameTargetUrl: Scope.sameQianchuanDashboardUrl },
];
function fixture(profile, tabs = []) {
  const messages = [];
  const locator = Locator.create({
    captureProfile: () => ({ ...profile, isValidUrl: (url = "") => url.startsWith(profile.base + "?"), tabUrlPatterns: [profile.base + "*"] }),
    chrome: { tabs: { get: async (id) => tabs.find((tab) => tab.id === id) || null } },
    normalizeFollowMode: (mode) => mode || "auto",
    queryTabs: async () => tabs.filter((tab) => tab.url.startsWith(profile.base)),
    // Platform names need not equal workbench names.
    sendTabMessage: async (...args) => { messages.push(args); return { ok: true, pageReady: true, scope: { scopeMatched: false } }; },
    withTimeout: async (promise) => promise,
  });
  const pageUrl = profile.base + "?live_room_id=room-1&anchorId=anchor-1&aavid=advertiser-1";
  const config = { profileId: profile.id, pageUrl, roomName: "水泵直播间", accountName: "水泵小号" };
  return { locator, messages, pageUrl, config };
}
const otherUrl = (url) => url.replace("room-1", "room-2").replace("anchor-1", "anchor-2");

for (const profile of profiles) {
  for (const mode of ["auto", "strict"]) {
    test(profile.id + "/" + mode + ": unique bound URL ignores workbench names", async () => {
      const { pageUrl } = fixture(profile);
      const target = { id: 2, url: pageUrl + "&from_page=list" };
      const f = fixture(profile, [{ id: 1, url: otherUrl(pageUrl) }, target]);
      const result = await f.locator.resolveCaptureLabTab({ ...f.config, followMode: mode, tabId: 99 });
      assert.equal(result.tab, target);
      assert.equal(result.matchMode, "bound-page-url");
      assert.deepEqual(f.messages, []);
    });
  }
  test(profile.id + ": remembered tab wins with duplicate URL and unavailable script", async () => {
    const { pageUrl } = fixture(profile);
    const tabs = [{ id: 1, url: pageUrl }, { id: 2, url: pageUrl }];
    const f = fixture(profile, tabs);
    const result = await f.locator.resolveCaptureLabTab({ ...f.config, runtimeTarget: { tabId: 2, pageUrl } });
    assert.equal(result.tab, tabs[1]);
    assert.equal(result.matchMode, "registered-tab");
    assert.deepEqual(f.messages, []);
  });
  test(profile.id + ": never fallback to the only unrelated page", async () => {
    const { pageUrl } = fixture(profile);
    const f = fixture(profile, [{ id: 5, url: otherUrl(pageUrl) }]);
    const result = await f.locator.resolveCaptureLabTab(f.config);
    assert.equal(result.tab, null);
    assert.equal(result.matchMode, "bound-page-missing");
    assert.match(f.locator.captureLabResolutionError(result), /绑定.*页面/);
    assert.deepEqual(f.messages, []);
  });
  test(profile.id + ": navigated bound tab must not silently switch tabs", async () => {
    const { pageUrl } = fixture(profile);
    const f = fixture(profile, [{ id: 1, url: "https://example.com/" }, { id: 2, url: pageUrl }]);
    const result = await f.locator.resolveCaptureLabTab({ ...f.config, tabId: 1 });
    assert.equal(result.tab, null);
    assert.equal(result.matchMode, "bound-page-changed");
  });
  test(profile.id + ": missing binding, duplicate URLs and closed page fail explicitly", async () => {
    const { pageUrl } = fixture(profile);
    const f = fixture(profile, [{ id: 1, url: pageUrl }, { id: 2, url: pageUrl }]);
    assert.equal((await f.locator.resolveCaptureLabTab({ profileId: profile.id })).matchMode, "bound-page-unconfigured");
    assert.equal((await f.locator.resolveCaptureLabTab(f.config)).matchMode, "ambiguous");
    const closed = fixture(profile);
    assert.equal((await closed.locator.resolveCaptureLabTab(closed.config)).matchMode, "bound-page-missing");
  });
  test(profile.id + ": runtime binding is authoritative over stale config", async () => {
    const { pageUrl } = fixture(profile);
    const runtimeUrl = otherUrl(pageUrl);
    const tabs = [{ id: 1, url: pageUrl }, { id: 2, url: runtimeUrl }];
    const f = fixture(profile, tabs);
    const result = await f.locator.resolveCaptureLabTab({ ...f.config, runtimeTarget: { tabId: 99, pageUrl: runtimeUrl } });
    assert.equal(result.tab, tabs[1]);
  });
}
test("qianchuan retains advertiser URL isolation without display-name matching", async () => {
  const profile = profiles[1];
  const { pageUrl } = fixture(profile);
  const f = fixture(profile, [{ id: 1, url: pageUrl.replace("advertiser-1", "advertiser-2") }]);
  assert.equal((await f.locator.resolveCaptureLabTab(f.config)).tab, null);
});

test("non-dashboard material pages retain the existing strict URL selection", async () => {
  const f = fixture({ id: "qianchuan_material", base: "https://qianchuan.jinritemai.com/material",
    sameTargetUrl: (left, right) => left === right }, [
    { id: 1, url: "https://qianchuan.jinritemai.com/material?id=other" },
    { id: 2, url: "https://qianchuan.jinritemai.com/material?id=bound" },
  ]);
  const result = await f.locator.resolveCaptureLabTab({ ...f.config, followMode: "strict", tabId: 2,
    pageUrl: "https://qianchuan.jinritemai.com/material?id=bound" });
  assert.equal(result.tab.id, 2);
  assert.equal(result.matchMode, "strict");
  assert.deepEqual(f.messages, []);
});
