const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerRepository,
} = require("../src/db/repositories/browser-session-container-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("登记安装实例时会幂等写入容器和实例", async () => {
  const calls = [];
  const handler = (statement, params) => {
    if (statement.startsWith("INSERT INTO browser_session_containers")) {
      assert.deepEqual(params, ["container-compass-big", "罗盘大号", "isolated"]);
      return {
        rows: [
          { id: "container-compass-big", label: "罗盘大号", mode: "isolated" },
        ],
      };
    }
    if (statement.startsWith("INSERT INTO browser_plugin_installations")) {
      assert.deepEqual(params, ["install-compass-big", "container-compass-big", "", "0.1.22", "[]"]);
      return {
        rows: [
          {
            id: "install-compass-big",
            container_id: "container-compass-big",
            extension_version: "0.1.22",
          },
        ],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  };
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      return handler(statement, params);
    },
  };
  const repository = createBrowserSessionContainerRepository(pool);

  const result = await repository.registerInstallation({
    container: {
      id: "container-compass-big",
      label: "罗盘大号",
      mode: "isolated",
    },
    installation: {
      id: "install-compass-big",
      containerId: "container-compass-big",
      extensionVersion: "0.1.22",
    },
  });

  assert.equal(result.container.id, "container-compass-big");
  assert.equal(result.installation.id, "install-compass-big");
});

test("认领未占用连接时写入当前容器", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["compass", "水泵直播间", "大号"]);
      return { rows: [] };
    }
    if (statement.startsWith("INSERT INTO browser_session_connections")) {
      assert.deepEqual(params, [
        "compass",
        "水泵直播间",
        "大号",
        null,
        "container-compass-big",
        "device-compass-big",
      ]);
      return {
        rows: [
          {
            source_type: "compass",
            room_name: "水泵直播间",
            account_name: "大号",
            container_id: "container-compass-big",
          },
        ],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-big",
    deviceId: "device-compass-big",
  });

  assert.equal(result.status, "claimed");
  assert.equal(result.connection.container_id, "container-compass-big");
  assert.equal(fake.released, true);
});

test("带已失效预留围栏的认领不会重新插入连接", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["compass", "水泵直播间", "大号"]);
      return { rows: [] };
    }
    if (statement.startsWith("INSERT INTO browser_session_connections")) {
      throw new Error("expired reservation must not recreate a bound connection");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-big",
    deviceId: "device-compass-big",
    reservationToken: "cancelled-reservation",
  });

  assert.equal(result.status, "reservation_expired");
  assert.equal(fake.released, true);
});

test("带当前预留围栏的认领原子消费预留并清除围栏", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      return {
        rows: [{
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: null,
          owner_device_id: "device-compass-big",
          reservation_token: "reservation-current",
          reservation_state: "reserved",
        }],
      };
    }
    if (statement.startsWith("UPDATE browser_session_connections")) {
      assert.match(statement, /reservation_token = NULL/);
      assert.match(statement, /reservation_state = 'none'/);
      assert.deepEqual(params, [
        "compass",
        "水泵直播间",
        "大号",
        "container-compass-big",
        "device-compass-big",
        null,
      ]);
      return {
        rows: [{
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: "container-compass-big",
          owner_device_id: "device-compass-big",
          reservation_token: null,
        }],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-big",
    deviceId: "device-compass-big",
    reservationToken: "reservation-current",
  });

  assert.equal(result.status, "claimed");
  assert.equal(result.connection.reservation_token, null);
  assert.equal(fake.released, true);
});

test("取消后的围栏拒绝无 token 的旧配对认领", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["compass", "水泵直播间", "大号"]);
      return {
        rows: [{
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: null,
          owner_device_id: null,
          reservation_token: null,
          reservation_state: "cancelled",
        }],
      };
    }
    if (statement.startsWith("INSERT INTO browser_session_connections") || statement.startsWith("UPDATE browser_session_connections")) {
      throw new Error("cancelled reservation must not be claimed by an old tokenless pairing page");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-big",
    deviceId: "device-compass-big",
  });

  assert.equal(result.status, "reservation_required");
  assert.equal(fake.released, true);
});

test("另一容器认领已有连接时保留既有归属", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      return {
        rows: [
          {
            source_type: "compass",
            room_name: "水泵直播间",
            account_name: "大号",
            container_id: "container-compass-big",
          },
        ],
      };
    }
    if (statement.startsWith("INSERT") || statement.startsWith("UPDATE")) {
      throw new Error("existing connection must not be overwritten");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-small",
  });

  assert.equal(result.status, "conflict");
  assert.equal(result.connection.container_id, "container-compass-big");
  assert.equal(fake.released, true);
});

