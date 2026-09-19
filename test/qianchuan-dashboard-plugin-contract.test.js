const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const extension = path.join(root, "extensions", "qianchuan-material-capture");
const readRaw = (name) => fs.readFileSync(path.join(extension, name), "utf8");
const read = (name) =>
  name === "content-script.js"
    ? [readRaw(name), readRaw("capture-lab-page-adapter.js"), readRaw("live-dashboard-page-adapter.js")].join("\n")
    : readRaw(name);

test("千川业务全屏按 DOM 读取 36 个原始字段，并接入同一数据抽屉", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const background = [
    read("background.js"),
    read("live-dashboard-auto-submission-controller.js"),
  ].join("\n");
  const submissionController = read("live-dashboard-auto-submission-controller.js");
  const contentScript = [read("content-script.js"), read("capture-lab-page-adapter.js")].join("\n");

  const mainWorld = manifest.content_scripts.find((entry) =>
    entry.js.includes("qianchuan-dashboard-network-bridge.js")
  );
  const isolated = manifest.content_scripts.find((entry) =>
    entry.js.includes("qianchuan-dashboard-bridge.js")
  );

  assert.equal(mainWorld?.world, "MAIN");
  assert.equal(mainWorld?.run_at, "document_start");
  assert.ok(isolated);
  assert.match(read("qianchuan-dashboard-bridge.js"), /RAW_METRIC_DEFINITIONS/);
  assert.match(read("qianchuan-dashboard-bridge.js"), /readyForStructuredImport/);
  assert.match(read("qianchuan-dashboard-network-bridge.js"), /reqFrom.*totalTrend/);
  assert.match(read("qianchuan-dashboard-network-bridge.js"), /board\/roi2Log/);
  assert.match(contentScript, /QianchuanDashboardBridge/);
  assert.match(contentScript, /qianchuan_dashboard/);
  assert.match(contentScript, /整体成交金额/);
  assert.match(contentScript, /QianchuanDashboardBridge\?\.RAW_METRIC_DEFINITIONS/);
  assert.match(contentScript, /definitions\.map\(\(\{ label, key, kind \}\)/);
  assert.match(contentScript, /全屏原始字段/);
  assert.match(contentScript, /当前排班/);
  assert.match(contentScript, /\["compass", "qianchuan"\]\.includes\(source\?\.sourceType\)/);
  assert.match(submissionController, /route: "\/api\/qianchuan-data-sheets"/);
  assert.match(submissionController, /pluginSheetAccess\.operation/);
  assert.doesNotMatch(submissionController, /input-submission-targets/);
  assert.match(submissionController, /\$\{route\}\/input-submissions/);
  assert.doesNotMatch(submissionController, /structured-import/);
  assert.doesNotMatch(submissionController, /input-submission-token/);
  assert.match(background, /readyForStructuredImport/);
  assert.match(background, /prepareScheduledLiveDashboardState/);
  assert.match(background, /LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT/);
  assert.match(contentScript, /await enterDashboardFullscreen\(\)/);
  assert.match(contentScript, /readyForStructuredImport === true/);
});

test("千川大屏不再进入截图定时或手动任务", () => {
  const background = read("background.js");
  const capturePageController = read("capture-page-controller.js");
  const schedulerController = read("capture-lab-scheduler-controller.js");
  const scheduledStart = background.indexOf("async function runScheduledCaptureLab()");
  const scheduled = background.slice(scheduledStart, scheduledStart + 1800);

  assert.ok(scheduledStart >= 0);
  assert.match(schedulerController, /autoFollowProfileIds\.has\(executor\.profileId\)/);
  assert.match(capturePageController, /数据大屏不再走截图采集/);
});
