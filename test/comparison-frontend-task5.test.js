const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const srcDir = path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison");

test("Task 5 comparison state helper preserves query and scopes cache entries", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const search = helper.writeComparisonSearch("?foo=keep&source=live&date=2026-07-01", {
    source: "qianchuan",
    params: { dateRangeType: "custom", date: "2026-07-13", startDate: "2026-07-01", endDate: "2026-07-13" },
  });
  const parsed = new URLSearchParams(search);
  assert.equal(parsed.get("foo"), "keep");
  assert.equal(helper.readComparisonSource(search), "qianchuan");
  assert.notEqual(helper.createComparisonCacheKey("live", { date: "2026-07-13" }), helper.createComparisonCacheKey("qianchuan", { date: "2026-07-13" }));
  const cache = new Map([["live:key", { value: { groups: [] }, updatedAt: 123 }], ["qianchuan:key", { value: { groups: [] }, updatedAt: 456 }]]);
  assert.equal(helper.getComparisonCacheEntry(cache, "live:key").updatedAt, 123);
  assert.equal(helper.shouldForceComparisonRefresh(true), true);
  assert.equal(helper.shouldForceComparisonRefresh(false), false);
  const navigation = helper.buildComparisonNavigationContext({ source: "live", room: "直播间 A", sort: { key: "gmv", direction: "desc" } });
  assert.equal(navigation.room, "直播间 A");
  assert.equal(cache.size, 2, "force refresh 不应通过 new Map 清理全部缓存");
});

