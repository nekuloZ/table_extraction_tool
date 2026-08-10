const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const extension = path.join(root, "extensions", "qianchuan-material-capture");
const read = (name) => fs.readFileSync(path.join(extension, name), "utf8");

test("直播评论采集在 manifest 正确接线", () => {
  const manifest = JSON.parse(read("manifest.json"));

  // MAIN world bridge 只注册在百应直播中控台 (main world entry)
  const mainEntry = manifest.content_scripts.find((entry) =>
    entry.js.includes("live-comment-network-bridge.js")
  );
  assert.ok(mainEntry);
  assert.equal(mainEntry.world, "MAIN");
  assert.equal(mainEntry.run_at, "document_start");
  assert.ok(
    mainEntry.matches.includes("https://buyin.jinritemai.com/dashboard/live/control*")
  );

  // 共享隔离 bundle 中 store / collector 在 content-script.js 前 (isolated bundle order)
  const isolatedEntry = manifest.content_scripts.find((entry) =>
    entry.js.includes("live-comment-collector.js")
  );
  assert.ok(isolatedEntry);
  assert.equal(isolatedEntry.world, undefined);
  const storeIndex = isolatedEntry.js.indexOf("live-comment-store.js");
  const collectorIndex = isolatedEntry.js.indexOf("live-comment-collector.js");
  const pageStateIndex = isolatedEntry.js.indexOf("content-page-state.js");
  const captureLabAdapterIndex = isolatedEntry.js.indexOf("capture-lab-page-adapter.js");
  const liveDashboardAdapterIndex = isolatedEntry.js.indexOf("live-dashboard-page-adapter.js");
  const competitorMessageControllerIndex = isolatedEntry.js.indexOf("competitor-page-message-controller.js");
  const competitorCategoryAdapterIndex = isolatedEntry.js.indexOf("competitor-category-page-adapter.js");
  const compassAdapterIndex = isolatedEntry.js.indexOf("compass-competitor-page-adapter.js");
  const buyinCandidateAdapterIndex = isolatedEntry.js.indexOf("buyin-candidate-page-adapter.js");
  const buyinSearchAdapterIndex = isolatedEntry.js.indexOf("buyin-search-page-adapter.js");
  const buyinProfileAdapterIndex = isolatedEntry.js.indexOf("buyin-profile-page-adapter.js");
  const buyinCaptureCoordinatorIndex = isolatedEntry.js.indexOf("buyin-capture-coordinator.js");
  const contentScriptIndex = isolatedEntry.js.indexOf("content-script.js");
  assert.ok(storeIndex >= 0 && storeIndex < contentScriptIndex);
  assert.ok(collectorIndex >= 0 && collectorIndex < contentScriptIndex);
  assert.ok(pageStateIndex >= 0 && pageStateIndex < contentScriptIndex);
  assert.ok(captureLabAdapterIndex >= 0 && captureLabAdapterIndex < contentScriptIndex);
  assert.ok(liveDashboardAdapterIndex >= 0 && liveDashboardAdapterIndex < contentScriptIndex);
  assert.ok(competitorMessageControllerIndex >= 0 && competitorMessageControllerIndex < contentScriptIndex);
  assert.ok(competitorCategoryAdapterIndex >= 0 && competitorCategoryAdapterIndex < contentScriptIndex);
  assert.ok(compassAdapterIndex >= 0 && compassAdapterIndex < contentScriptIndex);
  assert.ok(buyinCandidateAdapterIndex >= 0 && buyinCandidateAdapterIndex < contentScriptIndex);
  assert.ok(buyinSearchAdapterIndex >= 0 && buyinSearchAdapterIndex < contentScriptIndex);
  assert.ok(buyinProfileAdapterIndex >= 0 && buyinProfileAdapterIndex < contentScriptIndex);
  assert.ok(buyinCaptureCoordinatorIndex >= 0 && buyinCaptureCoordinatorIndex < contentScriptIndex);
});

