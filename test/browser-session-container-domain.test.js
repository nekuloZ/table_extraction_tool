const assert = require("node:assert/strict");
const test = require("node:test");

const {
  connectionScopeMatchesSheet,
  normalizeConnection,
  normalizeContainer,
  normalizeInstallation,
} = require("../src/domain/browser-session-container");

test("会话容器归一化标签并限制模式", () => {
  assert.deepEqual(
    normalizeContainer({
      id: "container-compass-big",
      label: " 罗盘大号 ",
      mode: "isolated",
    }),
    {
      id: "container-compass-big",
      label: "罗盘大号",
      mode: "isolated",
    }
  );

  assert.throws(
    () =>
      normalizeContainer({
        id: "container-compass-big",
        label: "罗盘大号",
        mode: "remote",
      }),
    /模式/
  );
});

test("插件安装实例必须绑定有效容器", () => {
  assert.deepEqual(
    normalizeInstallation({
      id: "install-compass-big",
      containerId: "container-compass-big",
      extensionVersion: "0.1.22",
    }),
    {
      id: "install-compass-big",
      containerId: "container-compass-big",
      extensionVersion: "0.1.22",
    }
  );

  assert.throws(
    () => normalizeInstallation({ id: "install-compass-big" }),
    /容器/
  );
});

test("数据连接只接受支持来源和完整业务范围", () => {
  assert.deepEqual(
    normalizeConnection({
      sourceType: "compass",
      roomName: " 水泵直播间 ",
      accountName: " 大号 ",
      containerId: "container-compass-big",
    }),
    {
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      containerId: "container-compass-big",
    }
  );

  assert.throws(
    () =>
      normalizeConnection({
        sourceType: "compass",
        roomName: "",
        accountName: "大号",
        containerId: "container-compass-big",
      }),
    /直播间/
  );

  assert.throws(
    () =>
      normalizeConnection({
        sourceType: "unknown",
        roomName: "水泵直播间",
        accountName: "大号",
        containerId: "container-compass-big",
      }),
    /来源/
  );
});

test("连接范围必须匹配直播数据单的直播间和账号", () => {
  const connection = {
    roomName: "水泵直播间",
    accountName: "大号",
  };

  assert.equal(
    connectionScopeMatchesSheet(connection, {
      room_name: "水泵直播间",
      account_name: "大号",
    }),
    true
  );
  assert.equal(
    connectionScopeMatchesSheet(connection, {
      room_name: "水泵直播间",
      account_name: "小号",
    }),
    false
  );
});


const { normalizeRuntimePageUrl } = require("../src/domain/browser-session-container");

test("运行页面地址必须匹配数据来源的可信站点", () => {
  assert.equal(
    normalizeRuntimePageUrl(
      "compass",
      "https://compass.jinritemai.com/screen/live/talent?live_room_id=1"
    ),
    "https://compass.jinritemai.com/screen/live/talent?live_room_id=1"
  );
  assert.equal(
    normalizeRuntimePageUrl(
      "qianchuan",
      "https://qianchuan.jinritemai.com/board-next?live_room_id=1"
    ),
    "https://qianchuan.jinritemai.com/board-next?live_room_id=1"
  );
  assert.throws(
    () => normalizeRuntimePageUrl("compass", "https://example.com/compass"),
    /页面地址/
  );
  assert.throws(
    () => normalizeRuntimePageUrl("compass", "https://qianchuan.jinritemai.com/board-next"),
    /页面地址/
  );
});
