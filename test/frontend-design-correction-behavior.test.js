const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboardDir = path.join(__dirname, "..", "frontend", "dashboard");

function readSource(...segments) {
  const filePath = path.join(dashboardDir, ...segments);
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function importFresh(...segments) {
  const fileUrl = pathToFileURL(path.join(dashboardDir, ...segments));
  fileUrl.searchParams.set("behavior", `${Date.now()}-${Math.random()}`);
  return import(fileUrl.href);
}

function createStorage({ throws = false } = {}) {
  const values = new Map();
  return {
    getItem(key) {
      if (throws) throw new Error("storage unavailable");
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      if (throws) throw new Error("storage unavailable");
      values.set(key, value);
    },
    value(key) {
      return values.get(key);
    },
  };
}

test("主播 desktop/mobile 视图偏好使用独立 key 且 storage 失败可降级", async () => {
  const preference = await importFresh(
    "src",
    "streamers",
    "lib",
    "viewPreference.js"
  );
  const storage = createStorage();

  assert.equal(preference.getStreamerViewport(767), "mobile");
  assert.equal(preference.getStreamerViewport(768), "desktop");
  assert.equal(preference.readStreamerViewPreference(storage, "mobile"), "gallery");
  assert.equal(preference.readStreamerViewPreference(storage, "desktop"), "table");

  preference.saveStreamerViewPreference(storage, "mobile", "table");
  assert.equal(
    storage.value(preference.STREAMER_VIEW_STORAGE_KEYS.mobile),
    "table"
  );
  assert.equal(
    storage.value(preference.STREAMER_VIEW_STORAGE_KEYS.desktop),
    undefined
  );
  preference.saveStreamerViewPreference(storage, "desktop", "gallery");
  assert.equal(preference.readStreamerViewPreference(storage, "mobile"), "table");
  assert.equal(preference.readStreamerViewPreference(storage, "desktop"), "gallery");

  const brokenStorage = createStorage({ throws: true });
  assert.equal(
    preference.readStreamerViewPreference(brokenStorage, "desktop"),
    "table"
  );
  assert.doesNotThrow(() =>
    preference.saveStreamerViewPreference(brokenStorage, "mobile", "gallery")
  );
});

test("主播首屏仅人事筛选与名册，工作量在共享只读工作区", () => {
  const view = readSource("src", "views", "StreamersView.jsx");

  assert.doesNotMatch(view, /SummaryTile/);
  assert.match(view, /rosterFilterOptions/);
  assert.match(view, /hiredCount/);
  assert.match(view, /attentionCount/);
  assert.match(view, /archivedCount/);
  assert.match(view, /StreamerSelectionList/);
  assert.match(view, /StreamerHrDetail/);
  assert.match(view, /streamer-hr-grid/);
  assert.match(view, /embedded/);
  assert.doesNotMatch(view, /ViewModeToggle/);
});

test("素材 latest request gate 会取消旧请求且只允许最新请求提交", async () => {
  const { createLatestRequestGate, isAbortError } = await importFresh(
    "src",
    "qianchuan-data",
    "lib",
    "materialsRequest.js"
  );
  const gate = createLatestRequestGate();
  const first = gate.start();
  const second = gate.start();

  assert.equal(first.signal.aborted, true);
  assert.equal(first.isLatest(), false);
  assert.equal(second.signal.aborted, false);
  assert.equal(second.isLatest(), true);
  assert.equal(isAbortError({ name: "AbortError" }), true);
  assert.equal(isAbortError(new Error("failed")), false);

  gate.abort();
  assert.equal(second.signal.aborted, true);
  assert.equal(second.isLatest(), false);
});

test("素材主页面使用扁平 ledger，资产表位于趋势和判断之前", () => {
  const view = readSource("src", "views", "QianchuanMaterialsView.jsx");
  const controls = readSource(
    "src",
    "qianchuan-data",
    "components",
    "QianchuanMaterialsControls.jsx"
  );
  const hook = readSource(
    "src",
    "qianchuan-data",
    "hooks",
    "useMaterialsAnalysis.js"
  );
  const mainView = view.slice(0, view.indexOf("export function QianchuanMaterialDetailView"));

  assert.match(controls, /export function MaterialsLedgerStrip/);
  assert.match(
    controls,
    /min-w-0 flex-1 rounded-md px-1 text-\[11px\] font-medium transition sm:px-3 sm:text-sm/
  );
  assert.match(mainView, /<MaterialsLedgerStrip/);
  assert.doesNotMatch(mainView, /<MetricCell/);
  assert.ok(mainView.indexOf("<MaterialsLedgerStrip") < mainView.indexOf("<MaterialAssetSection"));
  assert.ok(mainView.indexOf("<MaterialAssetSection") < mainView.indexOf("<TrendComparisonChart"));
  assert.match(hook, /createLatestRequestGate/);
  assert.match(hook, /loadAnalysis\(request\.signal\)/);
  assert.match(hook, /\{ signal \}/);
  assert.match(hook, /request\.isLatest\(\)/);
  assert.match(hook, /isAbortError/);
});

test("同行分析将读取和父子证据表从路由壳中分离，采集控制仍由采集管理承担", () => {
  const view = readSource("src", "views", "CompetitorsView.jsx");
  const workspace = readSource("src", "competitors", "analysis", "CompetitorAnalysisWorkspace.jsx");
  const table = readSource("src", "competitors", "analysis", "competitorAnalysisTable.jsx");
  const data = readSource("src", "competitors", "analysis", "useCompetitorAnalysisData.js");

  assert.match(view, /<CompetitorAnalysisWorkspace/);
  assert.match(view, /<CompetitorCollectionManagement/);
  assert.doesNotMatch(view, /<DataTable\b|CompetitorTaskDrawer|api\.delete/);
  assert.equal((workspace.match(/<DataTable\b/g) || []).length, 1);
  assert.match(workspace, /data-view-state=\{viewState\}/);
  assert.match(table, /buildCompetitorAnalysisColumns/);
  assert.doesNotMatch(table, /deleteProfile|api\.delete|Trash2/);
  assert.match(data, /Promise\.allSettled/);
  assert.match(data, /"partial"/);
  assert.match(data, /"stale"/);
});