test("直播评论 bridge 拦截评论接口并持久包装 fetch/XHR", () => {
  const bridge = read("live-comment-network-bridge.js");
  assert.match(bridge, /\/api\/anchor\/comment\/info/);
  assert.match(bridge, /persistWrappedMethod/);
  assert.match(bridge, /Object\.defineProperty/);
  assert.match(bridge, /comment_infos/);
  assert.match(bridge, /is_living/);
  assert.match(bridge, /data-live-comment-capture/);
  assert.match(bridge, /live-comment-capture-batch/);
  assert.match(bridge, /receivedAt/);
});

test("collector 监听事件并转发评论批次给 background", () => {
  const collector = read("live-comment-collector.js");
  assert.match(collector, /live-comment-capture-batch/);
  assert.match(collector, /data-live-comment-capture/);
  assert.match(collector, /LIVE_COMMENT_BATCH/);
  assert.match(collector, /chrome\.runtime\.sendMessage/);
});

test("background 引入 store 并分发评论采集消息", () => {
  const background = read("background.js");
  const controller = read("live-comment-controller.js");
  assert.match(background, /importScripts\("live-comment-store\.js"\)/);
  assert.match(background, /importScripts\("live-comment-controller\.js"\)/);
  assert.match(background, /backgroundMessageDispatcher\.registerMany/);
  for (const type of [
    "LIVE_COMMENT_BATCH",
    "LIVE_COMMENT_START",
    "LIVE_COMMENT_STOP",
    "LIVE_COMMENT_STATUS",
    "LIVE_COMMENT_EXPORT",
    "LIVE_COMMENT_CLEAR",
  ]) {
    assert.ok(background.includes(type), `background 缺少消息类型 ${type}`);
  }
  // STATUS 透出最新评论时间，供 popup 展示活性信号 (lastReceivedAt)
  assert.match(controller, /lastReceivedAt/);
  // 导出通过显式注入的下载器，文件名带时间戳 (export via injected downloadDataUrl)
  assert.match(controller, /downloadDataUrl/);
  assert.match(controller, /live-comments-/);
  assert.match(controller, /encodeURIComponent/);
});

test("popup 提供重设计后的直播评论采集卡片", () => {
  const popupHtml = read("popup.html");
  const popup = read("popup.js");
  assert.match(popupHtml, /直播评论采集/);
  for (const id of [
    "liveCommentStatusBadge",
    "liveCommentBanner",
    "liveCommentOpenButton",
    "liveCommentGuide",
    "liveCommentStatusRow",
    "liveCommentCount",
    "liveCommentMeta",
    "liveCommentLiveDot",
    "liveCommentPrimaryButton",
    "liveCommentExportMdButton",
    "liveCommentExportTxtButton",
    "liveCommentClearButton",
    "liveCommentFoot",
  ]) {
    assert.ok(popupHtml.includes(`id="${id}"`), `popup.html 缺少 #${id}`);
  }
  // 旧版 5 按钮行和旧状态行已移除 (old controls removed)
  for (const removed of [
    'id="liveCommentStartButton"',
    'id="liveCommentStopButton"',
    'id="liveCommentStatus"',
  ]) {
    assert.ok(!popupHtml.includes(removed), `popup.html 应已移除 ${removed}`);
  }
  assert.ok(!popup.includes("liveCommentStartButton"), "popup.js 应已移除 liveCommentStartButton");
  assert.ok(!popup.includes("liveCommentStopButton"), "popup.js 应已移除 liveCommentStopButton");
  // 新卡片结构样式（banner / guide / 活性信号 / 按钮分层）
  assert.match(popupHtml, /live-comment-banner/);
  assert.match(popupHtml, /live-comment-guide/);
  assert.match(popupHtml, /live-comment-primary/);
  assert.match(popupHtml, /live-comment-clear/);
  assert.match(popupHtml, /@keyframes livePulse/);
  // popup.js 新逻辑：页面检测、一键打开、主按钮切换、3s 自动刷新
  assert.match(popup, /refreshLiveCommentPageContext/);
  assert.match(popup, /chrome\.tabs\.create/);
  assert.match(popup, /liveCommentPrimaryButton/);
  assert.match(popup, /setInterval/);
  assert.match(popup, /LIVE_COMMENT_STATUS/);
  assert.match(popup, /LIVE_COMMENT_EXPORT/);
});
