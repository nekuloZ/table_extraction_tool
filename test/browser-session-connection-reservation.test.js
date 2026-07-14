const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

function createRepository() {
  const connections = new Map();
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    async getConnection(scope) {
      return connections.get(keyFor(scope)) || null;
    },
    async reserveConnection(scope) {
      const key = keyFor(scope);
      const existing = connections.get(key);
      if (existing?.container_id) return { status: "conflict", connection: existing };
      const row = existing || {
        source_type: scope.sourceType,
        room_name: scope.roomName,
        account_name: scope.accountName,
        container_id: null,
      };
      connections.set(key, row);
      return { status: "reserved", connection: row };
    },
  };
}

test("预留连接不占用浏览器会话，已绑定连接不能被再次预留", async () => {
  const repository = createRepository();
  const service = createBrowserSessionContainerService({ repository });
  const scope = {
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "小号",
  };

  const reserved = await service.reserveConnection(scope);
  assert.equal(reserved.bindingStatus, "unbound");
  assert.equal(reserved.containerId, "");

  await repository.reserveConnection({ ...scope, containerId: "container-one" });
  const bound = await repository.getConnection(scope);
  bound.container_id = "container-one";

  await assert.rejects(
    () => service.reserveConnection(scope),
    (error) => error.status === 409 && error.code === "connection_already_bound"
  );
});
