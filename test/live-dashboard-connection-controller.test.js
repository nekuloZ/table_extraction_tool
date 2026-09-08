const assert = require("node:assert/strict");
const test = require("node:test");

const controllerApi = require("../extensions/qianchuan-material-capture/live-dashboard-connection-controller.js");

function normalizeSource(input = {}) {
  const connectionId = Number(input.connectionId) || null;
  return {
    id: input.id || (connectionId ? `connection:${connectionId}` : "draft"),
    sourceType: input.sourceType,
    roomName: input.roomName || "",
    accountName: input.accountName || "",
    ...(input.accountDisplayName ? { accountDisplayName: input.accountDisplayName } : {}),
    ...(connectionId ? { connectionId } : {}),
    ...(Number(input.accountId) ? { accountId: Number(input.accountId) } : {}),
    bindingStatus: input.bindingStatus || (input.containerId ? "bound" : "unbound"),
    sessionContainerId: input.containerId || "",
    sessionContainer: input.container || null,
    pageUrl: input.pageUrl || "",
  };
}

function createController(requests, { launcherClient = null, ownedConnections = [] } = {}) {
  return controllerApi.create({
    BrowserSessionContext: {
      attachCurrentContainer: (source, context) => ({ ...source, sessionContainerId: context.containerId }),
      buildCaptureContext: (source, context, { includeDeviceCredential = true } = {}) => ({
        installationId: context.installationId,
        containerId: context.containerId,
        sourceType: source.sourceType,
        roomName: source.roomName || "",
        accountName: source.accountName,
        ...(Number(source.connectionId) ? { connectionId: Number(source.connectionId) } : {}),
        ...(Number(source.accountId) ? { accountId: Number(source.accountId) } : {}),
        ...(includeDeviceCredential ? { deviceCredential: context.deviceCredential } : {}),
      }),
    },
    getBrowserSessionDeviceStatus: async () => ({ device: { id: "device-a" } }),
    resolveBrowserSessionWorkstation: async () => ({ id: "device-a", credential: "credential-a" }),
    getBrowserSessionLauncherClient: () => launcherClient || ({ openContainer: async () => ({}) }),
    isLiveDashboardRuntimePage: () => true,
    normalizeLiveDashboardDataSource: normalizeSource,
    registerBrowserSessionInstallation: async () => ({
      installationId: "install-a",
      containerId: "container-a",
      deviceCredential: "credential-a",
    }),
    requestJson: async (path, options = {}) => {
      requests.push({ path, options });
      if (path.endsWith("/rebind")) {
        return {
          connection: {
            connectionId: 20,
            sourceType: "compass",
            roomName: "",
            accountName: "水泵小号",
            accountId: 44,
            containerId: "container-a",
            pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
          },
        };
      }
      if (path.endsWith("/lease")) return { status: "acquired" };
      if (path.endsWith("/connections")) {
        return {
          connectionId: 21,
          sourceType: "compass",
          roomName: "",
          accountName: "水泵小号",
          accountId: 44,
          containerId: "container-a",
        };
      }
      if (path.endsWith("/connections/page")) {
        return {
          connectionId: 21,
          sourceType: "compass",
          roomName: "",
          accountName: "水泵小号",
          accountId: 44,
          containerId: "container-a",
          pageUrl: options.body.pageUrl,
        };
      }
      if (path.endsWith("/connections/owned")) return ownedConnections;
      if (path.endsWith("/connections/unbind")) {
        return {
          connectionId: 21,
          sourceType: "compass",
          roomName: "",
          accountName: "水泵小号",
          accountId: 44,
          containerId: null,
        };
      }
      throw new Error(`unexpected request: ${path}`);
    },
    saveBrowserSessionDeviceStatus: async () => {},
    updateCurrentBrowserSessionBindingIntent: async () => {},
  });
}

test("重新绑定只以旧连接 ID、确认账号和当前页提交，不传容器迁移参数", async () => {
  const requests = [];
  const controller = createController(requests);

  const result = await controller.rebindLiveDashboardConnection({
    connectionId: 12,
    sourceType: "compass",
    accountId: 44,
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
  });

  assert.equal(result.source.id, "connection:20");
  assert.equal(requests[0].path, "/api/browser-sessions/connections/12/rebind");
  assert.deepEqual(requests[0].options.body, {
    installationId: "install-a",
    deviceCredential: "credential-a",
    containerId: "container-a",
    sourceType: "compass",
    accountId: 44,
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
    confirmed: true,
  });
  assert.equal("targetContainerId" in requests[0].options.body, false);
});

test("已迁移连接保留全局账号展示名，供插件替代历史简称显示", () => {
  const controller = createController([]);

  const source = controller.liveDashboardSourceFromConnection({
    connectionId: 43,
    sourceType: "compass",
    roomName: "吹风机直播间",
    accountName: "小号",
    accountDisplayName: "吹风机小号",
    accountId: 2,
  });

  assert.equal(source.accountName, "小号");
  assert.equal(source.accountDisplayName, "吹风机小号");
});

test("无排班范围的已确认账号仍可建立规范连接", async () => {
  const requests = [];
  const controller = createController(requests);

  const result = await controller.saveLiveDashboardDataSource({
    sourceType: "compass",
    roomName: "",
    accountName: "水泵小号",
    accountId: 44,
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
  });

  assert.equal(result.source.id, "connection:21");
  assert.equal(requests[0].options.body.roomName, "");
  assert.equal(requests[0].options.body.accountId, 44);
});

test("解除绑定同时清理同一独立会话的本机配对意图", async () => {
  const requests = [];
  const cancelled = [];
  const controller = createController(requests, {
    launcherClient: {
      cancelBindingIntent: async (input) => {
        cancelled.push(input);
        return { cancelled: true };
      },
      openContainer: async () => ({}),
    },
    ownedConnections: [{
      connectionId: 21,
      sourceType: "compass",
      roomName: "",
      accountName: "水泵小号",
      accountId: 44,
      containerId: "container-a",
    }],
  });

  await controller.unbindLiveDashboardConnection({ sourceId: "connection:21" });

  assert.equal(requests[0].path, "/api/browser-sessions/connections/owned");
  assert.equal(requests[1].path, "/api/browser-sessions/connections/unbind");
  assert.deepEqual(cancelled, [{ containerId: "container-a" }]);
});