test("Task 5 App separates initial loading from refreshing and preserves cached failures", () => {
  const source = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  assert.match(source, /initialLoading/);
  assert.match(source, /refreshing/);
  assert.match(source, /comparisonEntries|comparisonStates/);
  assert.match(source, /currentEntry\?\.value|sessionEntry\?\.value/);
  assert.match(source, /failComparisonEntry/);
  assert.match(source, /重试/);
  assert.doesNotMatch(source, /setCache\(new Map\(\)/);
  assert.doesNotMatch(source, /\{loading \? \(/);
  assert.doesNotMatch(source, /正在读取数据/);
  assert.match(source, /isComparisonInitialLoading/);
  assert.match(source, /updateComparisonEntryMap/);
});

test("Task 5 comparison views use SummaryBoard before existing DataTable views", () => {
  const combined = fs.readFileSync(path.join(srcDir, "views", "CombinedComparisonView.jsx"), "utf8");
  const qianchuan = fs.readFileSync(path.join(srcDir, "views", "QianchuanComparisonView.jsx"), "utf8");
  assert.match(combined, /roomFilter=\{safeActiveRoom\}/);
  assert.doesNotMatch(combined, />全部直播间</);
  assert.doesNotMatch(qianchuan, />全部直播间</);
  assert.match(combined, /import SummaryBoard/);
  assert.match(combined, /<SummaryBoard/);
  assert.match(combined, /<HostComparisonView/);
  assert.match(combined, /<HourlyComparisonView/);
  assert.ok(combined.indexOf("<SummaryBoard") < combined.indexOf("<HostComparisonView"));
  assert.doesNotMatch(combined, /KpiCards/);
  assert.match(qianchuan, /SummaryBoard/);
  assert.match(qianchuan, /<SummaryBoard/);
  assert.match(qianchuan, /<DataTable/);
  assert.ok(qianchuan.indexOf("<SummaryBoard") < qianchuan.indexOf("<DataTable"));
  for (const source of [combined, qianchuan]) assert.doesNotMatch(source, /emerald-|blue-|bg-emerald|bg-blue/);
});

test("Task 5 URL return state and scroll restoration are wired", () => {
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const linkSource = fs.readFileSync(path.join(srcDir, "components", "SessionDetailLink.jsx"), "utf8");
  const returnStateSource = fs.readFileSync(path.join(srcDir, "sessionDetailState.js"), "utf8");
  assert.match(appSource, /serializeComparisonNavigationState/);
  assert.match(appSource, /restoreComparisonNavigationState/);
  assert.match(appSource, /returnState/);
  assert.match(appSource, /buildSessionReturnTarget/);
  assert.match(returnStateSource, /returnState\?\.search/);
  assert.match(appSource, /restoreState|navigationContext/);
  assert.match(appSource, /scrollTo|scrollTop/);
  assert.match(appSource, /tabIndex=\{-1\}/);
  assert.match(appSource, /replace:\s*true/);
  assert.doesNotMatch(linkSource, /window\.scrollY/);
  assert.match(linkSource, /onOpenSession\?\.\(sheetId,/);
  assert.match(linkSource, /navigationContext/);
});

test("Task 5 comparison tables control expanded rows and pass sort/room context", () => {
  for (const file of ["HostComparisonView.jsx", "HourlyComparisonView.jsx", "QianchuanComparisonView.jsx"]) {
    const source = fs.readFileSync(path.join(srcDir, "views", file), "utf8");
    assert.match(source, /expandedRowKeys/);
    assert.match(source, /onExpandedRowKeysChange/);
    assert.match(source, /sort/);
    assert.match(source, /room/);
    assert.match(source, /navigationContext/);
  }
});

test("Task 5 empty state keeps range controls and offers an explicit adjustment action", () => {
  const source = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  assert.match(source, /当前范围没有可比较场次/);
  assert.match(source, /调整范围/);
  assert.match(source, /rangeRef/);
  assert.match(source, /DateRangeFilter/);
  assert.match(source, /activeSource\.label/);
});

test("Task 5 runtime entry transitions preserve scoped cache state", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const liveKey = "comparison:live:today";
  const qianchuanKey = "comparison:qianchuan:today";
  const liveValue = { groups: [{ sheets: [{ id: "live-1" }] }] };
  const qianchuanEntry = { value: { groups: [{ sheets: [{ id: "qc-1" }] }] }, updatedAt: 12 };
  const cache = new Map([[liveKey, { value: liveValue, updatedAt: 10 }], [qianchuanKey, qianchuanEntry]]);
  const refreshed = helper.updateComparisonEntryMap(cache, liveKey, helper.startComparisonEntry(cache.get(liveKey)));
  assert.equal(refreshed.get(liveKey).status, "refreshing");
  assert.strictEqual(refreshed.get(qianchuanKey), qianchuanEntry);
  assert.equal(helper.startComparisonEntry(undefined).status, "initialLoading");
  assert.equal(helper.startComparisonEntry({ value: liveValue }).status, "refreshing");
  const failed = helper.failComparisonEntry(refreshed.get(liveKey), new Error("network"));
  assert.equal(failed.status, "error");
  assert.strictEqual(failed.value, liveValue);
  assert.equal(failed.updatedAt, 10);
  const succeeded = helper.succeedComparisonEntry(failed, { groups: [{ sheets: [{ id: "live-2" }] }] }, 22);
  assert.deepEqual(succeeded, { value: { groups: [{ sheets: [{ id: "live-2" }] }] }, updatedAt: 22, status: "ready", error: "" });
});

test("Task 5 runtime helpers distinguish zero sessions and resolve one room", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  assert.equal(helper.hasComparisonSessions({ groups: [{ sheets: [] }], sheetCount: 0 }), false);
  assert.equal(helper.hasComparisonSessions({ groups: [{ sheets: [], sheetCount: 0 }] }), false);
  assert.equal(helper.hasComparisonSessions({ groups: [{ sheets: [{ id: "sheet-1" }] }] }), true);
  assert.equal(helper.hasComparisonSessions({ groups: [{ sheetCount: 2 }] }), true);
  assert.equal(helper.resolveComparisonRoom("", ["A"]), "A");
  assert.equal(helper.resolveComparisonRoom("A", ["A", "B"]), "A");
  assert.equal(helper.resolveComparisonRoom("missing", ["A", "B"]), "A");
  assert.equal(helper.resolveComparisonRoom("missing", []), "");
  assert.equal(helper.isComparisonInitialLoading(undefined), true);
  assert.equal(helper.isComparisonInitialLoading({ status: "error" }), false);
});

test("Task 5 runtime request tokens invalidate stale responses", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const tokens = new Map();
  const first = helper.nextComparisonRequestToken(tokens, "live:key");
  const second = helper.nextComparisonRequestToken(tokens, "live:key");
  assert.equal(helper.isCurrentComparisonRequest(tokens, "live:key", first), false);
  assert.equal(helper.isCurrentComparisonRequest(tokens, "live:key", second), true);
});

test("Task 5 navigation context round-trips source room table sort expansion and scroll", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const navigationState = await import(pathToFileURL(path.join(srcDir, "navigationState.js")).href);
  const context = helper.buildComparisonNavigationContext({ source: "qianchuan", room: "直播间 B", sort: { key: "qianchuanPaymentRoi", direction: "asc" }, expandedKeys: new Set(["row-2", "row-1", "row-2"]), scrollTop: 318.5, tableId: "qianchuan-comparison" });
  const restored = navigationState.restoreComparisonNavigationState(navigationState.serializeComparisonNavigationState(context));
  assert.deepEqual(restored, { source: "qianchuan", room: "直播间 B", sort: { key: "qianchuan-comparison::qianchuanPaymentRoi", direction: "asc" }, expandedKeys: ["row-1", "row-2"], scrollTop: 318.5 });
});

