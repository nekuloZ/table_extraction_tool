const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "BrowserSessionsView.jsx"
);
const modelFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "browser-sessions",
  "browserSessionViewModel.js"
);
const migrationDialogFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "browser-sessions",
  "ConnectionIdentityMigrationDialog.jsx"
);
const routerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "router.jsx"
);
const sidebarFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "Sidebar.jsx"
);

test("浏览器会话授权页面存在并接入核心依赖", () => {
  assert.ok(fs.existsSync(viewFile), "BrowserSessionsView.jsx 应存在");
  const view = fs.readFileSync(viewFile, "utf-8");
  assert.match(view, /import\s+\{[^}]*Layout[^}]*\}\s+from\s+["']@\/components\/Layout["']/);
  assert.match(view, /import\s+\{[^}]*api[^}]*\}\s+from\s+["']@\/api["']/);
  assert.match(view, /import\s+DataTable\s+from\s+["']@\/comparison\/components\/DataTable["']/);
});

test("浏览器会话授权页面调用后端设备与连接接口", () => {
  const view = fs.readFileSync(viewFile, "utf-8");
  assert.match(view, /timedApiGet\s*\(\s*["']\/api\/browser-sessions\/devices["']/);
  assert.match(view, /timedApiGet\s*\(\s*["']\/api\/browser-sessions\/connections["']/);
  assert.match(view, /api\.post\s*\(\s*`\/api\/browser-sessions\/devices\/\$\{[^}]*\}\/authorize`/);
  assert.match(view, /api\.post\s*\(\s*`\/api\/browser-sessions\/devices\/\$\{[^}]*\}\/revoke`/);
  assert.match(view, /api\.delete\s*\(\s*`\/api\/browser-sessions\/devices\/\$\{/);
  assert.match(view, /api\.delete\s*\(\s*`\/api\/browser-sessions\/connections\?/);
});

test("路由配置包含浏览器会话授权页面", () => {
  const router = fs.readFileSync(routerFile, "utf-8");
  assert.match(router, /import\s+\{[^}]*BrowserSessionsView[^}]*\}\s+from\s+["']\.\/views\/BrowserSessionsView["']/);
  assert.match(router, /path:\s*["']\/browser-sessions["']/);
  assert.match(router, /element:\s*<BrowserSessionsView\s*\/>/);
});

test("侧边栏包含设备授权导航入口", () => {
  const sidebar = fs.readFileSync(sidebarFile, "utf-8");
  assert.match(sidebar, /to:\s*["']\/browser-sessions["']/);
  assert.match(sidebar, /label:\s*["']电脑授权["']/);
});

test("设备授权使用统一汇总并保留设备与连接双表", () => {
  const view = fs.readFileSync(viewFile, "utf-8");

  assert.match(view, /import\s+SummaryBoard/);
  assert.match(view, /import\s+AccountSummary/);
  assert.match(view, /variant="device"/);
  assert.doesNotMatch(view, /function SummaryCell/);
  assert.match(view, /tableId="browser-session-devices"/);
  assert.match(view, /tableId="browser-session-connections"/);
  for (const label of [
    "电脑 / 连接",
    "已授权 / 待授权",
    "在线 / 离线",
    "活跃 / 过期租约",
    "连接身份",
    "最近刷新",
  ]) {
    assert.match(view, new RegExp(label));
  }
});

test("设备与连接读取独立反馈且后台刷新保留旧行", () => {
  const view = fs.readFileSync(viewFile, "utf-8");
  const model = fs.readFileSync(modelFile, "utf-8");
  assert.match(`${view}\n${model}`, /Promise\.allSettled/);
  assert.match(view, /timedApiGet/);
  assert.match(view, /loadSequenceRef/);
  assert.match(view, /deviceSuccessfulAt/);
  assert.match(view, /connectionSuccessfulAt/);
  assert.match(view, /setClockNow/);
  assert.match(view, /browserSessionConnectionKey/);
  assert.match(view, /电脑读取失败，请重试/);
  assert.match(view, /连接读取失败，请重试/);
  assert.match(view, /deviceLoadError/);
  assert.match(view, /connectionLoadError/);
  assert.match(view, /identityAuditError/);
  assert.match(view, /connections\/identity-audit/);
  assert.match(view, /连接 ID/);
  assert.match(view, /lastSuccessfulAt/);
  assert.match(view, /useState\(true\)/);
  assert.match(view, /deviceLoading/);
  assert.match(view, /connectionLoading/);
  assert.match(view, /deviceInitialLoading/);
  assert.match(view, /connectionInitialLoading/);
  assert.match(view, /actionLoadingIds\.has/);
  assert.doesNotMatch(view, /const \[loading, setLoading\]/);
  assert.match(view, /deviceUnavailable/);
  assert.match(view, /connectionUnavailable/);
  assert.match(view, /电脑读取失败/);
  assert.match(view, /连接读取失败/);
  assert.doesNotMatch(view, /catch\s*\([^)]*\)\s*\{[^}]*setDevices\(\[\]\)/s);
  assert.doesNotMatch(view, /catch\s*\([^)]*\)\s*\{[^}]*setConnections\(\[\]\)/s);
  assert.match(view, /暂无电脑登记/);
  assert.match(view, /尚未建立数据连接/);
});

test("连接列表以账号为唯一身份，并将直播间作为可用范围展示", () => {
  const view = fs.readFileSync(viewFile, "utf-8");
  assert.match(view, /账号\s*\/\s*可用直播间/);
  assert.match(view, /可用于：/);
  assert.match(view, /availableRoomNames/);
  assert.match(view, /connectionId/);
  assert.doesNotMatch(view, /key: "roomName"/);
});

test("数据连接迁移中心先预览、人工确认账号，并明确不移动浏览器", () => {
  const view = fs.readFileSync(viewFile, "utf-8");
  const dialog = fs.readFileSync(migrationDialogFile, "utf-8");

  assert.match(view, /ConnectionIdentityMigrationDialog/);
  assert.match(view, /全局账号\s*\/\s*可用直播间/);
  assert.match(view, /迁移账号/);
  assert.match(view, /平台 \+ 全局账号/);
  assert.match(dialog, /connection-identity-migrations\/preview/);
  assert.match(dialog, /connection-identity-migrations\/apply/);
  assert.match(dialog, /operationId/);
  assert.match(dialog, /previewRevision/);
  assert.match(dialog, /候选仅供确认，系统不会按同名自动合并/);
  assert.match(dialog, /requiresManualAccountConfirmation/);
  assert.match(dialog, /未找到与旧直播间和账号名称完全一致的自动匹配/);
  assert.match(dialog, /账号管理中暂无已确认的全局账号/);
  assert.doesNotMatch(dialog, /未找到可确认的全局账号/);
  assert.match(dialog, /不会移动、退出或删除浏览器会话/);
  assert.match(dialog, /释放旧工作台关联和上传资格/);
});

test("设备状态与危险操作支持 Dark 和可访问反馈", () => {
  const view = fs.readFileSync(viewFile, "utf-8");

  assert.match(view, /window\.confirm/);
  assert.match(view, /aria-label=\{`撤销电脑/);
  assert.match(view, /aria-label=\{`授权电脑/);
  assert.match(view, /aria-label=\{`删除电脑/);
  assert.match(view, /aria-label=\{`删除数据连接/);
  assert.match(view, /删除电脑只清除电脑登记/);
  assert.match(view, /删除后将释放该连接归属和采集租约/);
  assert.match(view, /authorizeError/);
  assert.match(view, /revokeError/);
  assert.match(view, /setAuthorizeError\(`授权失败：/);
  assert.match(view, /setRevokeError\(`撤销失败：/);
  assert.match(view, /const updatedDevice = response\.data/);
  assert.equal((view.match(/setDevices\(\(current\)/g) || []).length, 3);
  assert.match(view, /电脑状态已更新/);
  assert.match(view, /bg-ed-success-soft/);
  assert.match(view, /bg-ed-danger-soft/);
  assert.match(view, /bg-ed-warning-soft/);
  assert.doesNotMatch(view, /(?:bg|text|border)-(?:green|red|amber|gray|slate|blue)-/);
  assert.equal(
    (view.match(/if \(result\.superseded\) return;/g) || []).length,
    5
  );
  assert.match(view, /getSubRows=\{\(row\) => row\.instances \|\| \[\]\}/);
  assert.match(view, /浏览器实例/);
});

test("设备汇总模型保留未知租约、确认 mutation 结果和无碰撞连接 key", async () => {
  const {
    browserSessionConnectionKey,
    mergeBrowserSessionDevice,
    summarizeBrowserSessions,
  } = await import(pathToFileURL(modelFile).href);
  const now = new Date("2026-07-13T12:00:00.000Z").getTime();
  const devices = [
    { id: "a", status: "pending", isOnline: true },
    { id: "b", status: "authorized", isOnline: false },
  ];
  const unknownLease = summarizeBrowserSessions(devices, [{}], now);
  assert.equal(unknownLease.hasLeaseData, false);
  assert.equal(unknownLease.activeLeases, 0);
  assert.equal(unknownLease.expiredLeases, 0);
  assert.equal(unknownLease.unknownLeases, 1);

  const knownLease = summarizeBrowserSessions(
    devices,
    [
      { leaseExpiresAt: "2026-07-13T12:01:00.000Z" },
      { leaseExpiresAt: "2026-07-13T11:59:00.000Z" },
    ],
    now
  );
  assert.equal(knownLease.hasLeaseData, true);
  assert.equal(knownLease.activeLeases, 1);
  assert.equal(knownLease.expiredLeases, 1);
  assert.equal(knownLease.unknownLeases, 0);
  const partialLease = summarizeBrowserSessions(
    devices,
    [{}, { leaseExpiresAt: "2026-07-13T12:01:00.000Z" }],
    now
  );
  assert.equal(partialLease.hasLeaseData, true);
  assert.equal(partialLease.unknownLeases, 1);


  const updated = mergeBrowserSessionDevice(devices, {
    id: "a",
    status: "authorized",
  });
  assert.equal(updated[0].status, "authorized");
  assert.equal(updated[1].status, "authorized");

  const firstKey = browserSessionConnectionKey({
    connectionId: 7,
    sourceType: "compass",
    roomName: "a:b",
    accountName: "c",
  });
  const secondKey = browserSessionConnectionKey({
    sourceType: "compass",
    roomName: "a",
    accountName: "b:c",
  });
  assert.notEqual(firstKey, secondKey);
  assert.equal(firstKey, "browser-session-connection-7");
});

test("设备与连接独立完成，并发设备操作不会互相清除", async () => {
  const {
    browserSessionSourceUnavailable,
    loadBrowserSessionSources,
    updateBrowserSessionActionIds,
  } = await import(pathToFileURL(modelFile).href);
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((nextResolve, nextReject) => {
      resolve = nextResolve;
      reject = nextReject;
    });
    return { promise, reject, resolve };
  };

  const devicesRequest = deferred();
  const connectionsRequest = deferred();
  const events = [];
  const loading = loadBrowserSessionSources({
    devicesRequest: devicesRequest.promise,
    connectionsRequest: connectionsRequest.promise,
    isCurrent: () => true,
    onDevices: () => events.push("devices"),
    onConnections: () => events.push("connections"),
    onDeviceError: () => events.push("device-error"),
    onConnectionError: () => events.push("connection-error"),
    onDeviceSettled: () => events.push("device-settled"),
    onConnectionSettled: () => events.push("connection-settled"),
  });

  devicesRequest.resolve({ data: [{ id: "a" }] });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ["devices", "device-settled"]);

  connectionsRequest.resolve({ data: [] });
  const result = await loading;
  assert.equal(result.ok, true);
  assert.deepEqual(events, [
    "devices",
    "device-settled",
    "connections",
    "connection-settled",
  ]);

  const failedEvents = [];
  const failed = await loadBrowserSessionSources({
    devicesRequest: Promise.reject(new Error("offline")),
    connectionsRequest: Promise.resolve({ data: [] }),
    isCurrent: () => true,
    onConnections: () => failedEvents.push("connections"),
    onDeviceError: () => failedEvents.push("device-error"),
    onDeviceSettled: () => failedEvents.push("device-settled"),
    onConnectionSettled: () => failedEvents.push("connection-settled"),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.anySucceeded, true);
  assert.equal(failedEvents.includes("device-error"), true);
  assert.equal(browserSessionSourceUnavailable(null, "offline"), true);
  assert.equal(
    browserSessionSourceUnavailable("2026-07-13T12:00:00.000Z", "offline"),
    false
  );

  let actionIds = updateBrowserSessionActionIds(new Set(), "a", true);
  actionIds = updateBrowserSessionActionIds(actionIds, "b", true);
  actionIds = updateBrowserSessionActionIds(actionIds, "a", false);
  assert.deepEqual([...actionIds], ["b"]);
});
