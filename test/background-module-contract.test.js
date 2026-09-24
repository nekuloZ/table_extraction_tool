const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const extensionRoot = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const read = (name) => fs.readFileSync(path.join(extensionRoot, name), "utf8");

const BackgroundDispatcher = require(path.join(extensionRoot, "background-dispatcher.js"));
const CaptureJobQueue = require(path.join(extensionRoot, "capture-job-queue.js"));
const CaptureExecutionQueueController = require(path.join(
  extensionRoot,
  "capture-execution-queue-controller.js"
));
const CaptureExecutorController = require(path.join(
  extensionRoot,
  "capture-executor-controller.js"
));
const CaptureUploadController = require(path.join(extensionRoot, "capture-upload-controller.js"));
const CollectorTaskRunner = require(path.join(extensionRoot, "collector-task-runner.js"));
const CollectorPageCaptureController = require(path.join(
  extensionRoot,
  "collector-page-capture-controller.js"
));
const BrowserCaptureController = require(path.join(extensionRoot, "browser-capture-controller.js"));
const BrowserSessionContext = require(path.join(extensionRoot, "browser-session-context.js"));
const BrowserSessionController = require(path.join(extensionRoot, "browser-session-controller.js"));
const LiveDashboardConnectionController = require(path.join(
  extensionRoot,
  "live-dashboard-connection-controller.js"
));
const LiveDashboardBridgeController = require(path.join(
  extensionRoot,
  "live-dashboard-bridge-controller.js"
));
const LiveDashboardAutoSubmissionController = require(path.join(
  extensionRoot,
  "live-dashboard-auto-submission-controller.js"
));
const LiveDashboardSubmission = require(path.join(extensionRoot, "live-dashboard-submission.js"));
const CapturePageController = require(path.join(extensionRoot, "capture-page-controller.js"));
const CaptureLabSchedulerController = require(path.join(
  extensionRoot,
  "capture-lab-scheduler-controller.js"
));
const CaptureTabLocator = require(path.join(extensionRoot, "capture-tab-locator.js"));
const CaptureImageMaintenanceController = require(path.join(
  extensionRoot,
  "capture-image-maintenance-controller.js"
));
const CompetitorCollectionController = require(path.join(
  extensionRoot,
  "competitor-collection-controller.js"
));
const LiveCommentStore = require(path.join(extensionRoot, "live-comment-store.js"));
const LiveCommentController = require(path.join(extensionRoot, "live-comment-controller.js"));

function invokeDispatcher(dispatcher, message, fallback) {
  return new Promise((resolve) => {
    const keepAlive = dispatcher.handle(message, {}, resolve, fallback);
    assert.equal(keepAlive, true);
  });
}

test("后台 dispatcher 只允许显式注册，并保留旧路由 fallback", async () => {
  const dispatcher = BackgroundDispatcher.create({
    onError: (error) => ({ ok: false, error: error.message }),
  });
  dispatcher.register("PING", async (message) => ({ ok: true, payload: message.payload }));

  assert.equal(dispatcher.has("PING"), true);
  assert.deepEqual(dispatcher.messageTypes(), ["PING"]);
  assert.deepEqual(await invokeDispatcher(dispatcher, { type: "PING", payload: 7 }), {
    ok: true,
    payload: 7,
  });

  assert.deepEqual(
    await invokeDispatcher(dispatcher, { type: "LEGACY" }, (_message, _sender, sendResponse) => {
      sendResponse({ ok: true, legacy: true });
      return true;
    }),
    { ok: true, legacy: true }
  );
  assert.throws(() => dispatcher.register("PING", () => ({})), /已注册/);
});