test("Task 5 navigation map isolates source state", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const live = helper.updateComparisonNavigationMap(new Map(), "live", { room: "A" });
  const both = helper.updateComparisonNavigationMap(live, "qianchuan", { room: "B" });
  assert.deepEqual([...both.keys()], ["live", "qianchuan"]);
  assert.equal(helper.getComparisonNavigationState(both, "live").room, "A");
});

test("Task 5 in-flight helpers reuse only non-force requests and protect cleanup", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const existing = Promise.resolve("existing");
  const inFlight = new Map([["key", existing]]);
  const reused = helper.getOrStartComparisonRequest(inFlight, "key", false, () => Promise.resolve("new"));
  const forced = helper.getOrStartComparisonRequest(inFlight, "key", true, () => Promise.resolve("forced"));
  assert.strictEqual(reused.promise, existing);
  assert.notStrictEqual(forced.promise, existing);
  const oldPromise = forced.promise;
  const newest = helper.getOrStartComparisonRequest(inFlight, "key", true, () => Promise.resolve("newest"));
  helper.cleanupComparisonRequest(inFlight, "key", oldPromise);
  assert.strictEqual(inFlight.get("key"), newest.promise);
});

test("Task 5 scroll helpers read and restore a fake comparison container", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const container = { scrollTop: 144 };
  assert.equal(helper.readComparisonScrollTop(container), 144);
  assert.equal(helper.restoreComparisonScrollTop(container, 88), true);
  assert.equal(container.scrollTop, 88);
  assert.equal(helper.readComparisonScrollTop(null), 0);
});

test("Task 5 wires the real comparison scroll container", () => {
  const viewSource = fs.readFileSync(path.join(__dirname, "..", "frontend", "dashboard", "src", "views", "ComparisonView.jsx"), "utf8");
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const linkSource = fs.readFileSync(path.join(srcDir, "components", "SessionDetailLink.jsx"), "utf8");
  assert.match(viewSource, /data-comparison-scroll-container/);
  assert.match(viewSource, /scrollContainerRef/);
  assert.match(appSource, /scrollContainerRef/);
  assert.match(appSource, /restoreComparisonScrollTop/);
  assert.match(linkSource, /closest\?\.\(\s*"\[data-comparison-scroll-container\]"\s*\)/);
  assert.doesNotMatch(linkSource, /window\.scrollY/);
});

