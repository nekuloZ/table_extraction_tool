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
      assert.deepEqual(params, ["install-compass-big", "container-compass-big", "", "0.1.22"]);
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
