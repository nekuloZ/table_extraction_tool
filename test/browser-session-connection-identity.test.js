const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");

test("浏览器连接在 Expand 阶段公开稳定 connectionId，同时保留名称快照", async () => {
  const service = createBrowserSessionContainerService({
    repository: {
      async listConnections() {
        return [{
          connection_id: 42,
          source_type: "qianchuan",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: "container-42",
        }];
      },
    },
  });

  assert.deepEqual(await service.listConnections(), [{
    connectionId: 42,
    sourceType: "qianchuan",
    roomName: "水泵直播间",
    accountName: "大号",
    availableRoomNames: [],
    containerId: "container-42",
    primaryBinding: true,
    bindingStatus: "bound",
    pageUrl: "",
    pageUpdatedAt: null,
    container: {
      id: "container-42",
      label: "",
      mode: "",
    },
  }]);
});

test("连接稳定身份迁移保留回填与唯一约束", () => {
  const migrations = fs.readFileSync(
    path.join(__dirname, "..", "src", "db", "migrations.js"),
    "utf8"
  );
  assert.match(migrations, /ADD COLUMN IF NOT EXISTS connection_id BIGINT/);
  assert.match(migrations, /SET connection_id = nextval/);
  assert.match(migrations, /browser_session_connections_connection_id_uidx/);
});

test("连接身份对账明确区分缺失 ID 与重复 ID", async () => {
  const readyService = createBrowserSessionContainerService({
    repository: {
      async getConnectionIdentityAudit() {
        return { total: "4", assigned: "4", unique_ids: "4" };
      },
    },
  });
  assert.deepEqual(await readyService.getConnectionIdentityAudit(), {
    total: 4,
    assigned: 4,
    uniqueIds: 4,
    missing: 0,
    duplicates: 0,
    isReady: true,
  });

  const incompleteService = createBrowserSessionContainerService({
    repository: {
      async getConnectionIdentityAudit() {
        return { total: 4, assigned: 3, unique_ids: 2 };
      },
    },
  });
  assert.deepEqual(await incompleteService.getConnectionIdentityAudit(), {
    total: 4,
    assigned: 3,
    uniqueIds: 2,
    missing: 1,
    duplicates: 1,
    isReady: false,
  });
});