test("Task 5 navigation buckets preserve independent table state per source", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const host = helper.buildComparisonNavigationContext({ source: "live", room: "A", sort: { key: "gmv", direction: "asc" }, expandedKeys: ["host-1"], tableId: "host-comparison" });
  const hourly = helper.buildComparisonNavigationContext({ source: "live", room: "A", sort: { key: "hourlyGmv", direction: "desc" }, expandedKeys: ["hour-1"], tableId: "hourly-comparison" });
  let map = helper.updateComparisonNavigationMap(new Map(), "live", host);
  map = helper.updateComparisonNavigationMap(map, "live", hourly);
  const bucket = helper.getComparisonNavigationState(map, "live");
  assert.equal(bucket.room, "A");
  assert.equal(helper.getComparisonTableNavigationState(bucket, "host-comparison").sort.key, "host-comparison::gmv");
  assert.equal(helper.getComparisonTableNavigationState(bucket, "hourly-comparison").sort.key, "hourly-comparison::hourlyGmv");
  assert.deepEqual(helper.getComparisonTableNavigationState(bucket, "host-comparison").expandedKeys, ["host-1"]);
});

test("Task 5 room-only navigation updates preserve tables and isolate sources", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const host = helper.buildComparisonNavigationContext({ source: "live", room: "A", sort: { key: "gmv" }, tableId: "host-comparison" });
  const hourly = helper.buildComparisonNavigationContext({ source: "live", room: "A", sort: { key: "hourlyGmv" }, tableId: "hourly-comparison" });
  let map = helper.updateComparisonNavigationMap(new Map(), "live", host);
  map = helper.updateComparisonNavigationMap(map, "live", hourly);
  map = helper.updateComparisonNavigationMap(map, "live", helper.buildComparisonNavigationContext({ source: "live", room: "B" }));
  map = helper.updateComparisonNavigationMap(map, "qianchuan", helper.buildComparisonNavigationContext({ source: "qianchuan", room: "Q" }));
  assert.equal(helper.getComparisonNavigationState(map, "live").room, "B");
  assert.equal(helper.getComparisonNavigationState(map, "qianchuan").room, "Q");
  assert.equal(helper.getComparisonTableNavigationState(helper.getComparisonNavigationState(map, "live"), "host-comparison").room, "B");
  assert.equal(helper.getComparisonTableNavigationState(helper.getComparisonNavigationState(map, "live"), "hourly-comparison").sort.key, "hourly-comparison::hourlyGmv");
});

test("Task 5 restored navigation merges into the current source bucket", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const hourly = helper.buildComparisonNavigationContext({ source: "live", room: "A", sort: { key: "hourlyGmv" }, tableId: "hourly-comparison" });
  const host = helper.buildComparisonNavigationContext({ source: "live", room: "B", sort: { key: "gmv" }, tableId: "host-comparison" });
  let map = helper.updateComparisonNavigationMap(new Map(), "live", hourly);
  map = helper.mergeComparisonNavigationMap(map, "live", host);
  assert.equal(helper.getComparisonTableNavigationState(helper.getComparisonNavigationState(map, "live"), "host-comparison").room, "B");
  assert.equal(helper.getComparisonTableNavigationState(helper.getComparisonNavigationState(map, "live"), "hourly-comparison").sort.key, "hourly-comparison::hourlyGmv");
});

test("Task 5 scroll restore is keyed by navigation location", async () => {
  const helper = await import(pathToFileURL(path.join(srcDir, "comparisonState.js")).href);
  const first = helper.shouldRestoreComparisonScroll("location-1", "location-1");
  const second = helper.shouldRestoreComparisonScroll("location-2", "location-1");
  assert.equal(first, false);
  assert.equal(second, true);
});
test("Task 5 views consume per-table navigation buckets and scroll restore uses location keys", () => {
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const combined = fs.readFileSync(path.join(srcDir, "views", "CombinedComparisonView.jsx"), "utf8");
  const qianchuan = fs.readFileSync(path.join(srcDir, "views", "QianchuanComparisonView.jsx"), "utf8");
  assert.match(appSource, /getComparisonNavigationState/);
  assert.match(appSource, /mergeComparisonNavigationMap/);
  assert.match(appSource, /updateNavigationForSource\(dataSource, returnNavigation\)/);
  assert.match(appSource, /location\.key/);
  assert.match(appSource, /shouldRestoreComparisonScroll/);
  assert.match(combined, /getComparisonTableNavigationState/);
  assert.match(qianchuan, /getComparisonTableNavigationState/);
});