test("带策略的认领在同一事务内锁定容器、读取全量连接并拒绝冲突", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_containers")) {
      assert.deepEqual(params, [["container-compass-big"]]);
      assert.match(statement, /ORDER BY id FOR UPDATE$/);
      return { rows: [{ id: "container-compass-big", mode: "isolated" }] };
    }
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["container-compass-big"]);
      assert.match(statement, /container_id = \$1 .* FOR UPDATE$/);
      return {
        rows: [{
          source_type: "compass",
          room_name: "已绑定直播间",
          account_name: "已有罗盘号",
          container_id: "container-compass-big",
        }],
      };
    }
    if (statement.startsWith("INSERT") || statement.startsWith("UPDATE")) {
      throw new Error("policy conflict must not write a connection");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.claimConnectionWithBindingPolicy({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-compass-big",
    validateBinding({ container, existingConnections }) {
      assert.equal(container.id, "container-compass-big");
      assert.equal(existingConnections.length, 1);
      return { ok: false, code: "compass_session_limit" };
    },
  });

  assert.equal(result.status, "policy_conflict");
  assert.equal(result.policyCode, "compass_session_limit");
  assert.equal(fake.released, true);
});

test("带策略的迁移按固定顺序锁定双容器，避免交叉迁移绕过校验", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_containers")) {
      assert.deepEqual(params, [["container-a", "container-z"]]);
      assert.match(statement, /ORDER BY id FOR UPDATE$/);
      return {
        rows: [
          { id: "container-a", mode: "isolated" },
          { id: "container-z", mode: "isolated" },
        ],
      };
    }
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      if (params.length === 3) {
        assert.deepEqual(params, ["shop", "水泵直播间", "店铺号"]);
        return {
          rows: [{
            source_type: "shop",
            room_name: "水泵直播间",
            account_name: "店铺号",
            container_id: "container-a",
            owner_device_id: "device-a",
          }],
        };
      }
      assert.deepEqual(params, ["container-z"]);
      assert.match(statement, /container_id = \$1 .* FOR UPDATE$/);
      return {
        rows: [{
          source_type: "qianchuan",
          room_name: "另一个直播间",
          account_name: "千川号",
          container_id: "container-z",
        }],
      };
    }
    if (statement.startsWith("UPDATE")) {
      throw new Error("policy conflict must not migrate the connection");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.migrateConnectionWithBindingPolicy({
    sourceType: "shop",
    roomName: "水泵直播间",
    accountName: "店铺号",
    containerId: "container-a",
    targetContainerId: "container-z",
    deviceId: "device-a",
    validateBinding({ container, existingConnections }) {
      assert.equal(container.id, "container-z");
      assert.equal(existingConnections[0].source_type, "qianchuan");
      return { ok: false, code: "shop_session_exclusive" };
    },
  });

  assert.equal(result.status, "policy_conflict");
  assert.equal(result.policyCode, "shop_session_exclusive");
  assert.equal(fake.released, true);
});


test("心跳只更新安装实例和设备的最后活跃时间", async () => {
  const calls = [];
  const handler = (statement, params) => {
    if (statement.startsWith("UPDATE browser_plugin_installations")) {
      assert.deepEqual(params, ["install-compass-big"]);
      return {
        rows: [{
          id: "install-compass-big",
          container_id: "container-compass-big",
          device_id: "device-big",
          extension_version: "0.1.22",
        }],
      };
    }
    if (statement.startsWith("UPDATE browser_session_devices")) {
      assert.deepEqual(params, ["device-big"]);
      return { rows: [{ id: "device-big", status: "authorized" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  };
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      return handler(statement, params);
    },
  };
  const repository = createBrowserSessionContainerRepository(pool);

  const installation = await repository.touchInstallation("install-compass-big");
  assert.equal(installation.id, "install-compass-big");
  const device = await repository.touchDevice("device-big");
  assert.equal(device.id, "device-big");
});

test("心跳返回 null 当安装实例不存在", async () => {
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      if (statement.startsWith("UPDATE browser_plugin_installations")) {
        assert.deepEqual(params, ["install-missing"]);
        return { rows: [] };
      }
      throw new Error(`unexpected sql: ${statement}`);
    },
  };
  const repository = createBrowserSessionContainerRepository(pool);

  const installation = await repository.touchInstallation("install-missing");
  assert.equal(installation, null);
});

