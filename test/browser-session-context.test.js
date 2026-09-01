const test = require("node:test");
const assert = require("node:assert/strict");

const sessionContext = require("../extensions/qianchuan-material-capture/browser-session-context.js");

test("浏览器容器上下文仅保存本机实例和非敏感容器信息", () => {
  const context = sessionContext.createBrowserSessionContext(
    {
      installationId: "install-default",
      containerId: "container-default",
      label: "运营浏览器",
      mode: "isolated",
      cookie: "must-not-leak",
      profilePath: "C:\\private-profile",
    },
    { idFactory: () => "unused" }
  );

  assert.deepEqual(context, {
    installationId: "install-default",
    containerId: "container-default",
    label: "运营浏览器",
    mode: "isolated",
  });
});

test("缺失本机身份时生成稳定的默认共享容器", () => {
  const generated = ["install-generated"];
  const context = sessionContext.createBrowserSessionContext({}, {
    idFactory: () => generated.shift(),
  });

  assert.deepEqual(context, {
    installationId: "install-generated",
    containerId: "shared-default-browser",
    label: "默认浏览器",
    mode: "shared",
  });
});

test("历史默认共享容器会迁移为唯一默认浏览器", () => {
  const context = sessionContext.createBrowserSessionContext(
    {
      installationId: "install-existing",
      containerId: "legacy-shared-container",
      label: "默认会话",
      mode: "shared",
    },
    { idFactory: () => "unused" }
  );

  assert.deepEqual(context, {
    installationId: "install-existing",
    containerId: "shared-default-browser",
    label: "默认浏览器",
    mode: "shared",
  });
});

test("连接始终跟随当前容器，提交上下文只包含可校验业务范围", () => {
  const context = {
    installationId: "install-a",
    containerId: "container-a",
    label: "默认浏览器",
    mode: "shared",
  };
  const source = sessionContext.attachCurrentContainer(
    {
      id: "source-water-pump-large",
      connectionId: 17,
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      sessionContainerId: "container-other",
      cookie: "must-not-leak",
    },
    context
  );

  assert.equal(source.sessionContainerId, "shared-default-browser");
  const captureContext = sessionContext.buildCaptureContext(source, context);
  assert.deepEqual(captureContext, {
    installationId: "install-a",
    containerId: "shared-default-browser",
    sourceType: "compass",
    connectionId: 17,
    roomName: "水泵直播间",
    accountName: "大号",
  });
  assert.equal("cookie" in captureContext, false);
});

test("提交上下文拒绝不完整或未支持的数据连接", () => {
  const context = {
    installationId: "install-a",
    containerId: "container-a",
  };
  assert.throws(
    () => sessionContext.buildCaptureContext({ sourceType: "compass", roomName: "水泵直播间" }, context),
    /全局账号/
  );
  assert.throws(
    () => sessionContext.buildCaptureContext({ sourceType: "unknown", roomName: "水泵直播间", accountName: "大号" }, context),
    /不支持/
  );
});

test("已确认全局账号可在尚无排班范围时建立规范连接上下文", () => {
  const captureContext = sessionContext.buildCaptureContext(
    { sourceType: "compass", roomName: "", accountName: "水泵小号", accountId: 44 },
    { installationId: "install-a", containerId: "container-a", mode: "isolated" }
  );

  assert.deepEqual(captureContext, {
    installationId: "install-a",
    containerId: "container-a",
    sourceType: "compass",
    roomName: "",
    accountName: "水泵小号",
    accountId: 44,
  });
});

test("新浏览器插件配对时保留安装实例并只切换公开容器身份", () => {
  const paired = sessionContext.assignBrowserSessionContainer(
    {
      installationId: "install-isolated",
      containerId: "container-default",
      label: "默认浏览器",
      mode: "shared",
    },
    {
      id: "container-compass-big",
      label: "罗盘大号",
      mode: "isolated",
      userDataDir: "C:\\must-not-leak",
    }
  );

  assert.deepEqual(paired, {
    installationId: "install-isolated",
    containerId: "container-compass-big",
    label: "罗盘大号",
    mode: "isolated",
  });
});
test("结构化提交上下文默认携带设备凭据，并允许显式省略敏感字段", () => {
  const context = sessionContext.createBrowserSessionContext(
    { installationId: "install-a", containerId: "container-a" },
    { idFactory: () => "unused", credentialFactory: () => "local-device-secret" }
  );
  const captureContext = sessionContext.buildCaptureContext(
    { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
    context
  );
  const publicCaptureContext = sessionContext.buildCaptureContext(
    { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
    context,
    { includeDeviceCredential: false }
  );

  assert.equal(context.deviceCredential, "local-device-secret");
  assert.equal(captureContext.deviceCredential, "local-device-secret");
  assert.equal("deviceCredential" in publicCaptureContext, false);
  assert.equal("cookie" in context, false);
});