test("通用采集队列串行执行，并让截图读取当前执行器范围", async () => {
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let id = 0;
  const queue = CaptureJobQueue.create({
    idFactory: () => `queue-${++id}`,
    now: () => new Date("2026-08-09T00:00:00.000Z"),
  });
  const order = [];
  const first = queue.enqueue(
    "first",
    async () => {
      order.push("first:start");
      await firstGate;
      order.push("first:end");
      return "one";
    },
    { executorInstanceId: "executor-1", roomName: "直播间 A", accountName: "账号 A" }
  );
  const second = queue.enqueue("second", async () => {
    order.push("second");
    return "two";
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(queue.screenshotScope({ executorInstanceId: "executor-1" }), {
    roomName: "直播间 A",
    accountName: "账号 A",
  });
  assert.equal(queue.isInternalScreenshotRequest({ executorInstanceId: "executor-1" }), true);
  assert.equal(queue.state().pending, 2);

  releaseFirst();
  assert.deepEqual(await Promise.all([first, second]), ["one", "two"]);
  assert.deepEqual(order, ["first:start", "first:end", "second"]);
  assert.deepEqual(queue.state(), { running: false, pending: 0, active: null });
});

test("采集执行队列为截图保留执行器范围与活跃步骤", async () => {
  const captures = [];
  let releaseCapture;
  const captureGate = new Promise((resolve) => {
    releaseCapture = resolve;
  });
  const controller = CaptureExecutionQueueController.create({
    CaptureJobQueue,
    captureProfile: () => ({ label: "千川大屏" }),
    captureScreenshotToLocal: async (_sender, input) => {
      captures.push(input);
      await captureGate;
      return { saved: true };
    },
    now: () => new Date("2026-08-09T01:02:03.000Z"),
  });

  const capture = controller.captureScreenshotWithQueue({}, {
    executorInstanceId: "executor-1",
    profileId: "qianchuan_dashboard",
    roomName: "直播间 A",
    accountName: "账号 A",
  });
  await new Promise((resolve) => setImmediate(resolve));
  controller.setActiveCaptureExecutorStep(
    {
      id: "executor-1",
      profileId: "qianchuan_dashboard",
      roomName: "直播间 A",
      accountName: "账号 A",
    },
    0,
    1,
    "manual"
  );
  assert.deepEqual(controller.captureScreenshotScope({ executorInstanceId: "executor-1" }), {
    roomName: "直播间 A",
    accountName: "账号 A",
  });
  releaseCapture();
  assert.equal((await capture).saved, true);
  assert.equal(captures.length, 1);
  assert.deepEqual(controller.captureExecutorQueueState(), {
    running: false,
    pending: 0,
    active: null,
  });
});

test("浏览器采集控制器在 CDP 截图后始终释放 debugger", async () => {
  const events = [];
  const controller = BrowserCaptureController.create({
    chrome: {
      runtime: { lastError: null },
      debugger: {
        attach: (target, version, callback) => {
          events.push(["attach", target.tabId, version]);
          callback();
        },
        detach: (target, callback) => {
          events.push(["detach", target.tabId]);
          callback();
        },
        sendCommand: (target, method, _params, callback) => {
          events.push(["command", target.tabId, method]);
          callback(method === "Page.captureScreenshot" ? { data: "image" } : {});
        },
      },
    },
  });

  assert.equal(await controller.captureTabWithDebugger(8), "data:image/png;base64,image");
  assert.deepEqual(events, [
    ["attach", 8, "1.3"],
    ["command", 8, "Page.enable"],
    ["command", 8, "Page.captureScreenshot"],
    ["detach", 8],
  ]);
});

test("直播大屏按绑定 URL 定位，不探测直播间与账号名称", async () => {
  const controller = CaptureTabLocator.create({
    captureProfile: () => ({
      id: "compass_live_dashboard",
      isValidUrl: () => true,
      sameTargetUrl: (left, right) => left === right,
      tabUrlPatterns: ["https://compass.jinritemai.com/screen/live/talent*"],
    }),
    chrome: { tabs: {} },
    defaultCaptureProfileId: "compass_live_dashboard",
    normalizeFollowMode: () => "auto",
    queryTabs: async () => [
      { id: 1, url: "https://compass.jinritemai.com/screen/live/talent?a=1" },
      { id: 2, url: "https://compass.jinritemai.com/screen/live/talent?a=2" },
    ],
    sendTabMessage: async () => { throw new Error("大屏定位不应探测名称"); },
    withTimeout: async (promise) => promise,
  });

  const resolved = await controller.resolveCaptureLabTab({
    profileId: "compass_live_dashboard",
    followMode: "auto",
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?a=2",
  });

  assert.equal(resolved.tab.id, 2);
  assert.equal(resolved.matchMode, "bound-page-url");
});

test("截图维护保留每个采集范围的最新文件并清理同范围过期文件", async () => {
  const now = Date.now();
  const storage = {
    captureImageCleanupSettings: { enabled: true, retentionDays: 3 },
    captureDownloadRegistry: [
      { downloadId: 1, capturedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(), profileId: "a" },
      { downloadId: 2, capturedAt: new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString(), profileId: "a" },
      { downloadId: 3, capturedAt: new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString(), profileId: "b" },
    ],
  };
  const removed = [];
  const controller = CaptureImageMaintenanceController.create({
    captureDownloadRegistryKey: "captureDownloadRegistry",
    chrome: {
      runtime: { lastError: null },
      storage: {
        local: {
          get: async (keys) => Object.fromEntries(keys.map((key) => [key, storage[key]])),
          set: async (value) => Object.assign(storage, value),
        },
      },
      downloads: {
        removeFile: (id, callback) => {
          removed.push(id);
          callback();
        },
      },
    },
    defaultImageRetentionDays: 7,
    imageCleanupSettingsKey: "captureImageCleanupSettings",
    imageRetentionOptions: new Set([3, 7, 30]),
  });

  const result = await controller.runImageCleanup({ force: true });
  assert.equal(result.removed, 1);
  assert.deepEqual(removed, [2]);
  assert.deepEqual(storage.captureDownloadRegistry.map((item) => item.downloadId).sort(), [1, 3]);
});

test("采集执行器复用已领取任务，并在回报后清除本机任务", async () => {
  const storage = {
    captureExecutor: { id: "executor-1", secret: "secret-1" },
  };
  const requests = [];
  const controller = CaptureExecutorController.create({
    activeTaskKey: "activeCaptureTask",
    chrome: {
      storage: {
        local: {
          get: async (keys) => Object.fromEntries(keys.map((key) => [key, storage[key]])),
          remove: async (keys) => keys.forEach((key) => delete storage[key]),
          set: async (value) => Object.assign(storage, value),
        },
        sync: { set: async () => {} },
      },
    },
    executorKey: "captureExecutor",
    normalizeBaseUrl: (value) => value,
    resolveBrowserSessionWorkstation: async () => ({ id: "fixture-device", credential: "fixture-device-proof" }),
    requestJson: async (path, request) => {
      requests.push({ path, request });
      if (path.endsWith("/claim")) return { id: "task-1" };
      return { accepted: true };
    },
  });

  assert.deepEqual(await controller.claimTask({ pageUrl: "https://example.test" }), { id: "task-1" });
  assert.deepEqual(await controller.claimTask(), { id: "task-1" });
  assert.equal(requests.filter(({ path }) => path.endsWith("/claim")).length, 1);

  assert.deepEqual(await controller.uploadTask({ taskId: "task-1", payload: { rows: [] } }), {
    accepted: true,
  });
  assert.equal(storage.activeCaptureTask, undefined);
  assert.equal(requests.at(-1).path, "/api/capture/tasks/task-1/upload");
  assert.equal(requests.filter(({ path }) => path.endsWith("/heartbeat")).length, 1);
  assert.ok(requests.every(({ request }) =>
    request.body.deviceId === "fixture-device" && request.body.deviceCredential === "fixture-device-proof"));
});

test("千川素材采集上传保留范围、JSON 载荷和成功记录", async () => {
  class FormDataStub {
    entries = [];

    append(name, value, filename) {
      this.entries.push({ name, value, filename });
    }
  }

  const uploads = [];
  const attempts = [];
  const controller = CaptureUploadController.create({
    resolveBrowserSessionWorkstation: async () => ({ id: "fixture-device", credential: "fixture-proof" }),
    resolveUploadScope: async () => ({ accountId: 7 }),
    Blob,
    FormData: FormDataStub,
    atob,
    browserExtensionVersion: () => "0.2.19",
    captureProfile: () => ({ label: "千川大屏" }),
    now: () => new Date("2026-08-09T01:02:03.000Z"),
    recordUploadAttempt: async (attempt) => attempts.push(attempt),
    requestFormData: async () => {
      throw new Error("千川素材采集不应走 multipart 上传");
    },
    requestJson: async (path, request) => {
      uploads.push({ path, request });
      return { accepted: true };
    },
  });

  assert.deepEqual(
    await controller.uploadFormalCapture({
      profileId: "qianchuan_material",
      roomName: "直播间 A",
      accountName: "账号 A",
      pageTitle: "千川素材",
      imageDataUrl: "data:image/png;base64,aQ==",
    }),
    { accepted: true }
  );
  assert.equal(uploads[0].path, "/api/qianchuan-materials/import");
  assert.equal(uploads[0].request.method, "POST");
  assert.equal(uploads[0].request.headers["x-collector-device-credential"], "fixture-proof");
  assert.equal(uploads[0].request.body.accountId, 7);
  assert.ok(!JSON.stringify(uploads[0].request.body).includes("fixture-proof"));
  const payload = uploads[0].request.body;
  assert.equal(payload.imageDataUrl, "[uploaded-with-multipart-image]");
  assert.equal(payload.roomName, "直播间 A");
  assert.equal(attempts[0].status, "succeeded");

  await assert.rejects(
    controller.uploadFormalCapture({
      profileId: "qianchuan_dashboard",
      roomName: "直播间 A",
      accountName: "账号 A",
    }),
    /未知采集 profile：qianchuan_dashboard/
  );
});

test("同行任务 runner 只接收当前独立容器的来源，并识别终端 bootstrap URL", () => {
  const runner = CollectorTaskRunner.create({
    BrowserSessionContext,
    collectorSourceTypes: new Set(["buyin", "compass"]),
  });

  assert.equal(
    runner.collectorSourceTypeForUrl("https://buyin.jinritemai.com/dashboard/servicehall/daren-square"),
    "buyin"
  );
  assert.deepEqual(
    runner.collectorConnectionFromRow(
      {
        connectionId: 3,
        sourceType: "buyin",
        roomName: "直播间 A",
        accountName: "账号 A",
        containerId: "container-1",
      },
      { containerId: "container-1" }
    ),
    {
      connectionId: 3,
      sourceType: "buyin",
      roomName: "直播间 A",
      accountName: "账号 A",
      containerId: "container-1",
    }
  );
  assert.equal(
    runner.collectorConnectionFromRow(
      { sourceType: "buyin", roomName: "直播间 A", accountName: "账号 A", containerId: "other" },
      { containerId: "container-1" }
    ),
    null
  );
  assert.deepEqual(
    runner.terminalSessionBootstrapPayloadFromUrl(
      "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?__jarvis_terminal_session=1&__jarvis_container_id=container-1"
    ),
    { containerId: "container-1" }
  );
});

test("同行页面执行器将 Buyin 空搜索明确投影为 no_data", async () => {
  const injectedFiles = [];
  const controller = CollectorPageCaptureController.create({
    buyinIdentityMainBridgeFile: "buyin-identity-main-bridge.js",
    chrome: {
      scripting: {
        executeScript: async (input) => injectedFiles.push(input.files[0]),
      },
      tabs: {},
    },
    collectorTaskCaptureMessage: "COLLECTOR_TASK_CAPTURE",
    collectorTaskPingMessage: "COLLECTOR_TASK_PING",
    isReceiverMissingError: () => false,
    sendTabMessage: async (_tabId, message) => {
      if (message.type === "COLLECTOR_TASK_PING") return { ok: true };
      return {
        ok: true,
        data: {
          capturedAt: "2026-08-09T01:00:00.000Z",
          pageUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
          capture: { kind: "search_empty", payload: { message: "没有搜索结果" } },
        },
      };
    },
  });

  const outcome = await controller.captureCollectorTaskForTab(
    { id: 7, url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square" },
    { target: { douyinAccountId: "61488535860", targetKind: "creator" } },
    "buyin"
  );

  assert.deepEqual(injectedFiles, ["buyin-identity-main-bridge.js"]);
  assert.equal(outcome.noDataSnapshot.snapshotState, "no_data");
  assert.equal(outcome.noDataSnapshot.target.douyinAccountId, "61488535860");
  assert.equal(outcome.noDataSnapshot.noDataReason, "没有搜索结果");
  assert.equal(outcome.evidenceSnapshot.pageRoute, "buyin");
});

test("同行会话任务在同一 tab 串行领取，并保持完成回报形状", async () => {
  let releaseCapture;
  const captureGate = new Promise((resolve) => {
    releaseCapture = resolve;
  });
  const completed = [];
  const runner = CollectorTaskRunner.create({
    BrowserSessionContext,
    TerminalSessionPageEvidence: { classify: () => ({ evidence: "ready_page" }) },
    captureCollectorTaskForTab: async () => {
      await captureGate;
      return { resultSnapshot: { records: [{ uid: "creator-1" }] }, evidenceSnapshot: { pageRoute: "buyin" } };
    },
    chrome: {
      runtime: { getManifest: () => ({ version: "0.2.19" }) },
      tabs: { query: async () => [], get: async id => ({ id,
        url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square", status: "complete" }) },
    },
    collectorProtocolVersion: 3,
    collectorSourceTypes: new Set(["buyin", "compass"]),
    getBrowserSessionContext: async () => ({ mode: "isolated", containerId: "container-1" }),
    getBrowserSessionLauncherClient: () => ({
      async takeNextCollectionSessionValidation() {
        return null;
      },
      async takeNextIdentityLookupTask() {
        return null;
      },
      async takeNextCollectionTask() {
        return { id: 42, target: { sourceType: "buyin" } };
      },
      async completeCollectionTask(payload) {
        completed.push(payload);
      },
    }),
  });

  const first = runner.runCollectionSessionTaskForTab({
    id: 9,
    url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    await runner.runCollectionSessionTaskForTab({
      id: 9,
      url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
    }),
    null
  );
  releaseCapture();
  assert.deepEqual(await first, { id: 42, target: { sourceType: "buyin" } });
  assert.deepEqual(completed, [
    {
      runId: 42,
      resultSnapshot: { records: [{ uid: "creator-1" }] },
      evidenceSnapshot: { pageRoute: "buyin" },
    },
  ]);
});

test("同行会话任务将罗盘点击失败的顶层证据回传给终端", async () => {
  const failed = [];
  const evidenceSnapshot = {
    pageRoute: "compass",
    pageUrl: "https://compass.jinritemai.com/shop/market/rank-talent",
    clickEvidence: { phase: "delivered", targetMatched: true, trusted: false, eventTypes: ["mousedown"] },
  };
  const failureEvidenceSnapshot = { attemptStage: "capture" };
  const runner = CollectorTaskRunner.create({
    BrowserSessionContext,
    TerminalSessionPageEvidence: { classify: () => ({ evidence: "ready_page" }) },
    captureCollectorTaskForTab: async () => ({
      failure: {
        status: "failed",
        errorCode: "COMPASS_DETAIL_CLICK_NOT_DELIVERED",
        errorMessage: "罗盘未确认收到可信的“查看详情”点击",
        evidenceSnapshot: failureEvidenceSnapshot,
      },
      evidenceSnapshot,
    }),
    chrome: {
      runtime: { getManifest: () => ({ version: "0.2.54" }) },
      tabs: { query: async () => [], get: async id => ({ id,
        url: "https://compass.jinritemai.com/shop/market/rank-talent", status: "complete" }) },
    },
    collectorProtocolVersion: 3,
    collectorSourceTypes: new Set(["buyin", "compass"]),
    getBrowserSessionContext: async () => ({ mode: "isolated", containerId: "container-1" }),
    getBrowserSessionLauncherClient: () => ({
      async takeNextCollectionSessionValidation() {
        return null;
      },
      async takeNextIdentityLookupTask() {
        return null;
      },
      async takeNextCollectionTask() {
        return { id: 43, target: { sourceType: "compass" } };
      },
      async failCollectionTask(payload) {
        failed.push(payload);
      },
    }),
  });

  await runner.runCollectionSessionTaskForTab({
    id: 10,
    url: "https://compass.jinritemai.com/shop/market/rank-talent",
  });

  assert.deepEqual(failed, [
    {
      runId: 43,
      status: "failed",
      errorCode: "COMPASS_DETAIL_CLICK_NOT_DELIVERED",
      errorMessage: "罗盘未确认收到可信的“查看详情”点击",
      evidenceSnapshot: { ...evidenceSnapshot, ...failureEvidenceSnapshot },
    },
  ]);
});

test("浏览器会话 controller 负责本机上下文、设备登记和配对 URL", async () => {
  const local = {};
  const alarms = [];
  const registrations = [];
  const controller = BrowserSessionController.create({
    BrowserSessionContext,
    BrowserSessionLauncherClient: {
      createBrowserSessionAgentClient: () => ({
        async getWorkstationIdentity() {
          return { id: "workstation-1", label: "测试电脑", credential: "credential-1" };
        },
      }),
    },
    browserExtensionVersion: () => "0.2.19",
    browserSessionContextKey: "context",
    browserSessionDeviceStatusKey: "deviceStatus",
    browserSessionHeartbeatAlarmName: "heartbeat",
    browserSessionHeartbeatPeriodMinutes: 1,
    chrome: {
      alarms: {
        async clear(name) {
          alarms.push(["clear", name]);
        },
        async create(name, options) {
          alarms.push(["create", name, options]);
        },
      },
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(keys.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    competitorCollectionStartUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
    createBrowserSessionId: () => "installation-1",
    requestBrowserSessionJson: async (path, options) => {
      registrations.push({ path, options });
      return { device: { id: "workstation-1" } };
    },
  });

  const registered = await controller.registerBrowserSessionInstallation();
  assert.equal(registered.installationId, "installation-1");
  assert.equal(registered.workstationId, "workstation-1");
  assert.equal(local.context.deviceCredential, "credential-1");
  assert.equal(registrations[0].path, "/api/browser-sessions/register");
  assert.equal(registrations[0].options.body.installation.extensionVersion, "0.2.19");
  assert.deepEqual(alarms, [
    ["clear", "heartbeat"],
    ["create", "heartbeat", { periodInMinutes: 1 }],
  ]);
  assert.deepEqual(
    controller.browserSessionPairingPayloadFromUrl(
      "http://127.0.0.1:27890/browser-session-pair?__jarvis_container_id=container-1&__jarvis_pairing_code=code-1&__jarvis_platform=buyin"
    ),
    { containerId: "container-1", code: "code-1", site: "buyin" }
  );
});

test("直播大屏连接 controller 在容器内认领连接并申请采集租约", async () => {
  const calls = [];
  const deviceStates = [];
  const controller = LiveDashboardConnectionController.create({
    BrowserSessionContext,
    getBrowserSessionDeviceStatus: async () => ({ device: { id: "workstation-1" } }),
    getBrowserSessionLauncherClient: () => ({}),
    isLiveDashboardRuntimePage: () => false,
    normalizeLiveDashboardDataSource: (source = {}) => ({
      id: source.id || "source-1",
      sourceType: source.sourceType,
      roomName: source.roomName,
      accountName: source.accountName,
      sessionContainerId: source.sessionContainerId || source.containerId || "",
      bindingStatus: source.bindingStatus || "bound",
      sessionContainer: source.container || {},
      pageUrl: source.pageUrl || "",
    }),
    registerBrowserSessionInstallation: async () => ({
      installationId: "installation-1",
      containerId: "container-1",
      label: "账号 A",
      mode: "isolated",
      deviceCredential: "credential-1",
    }),
    requestJson: async (path, options) => {
      calls.push({ path, options });
      return path.endsWith("/lease") ? { leaseId: "lease-1" } : { connectionId: 9 };
    },
    saveBrowserSessionDeviceStatus: async (state) => deviceStates.push(state),
    updateCurrentBrowserSessionBindingIntent: async () => null,
  });

  const result = await controller.claimLiveDashboardConnection({
    sourceType: "compass",
    roomName: "直播间 A",
    accountName: "账号 A",
    reservationToken: "reservation-1",
    reservationRequired: true,
  });

  assert.equal(result.captureContext.containerId, "container-1");
  assert.deepEqual(calls.map((item) => item.path), [
    "/api/browser-sessions/connections",
    "/api/browser-sessions/connections/lease",
  ]);
  assert.equal(calls[0].options.body.reservationToken, "reservation-1");
  assert.equal(calls[0].options.body.reservationRequired, true);
  assert.deepEqual(deviceStates, [
    { status: "claimed", device: { id: "workstation-1" }, error: null },
  ]);
  assert.equal(
    controller.browserSessionErrorMessage(new Error("当前浏览器容器不属于此连接")),
    "当前浏览器容器不属于此连接，请打开已分配浏览器。"
  );
});

test("直播大屏桥接 controller 只保存已匹配连接的快照，并限制本机状态数量", async () => {
  const local = {};
  const controller = LiveDashboardBridgeController.create({
    bridgeStateKey: "bridgeStates",
    bridgeUploadIntervalMs: 30 * 1000,
    captureProfile: () => ({ sameTargetUrl: () => true }),
    chrome: {
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(keys.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    getCaptureLabExecutors: async () => [],
    normalizeCaptureLabExecutor: (executor) => executor,
    saveCaptureLabExecutors: async () => {},
    uploadLabRun: async () => {
      throw new Error("未匹配页面不应上传");
    },
  });

  const unmatched = await controller.syncLiveDashboardBridgeState(
    {
      source: "compass_live_dashboard",
      context: { liveRoomId: "room-1" },
      page: { url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-1" },
    },
    { tab: { id: 7 } }
  );
  assert.equal(unmatched.matchStatus, "page_unmatched");
  assert.deepEqual(local.bridgeStates || {}, {});

  for (let index = 0; index < 21; index += 1) {
    await controller.saveLiveDashboardBridgeState(`state-${index}`, {
      lastSeenAt: `2026-08-09T00:00:${String(index).padStart(2, "0")}.000Z`,
    });
  }
  assert.equal(Object.keys(local.bridgeStates).length, 20);
  assert.equal(Object.hasOwn(local.bridgeStates, "state-0"), false);
  assert.equal(Object.hasOwn(local.bridgeStates, "state-20"), true);
});

test("直播大屏自动提交 controller 持久化每个账号的延迟策略", async () => {
  const local = {};
  const executor = {
    id: "dashboard-1",
    profileId: "compass_live_dashboard",
    roomName: "直播间 A",
    accountName: "账号 A",
  };
  const controller = LiveDashboardAutoSubmissionController.create({
    chrome: {
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(keys.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    LiveDashboardSubmission,
    autoFollowProfileIds: new Set(["compass_live_dashboard"]),
    autoUploadPoliciesKey: "policies",
    autoUploadSchemaVersion: 1,
    autoUploadRecordsKey: "records",
    autoUploadRecordsSchemaVersion: 2,
    submissionsKey: "submissions",
    submissionAttemptsKey: "attempts",
    finalizeLastRunKey: "finalizeRun",
    finalizeAlarmName: "finalize",
    finalizePeriodMinutes: 1,
    getCaptureLabExecutors: async () => [executor],
    listRecentDataSheetsForScope: async () => ({ sheets: [] }),
    getLiveDashboardBridgeStates: async () => ({}),
    findLiveDashboardState: () => null,
    captureExecutorQueueState: () => ({}),
  });

  const saved = await controller.saveLiveDashboardAutoUploadPolicy({
    executorInstanceId: executor.id,
    delayMinutes: 5,
  });
  assert.equal(saved.delayMinutes, 5);
  assert.equal(saved.source, "saved");
  assert.equal(local.policies.schemaVersion, 1);
  assert.equal(Object.keys(local.policies.policies).length, 1);
  await assert.rejects(
    () => controller.saveLiveDashboardAutoUploadPolicy({ executorInstanceId: executor.id, delayMinutes: 16 }),
    { code: "auto_upload_invalid_delay" }
  );
});

test("手动释放后的自动采集暂停只作用于当前账号会话，并可恢复", async () => {
  const local = {};
  const executors = ["container-a", "container-b"].map((containerId) => ({
    id: `dashboard-${containerId}`,
    profileId: "compass_live_dashboard",
    roomName: "直播间 A",
    accountName: "账号 A",
    accountId: 41,
    connectionId: 9,
    containerId,
  }));
  const controller = LiveDashboardAutoSubmissionController.create({
    chrome: { storage: { local: {
      async get(keys) { return Object.fromEntries(keys.map((key) => [key, local[key]])); },
      async set(values) { Object.assign(local, values); },
    } } },
    LiveDashboardSubmission,
    autoFollowProfileIds: new Set(["compass_live_dashboard"]),
    autoUploadPoliciesKey: "policies",
    autoUploadSchemaVersion: 1,
    autoUploadRecordsKey: "records",
    autoUploadRecordsSchemaVersion: 2,
    submissionsKey: "submissions",
    submissionAttemptsKey: "attempts",
    getCaptureLabExecutors: async () => executors,
    listRecentDataSheetsForScope: async () => ({ sheets: [] }),
    getLiveDashboardBridgeStates: async () => ({}),
    findLiveDashboardState: () => null,
    captureExecutorQueueState: () => ({}),
  });
  await controller.setLiveDashboardCapturePaused(executors[0], true);
  assert.equal((await controller.getLiveDashboardSubmissionStatus({ executorInstanceId: executors[0].id })).autoUpload.policy.paused, true);
  assert.notEqual((await controller.getLiveDashboardSubmissionStatus({ executorInstanceId: executors[1].id })).autoUpload.policy.paused, true);
  await controller.setLiveDashboardCapturePaused(executors[0], false);
  assert.notEqual((await controller.getLiveDashboardSubmissionStatus({ executorInstanceId: executors[0].id })).autoUpload.policy.paused, true);
});

test("直播大屏目标解析网络错误时保留完整采集并等待重试，不回退到旧上传链路", async () => {
  const local = {};
  const requests = [];
  const now = new Date().toISOString();
  const executor = {
    id: "dashboard-legacy-fallback",
    profileId: "compass_live_dashboard",
    roomName: "直播间 A",
    accountName: "账号 A",
  };
  const sheet = {
    id: 71,
    scheduleEntryId: 801,
    businessDate: "2026-09-01",
    roomName: "直播间 A",
    accountName: "账号 A",
    startMinute: 0,
    endMinute: 60,
  };
  const controller = LiveDashboardAutoSubmissionController.create({
    chrome: {
      storage: {
        local: {
          async get(keys) {
            const requested = Array.isArray(keys) ? keys : [keys];
            return Object.fromEntries(requested.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    LiveDashboardSubmission,
    autoFollowProfileIds: new Set(["compass_live_dashboard"]),
    autoUploadPoliciesKey: "policies",
    autoUploadSchemaVersion: 1,
    autoUploadRecordsKey: "records",
    autoUploadRecordsSchemaVersion: 2,
    submissionsKey: "submissions",
    submissionAttemptsKey: "attempts",
    finalizeLastRunKey: "finalizeRun",
    getCaptureLabExecutors: async () => [executor],
    listRecentDataSheetsForScope: async () => ({ sheets: [sheet] }),
    pluginSheetAccess: { async uploadHeaders() { return { "x-collector-device-id": "fixture-device", "x-collector-device-credential": "fixture-proof" }; }, async sheet() {
      requests.push({ path: "/api/plugin-sheet-access/sheet" });
      return sheet;
    } },
    getLiveDashboardBridgeStates: async () => ({}),
    findLiveDashboardState: () => ({
      lastSeenAt: now,
      snapshot: {
        capturedAt: now,
        context: { liveRoomId: "room-1" },
        metrics: { liveRevenue: { value: 100 } },
      },
    }),
    getLiveDashboardDataSources: async () => [{
      sourceType: "compass",
      roomName: executor.roomName,
      accountName: executor.accountName,
    }],
    liveDashboardSourceTypeForProfile: () => "compass",
    claimLiveDashboardConnection: async () => ({
      captureContext: { accountId: 41, connectionId: 9 },
    }),
    classifyBrowserSessionError: () => "unknown",
    browserSessionErrorMessage: (error) => error.message,
    browserExtensionVersion: () => "0.2.44",
    requestJson: async (path, options = {}) => {
      requests.push({ path, options });
      if (path === "/api/live-data-sheets/71") return sheet;
      if (path === "/api/live-data-sheets/plugin-targets/resolve") {
        throw new TypeError("Failed to fetch");
      }
      if (path.startsWith("/api/live-data-sheets/input-submission-targets")) {
        return {
          targets: [{
            sheetId: sheet.id,
            token: "legacy-token",
            submissionKey: "legacy-submission",
            inputSchemaVersion: 1,
          }],
        };
      }
      if (path === "/api/live-data-sheets/input-submissions") {
        return { sheet: { id: sheet.id, status: "completed" } };
      }
      throw new Error(`unexpected request: ${path}`);
    },
  });

  await assert.rejects(
    () => controller.submitCurrentLiveDashboard({
      executorInstanceId: executor.id,
      dataSheetId: sheet.id,
    }),
    /Failed to fetch/
  );

  assert.deepEqual(requests.map((request) => request.path), [
    "/api/plugin-sheet-access/sheet",
    "/api/live-data-sheets/plugin-targets/resolve",
  ]);
  const saved = Object.values(local.submissions || {});
  assert.equal(saved.length, 1);
  assert.equal(saved[0].status, "failed");
  assert.equal(saved[0].captureStatus, "retry_pending");
  assert.ok(saved[0].captureId);
  assert.equal(saved[0].captureEnvelope.basePatch.liveRevenue.value, 100);
  assert.equal(saved[0].captureEnvelope.sourceMetadata.captureContext.accountId, 41);
});


test("手动提交成功会把同一数据单的自动失败标记为已手动恢复", async () => {
  const local = {
    records: {
      schemaVersion: 2,
      records: {
        "auto:dashboard-manual-recovery:sheet:71": {
          phase: "failed",
          failureNode: "resolve_account_target",
          errorMessage: "预定上传的数据单已不在当前账号可用范围，请刷新后重试",
          updatedAt: "2026-09-01T08:01:55.260Z",
        },
      },
    },
  };
  const now = new Date().toISOString();
  const executor = {
    id: "dashboard-manual-recovery",
    profileId: "compass_live_dashboard",
    roomName: "直播间 A",
    accountName: "账号 A",
    accountId: 41,
  };
  const sheet = {
    id: 71,
    revision: 3,
    scheduleEntryId: 801,
    businessDate: "2026-09-01",
    roomName: "直播间 A",
    accountName: "账号 A",
    accountId: 41,
    startMinute: 0,
    endMinute: 60,
  };
  const controller = LiveDashboardAutoSubmissionController.create({
    chrome: {
      storage: {
        local: {
          async get(keys) {
            const requested = Array.isArray(keys) ? keys : [keys];
            return Object.fromEntries(requested.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    LiveDashboardSubmission,
    autoFollowProfileIds: new Set(["compass_live_dashboard"]),
    autoUploadPoliciesKey: "policies",
    autoUploadSchemaVersion: 1,
    autoUploadRecordsKey: "records",
    autoUploadRecordsSchemaVersion: 2,
    submissionsKey: "submissions",
    submissionAttemptsKey: "attempts",
    finalizeLastRunKey: "finalizeRun",
    getCaptureLabExecutors: async () => [executor],
    listRecentDataSheetsForScope: async () => ({ sheets: [sheet] }),
    getLiveDashboardBridgeStates: async () => ({}),
    findLiveDashboardState: () => ({
      lastSeenAt: now,
      snapshot: {
        capturedAt: now,
        context: { liveRoomId: "room-1" },
        metrics: { liveRevenue: { value: 100 } },
      },
    }),
    captureExecutorQueueState: () => ({}),
    pluginSheetAccess: { async uploadHeaders() { return { "x-collector-device-id": "fixture-device", "x-collector-device-credential": "fixture-proof" }; }, async sheet() { return sheet; } },
    getLiveDashboardDataSources: async () => [{
      sourceType: "compass",
      roomName: executor.roomName,
      accountName: executor.accountName,
      accountId: executor.accountId,
    }],
    liveDashboardSourceTypeForProfile: () => "compass",
    claimLiveDashboardConnection: async () => ({
      captureContext: { accountId: 41, connectionId: 9, installationId: "install-a" },
    }),
    classifyBrowserSessionError: () => "unknown",
    browserSessionErrorMessage: (error) => error.message,
    browserExtensionVersion: () => "0.2.54",
    requestJson: async (path, options = {}) => {
      if (path === "/api/live-data-sheets/plugin-targets/resolve") {
        // 即使采集时间自动匹配到另一个场次，也必须服从人工选择的 71。
        return { status: "auto_targeted", target: { sheetId: 99 }, rollout: { enabled: true } };
      }
      if (path === "/api/live-data-sheets/plugin-targets/manual-select") {
        assert.equal(options.body.sheetId, 71);
        return {
          target: {
            sheetId: 71,
            revision: 3,
            selectionToken: "selection-token",
            operationToken: "operation-token",
            submissionKey: "manual-recovery",
            inputSchemaVersion: "live-v1",
            matchBasis: "schedule_projection",
          },
        };
      }
      if (path === "/api/live-data-sheets/input-submissions") {
        assert.equal(options.body.operationToken, "operation-token");
        return { sheet: { id: 71, status: "completed" } };
      }
      if (path === "/api/live-data-sheets/plugin-targets/smoke") return {};
      throw new Error(`unexpected request: ${path}`);
    },
  });

  const result = await controller.submitCurrentLiveDashboard({
    executorInstanceId: executor.id,
    dataSheetId: sheet.id,
  });

  assert.equal(result.status, "submitted");
  const recovered = local.records.records["auto:dashboard-manual-recovery:sheet:71"];
  assert.equal(recovered?.phase, "recovered_manually");
  assert.equal(recovered?.recoveryMode, "manual");
  assert.equal(recovered?.recoveredFrom?.failureNode, "resolve_account_target");
});
test("页面采集 controller 不把数据大屏误走截图采集", async () => {
  const controller = CapturePageController.create({
    autoFollowProfileIds: new Set(["compass_live_dashboard"]),
    getCaptureLabExecutors: async () => [
      {
        id: "dashboard-1",
        profileId: "compass_live_dashboard",
      },
    ],
  });

  assert.deepEqual(await controller.runCaptureLabExecutorOnce({ instanceId: "dashboard-1" }), {
    ok: false,
    error: "数据大屏不再走截图采集，请在页面抽屉提交本场结构化数据。",
  });
});

test("采集执行器调度 controller 迁移旧配置并写入规范化执行器", async () => {
  const local = {
    legacyConfig: {
      pageUrl: "https://qianchuan.jinritemai.com/uni-prom/detail?id=1",
      profileId: "qianchuan_material",
      roomName: "直播间 A",
      accountName: "账号 A",
    },
  };
  const profile = {
    id: "qianchuan_material",
    label: "千川素材页",
    defaultTabs: ["live_room"],
    sameTargetUrl: (left, right) => left === right,
  };
  const controller = CaptureLabSchedulerController.create({
    chrome: {
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(keys.map((key) => [key, local[key]]));
          },
          async set(values) {
            Object.assign(local, values);
          },
        },
      },
    },
    autoFollowProfileIds: new Set(),
    captureLabConfigKey: "legacyConfig",
    captureLabExecutorsKey: "executors",
    captureProfile: () => profile,
    defaultCaptureIntervalMs: 30 * 60 * 1000,
    defaultCaptureScheduleMinute: 30,
    defaultCaptureScheduleMode: "half_hourly",
  });

  const executors = await controller.getCaptureLabExecutors();
  assert.equal(executors.length, 1);
  assert.equal(executors[0].id, "legacy_default");
  assert.equal(executors[0].scheduleMode, "half_hourly");
  assert.equal(local.executors.length, 1);
});

test("同行采集 controller 在 Buyin 未打开时返回稳定状态", async () => {
  const controller = CompetitorCollectionController.create({
    findBuyinTab: async () => null,
  });

  assert.deepEqual(await controller.competitorStatus(), {
    connected: false,
    pageUrl: "",
    pageTitle: "",
    label: "未打开 buyin",
    tone: "warn",
  });
});

test("直播评论控制器通过显式依赖持久化、导出和清空", async () => {
  let stored = null;
  const downloads = [];
  const controller = LiveCommentController.create({
    store: LiveCommentStore,
    storage: {
      async get() {
        return { [LiveCommentStore.STORAGE_KEY]: stored };
      },
      async set(value) {
        stored = value[LiveCommentStore.STORAGE_KEY];
      },
    },
    downloadDataUrl: async (request) => downloads.push(request),
    now: () => new Date(2026, 7, 9, 1, 2, 3),
  });

  assert.equal((await controller.start()).capturing, true);
  assert.equal(
    (
      await controller.appendBatch({
        receivedAt: "2026-08-09T01:03:00.000Z",
        comments: [{ commentId: "comment-1", nickName: "测试", content: "第一条" }],
      })
    ).count,
    1
  );
  const exported = await controller.exportComments({ format: "txt" });
  assert.equal(exported.filename, "live-comments-20260809-0102.txt");
  assert.match(downloads[0].url, /^data:text\/plain;charset=utf-8,/);
  assert.match(decodeURIComponent(downloads[0].url.split(",")[1]), /第一条/);
  assert.deepEqual(await controller.clear(), {
    capturing: false,
    count: 0,
    startedAt: null,
    lastReceivedAt: null,
  });
});

test("MV3 后台按声明顺序装载模块并可完成本机启动", async () => {
  const background = read("background.js");
  const imports = Array.from(background.matchAll(/importScripts\("([^"]+)"\);/g), (match) => match[1]);
  assert.deepEqual(imports, [
    "background-dispatcher.js",
    "capture-job-queue.js",
    "capture-execution-queue-controller.js",
    "capture-executor-controller.js",
    "capture-upload-controller.js",
    "collector-task-runner.js",
    "competitor-profile-url.js",
    "collector-page-capture-controller.js",
    "browser-capture-controller.js",
    "browser-session-context.js",
    "browser-session-launcher-client.js",
    "browser-session-binding-wizard-state.js",
    "browser-session-binding-orchestrator.js",
    "browser-session-profile-bootstrap.js",
    "browser-session-binding-cancellation.js",
    "browser-session-controller.js",
    "live-dashboard-connection-controller.js",
    "live-dashboard-bridge-controller.js",
    "live-dashboard-submission.js",
    "plugin-sheet-access-client.js",
    "capture-page-controller.js",
    "content-script-injection.js",
    "capture-lab-scheduler-controller.js",
    "capture-tab-locator.js",
    "capture-image-maintenance-controller.js",
    "competitor-collection-controller.js",
    "live-dashboard-auto-submission-controller.js",
    "live-dashboard-page-scope.js",
    "live-comment-store.js",
    "live-comment-controller.js",
    "terminal-session-page-evidence.js",
  ]);

  const listeners = {};
  const noOp = async () => {};
  const chrome = {
    alarms: {
      clear: async () => true,
      create: noOp,
      get: async () => null,
      onAlarm: { addListener: (listener) => (listeners.alarm = listener) },
    },
    runtime: {
      getManifest: () => ({ version: "0.2.19" }),
      onInstalled: { addListener: (listener) => (listeners.installed = listener) },
      onMessage: { addListener: (listener) => (listeners.message = listener) },
      onStartup: { addListener: (listener) => (listeners.startup = listener) },
    },
    storage: {
      local: { get: async () => ({}), remove: noOp, set: noOp },
      sync: { get: async () => ({}), set: noOp },
    },
    tabs: {
      onUpdated: { addListener: (listener) => (listeners.tabsUpdated = listener) },
      query: async () => [],
    },
  };
  const sandbox = {
    Blob,
    FormData,
    atob,
    URL,
    chrome,
    clearTimeout,
    console,
    crypto: globalThis.crypto,
    setTimeout,
  };
  const context = vm.createContext(sandbox);
  sandbox.importScripts = (...names) => {
    for (const name of names) {
      vm.runInContext(read(name), context, { filename: name });
    }
  };
  vm.runInContext(background, context, { filename: "background.js" });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(typeof sandbox.BackgroundDispatcher.create, "function");
  assert.equal(typeof sandbox.CaptureJobQueue.create, "function");
  assert.equal(typeof sandbox.CaptureExecutionQueueController.create, "function");
  assert.equal(typeof sandbox.CaptureExecutorController.create, "function");
  assert.equal(typeof sandbox.CaptureUploadController.create, "function");
  assert.equal(typeof sandbox.CollectorTaskRunner.create, "function");
  assert.equal(typeof sandbox.CollectorPageCaptureController.create, "function");
  assert.equal(typeof sandbox.BrowserCaptureController.create, "function");
  assert.equal(typeof sandbox.BrowserSessionController.create, "function");
  assert.equal(typeof sandbox.LiveDashboardConnectionController.create, "function");
  assert.equal(typeof sandbox.LiveDashboardBridgeController.create, "function");
  assert.equal(typeof sandbox.LiveDashboardAutoSubmissionController.create, "function");
  assert.equal(typeof sandbox.CapturePageController.create, "function");
  assert.equal(typeof sandbox.ContentScriptInjection.create, "function");
  assert.equal(typeof sandbox.CaptureLabSchedulerController.create, "function");
  assert.equal(typeof sandbox.CaptureTabLocator.create, "function");
  assert.equal(typeof sandbox.CaptureImageMaintenanceController.create, "function");
  assert.equal(typeof sandbox.CompetitorCollectionController.create, "function");
  assert.equal(typeof sandbox.LiveCommentController.create, "function");
  assert.equal(typeof listeners.installed, "function");
  assert.equal(typeof listeners.startup, "function");
  assert.equal(typeof listeners.alarm, "function");
  assert.equal(typeof listeners.tabsUpdated, "function");
  assert.equal(typeof listeners.message, "function");

  const legacyCompetitorResponse = await new Promise((resolve) => {
    assert.equal(listeners.message({ type: "COMPETITOR_STATUS" }, {}, resolve), true);
  });
  assert.equal(legacyCompetitorResponse.ok, false);
  assert.equal(legacyCompetitorResponse.errorCode, "competitor_collection_migrated");
  assert.equal(legacyCompetitorResponse.error, "同行采集已迁移到采集终端，请在工作台的采集管理中发起任务。");

  const unknownRouteResponse = await new Promise((resolve) => {
    assert.equal(listeners.message({ type: "UNKNOWN_ROUTE" }, {}, resolve), true);
  });
  assert.equal(unknownRouteResponse.ok, false);
  assert.equal(unknownRouteResponse.error, "未知消息类型: UNKNOWN_ROUTE");
  assert.doesNotMatch(background, /if \(message\.type === "BROWSER_SESSION_/);

  // Exercise the loaded background, native identity client and upload controller together.
  const uploaded = [];
  chrome.runtime.sendNativeMessage = (_host, message, callback) => {
    assert.equal(message.action, "getWorkstationIdentity");
    callback({ id: message.id, ok: true, data: { id: "vm-device", label: "fixture", credential: "vm-proof" } });
  };
  const materialStorage = {};
  chrome.storage.local.get = async () => materialStorage;
  chrome.storage.local.set = async value => Object.assign(materialStorage, value);
  chrome.tabs.query = async () => [{ id: 17, windowId: 1, url: "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1" }];
  sandbox.fetch = async (url, options) => {
    uploaded.push({ url, options });
    return { ok: true, json: async () => ({ data: { accepted: true } }) };
  };
  const dispatch = payload => new Promise(resolve => listeners.message(payload, {}, resolve));
  const registered = await dispatch({ type: "CAPTURE_LAB_REGISTER", payload: {
    instanceId: "vm-material", profileId: "qianchuan_material", accountId: 7, connectionId: 71,
    roomName: "room", accountName: "account", pageUrl: "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1",
  } });
  assert.equal(registered.ok, true, registered.error);
  assert.equal(registered.data.active.connectionId, 71);
  const formal = await dispatch({ type: "FORMAL_CAPTURE_UPLOAD", payload: {
    executorInstanceId: "vm-material", profileId: "qianchuan_material", accountId: 999, connectionId: 999,
    roomName: "room", accountName: "account", pageUrl: "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1",
  } });
  assert.equal(formal.ok, true, formal.error);
  const materialRequest = uploaded.find(item => item.url.endsWith("/api/qianchuan-materials/import"));
  assert.equal(materialRequest.options.headers["x-collector-device-credential"], "vm-proof");
  assert.equal(JSON.parse(materialRequest.options.body).accountId, 7);
  assert.equal(JSON.parse(materialRequest.options.body).connectionId, 71);
  assert.ok(!materialRequest.options.body.includes("vm-proof"));
  const lab = await dispatch({ type: "CAPTURE_LAB_UPLOAD", payload: {
    profileId: "qianchuan_dashboard", accountId: 7, status: "succeeded",
    pageUrl: "https://qianchuan.jinritemai.com/live", imageDataUrl: "data:image/png;base64,aQ==",
  } });
  assert.equal(lab.ok, true, lab.error);
  const labRequest = uploaded.find(item => item.url.endsWith("/api/capture-lab/runs"));
  assert.equal(labRequest.options.headers["x-collector-device-credential"], "vm-proof");
  assert.equal(labRequest.options.headers["Content-Type"], undefined, "FormData must generate its boundary");
  assert.equal(JSON.parse(labRequest.options.body.get("payload")).accountId, 7);
  const missing = await dispatch({ type: "FORMAL_CAPTURE_UPLOAD", payload: {
    executorInstanceId: "removed", profileId: "qianchuan_material", accountId: 7,
    roomName: "room", accountName: "account",
  } });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /已移除/);
  assert.equal(uploaded.filter(item => item.url.endsWith("/api/qianchuan-materials/import")).length, 1);
});