test("连接仓储读取连接、只允许原容器更新地址和显式迁移", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT connection.*, container.label AS container_label")) {
      assert.deepEqual(params, []);
      return {
        rows: [
          {
            source_type: "compass",
            room_name: "水泵直播间",
            account_name: "大号",
            container_id: "container-big",
            page_url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
            container_label: "罗盘大号",
            container_mode: "isolated",
          },
        ],
      };
    }
    if (statement.startsWith("UPDATE browser_session_connections SET page_url")) {
      assert.deepEqual(params, [
        "compass",
        "水泵直播间",
        "大号",
        "container-big",
        "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
        "device-big",
      ]);
      return {
        rows: [{
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: "container-big",
          page_url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
        }],
      };
    }
    if (statement.startsWith("UPDATE browser_session_connections SET container_id")) {
      assert.deepEqual(params, [
        "compass",
        "水泵直播间",
        "大号",
        "container-big",
        "container-small",
        "device-big",
      ]);
      return {
        rows: [{
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: "container-small",
        }],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  fake.pool.query = async (sql, params = []) => {
    const client = await fake.pool.connect();
    return client.query(sql, params);
  };
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const connections = await repository.listConnections();
  assert.equal(connections[0].container_label, "罗盘大号");
  const updated = await repository.updateConnectionPage({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-big",
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
    deviceId: "device-big",
  });
  assert.equal(updated.page_url.endsWith("=2"), true);
  const migrated = await repository.migrateConnection({
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    containerId: "container-big",
    targetContainerId: "container-small",
    deviceId: "device-big",
  });
  assert.equal(migrated.container_id, "container-small");
  assert.equal(fake.released, true);
});

test("删除数据连接时按业务主键释放连接并依赖外键清理租约", async () => {
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      assert.match(statement, /^DELETE FROM browser_session_connections/);
      assert.deepEqual(params, ["qianchuan", "水泵直播间", "小号"]);
      return {
        rows: [{
          source_type: "qianchuan",
          room_name: "水泵直播间",
          account_name: "小号",
          container_id: "default-browser",
        }],
      };
    },
  };
  const repository = createBrowserSessionContainerRepository(pool);

  const deleted = await repository.deleteConnection({
    sourceType: "qianchuan",
    roomName: "水泵直播间",
    accountName: "小号",
  });

  assert.equal(deleted.account_name, "小号");
});

test("删除设备登记时保留由外键负责的安装与连接解绑语义", async () => {
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      assert.match(statement, /^DELETE FROM browser_session_devices/);
      assert.deepEqual(params, ["device-stale"]);
      return { rows: [{ id: "device-stale", label: "默认浏览器" }] };
    },
  };
  const repository = createBrowserSessionContainerRepository(pool);

  const deleted = await repository.deleteDevice("device-stale");

  assert.equal(deleted.id, "device-stale");
});

test("旧浏览器实例授权迁移到电脑并同步连接、租约和安装实例", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_devices") && statement.includes("FOR UPDATE")) {
      assert.deepEqual(params, ["installation-legacy"]);
      return {
        rows: [{
          id: "installation-legacy",
          status: "authorized",
          authorized_at: "2026-07-12T00:00:00.000Z",
        }],
      };
    }
    if (statement.startsWith("UPDATE browser_session_devices") && statement.includes("authorized_at")) {
      assert.deepEqual(params, ["workstation-office", "authorized", "2026-07-12T00:00:00.000Z"]);
      return { rows: [{ id: "workstation-office", status: "authorized" }] };
    }
    if (statement.startsWith("UPDATE browser_session_connections")) {
      assert.deepEqual(params, ["installation-legacy", "workstation-office"]);
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE browser_session_connection_leases")) {
      assert.deepEqual(params, ["installation-legacy", "workstation-office"]);
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE browser_plugin_installations")) {
      assert.deepEqual(params, ["installation-legacy", "workstation-office"]);
      return { rows: [] };
    }
    if (statement.startsWith("DELETE FROM browser_session_devices")) {
      assert.deepEqual(params, ["installation-legacy"]);
      return { rows: [] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const migrated = await repository.mergeLegacyDeviceIntoWorkstation({
    legacyDeviceId: "installation-legacy",
    workstationId: "workstation-office",
  });

  assert.equal(migrated.id, "workstation-office");
  assert.equal(migrated.status, "authorized");
  assert.equal(fake.released, true);
});
