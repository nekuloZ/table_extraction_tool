const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerRepository,
} = require("../src/db/repositories/browser-session-container-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("已绑定的规范账号预留第二会话时不改动原绑定", async () => {
  const canonical = { connection_id: 81, source_type: "compass", account_id: 7,
    container_id: "first", owner_device_id: "first-device" };
  const fake = createFakePool((sql) => {
    if (["BEGIN", "COMMIT"].includes(sql)) return { rows: [] };
    if (sql.includes("FROM browser_session_connections") && sql.includes("account_id = $2")) {
      return { rows: [canonical] };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
  const result = await createBrowserSessionContainerRepository(fake.pool).reserveConnection({
    sourceType: "compass", roomName: "水泵直播间", accountName: "水泵号", accountId: 7,
    deviceId: "second-device", reservationToken: "request-token",
  });
  assert.equal(result.status, "shared_reserved");
  assert.equal(fake.calls.some(({ statement }) => /^(UPDATE|INSERT) /.test(statement)), false);
});

test("已解绑的会话不能通过租约竞争重新占用采集通道", async () => {
  const fake = createFakePool((sql) => {
    if (["BEGIN", "COMMIT"].includes(sql)) return { rows: [] };
    if (sql.includes("FROM browser_session_connections")) {
      return { rows: [{ source_type: "compass", container_id: "first", owner_device_id: "first-device" }] };
    }
    if (sql.includes("FROM browser_session_connection_bindings")) return { rows: [] };
    throw new Error(`unexpected SQL: ${sql}`);
  });
  const result = await createBrowserSessionContainerRepository(fake.pool).acquireCanonicalConnectionLease({
    connectionId: 81, deviceId: "second-device", containerId: "second",
    now: new Date("2026-09-24T03:00:00Z"), ttlMs: 120000,
  });
  assert.equal(result.status, "binding_missing");
  assert.equal(fake.calls.some(({ statement }) => /INSERT INTO browser_session_connection_leases_v2/.test(statement)), false);
});

test("抖店和百应的规范连接沿用原归属校验，不要求多会话绑定行", async () => {
  const fake = createFakePool((sql) => {
    if (["BEGIN", "COMMIT"].includes(sql)) return { rows: [] };
    if (sql.includes("FROM browser_session_connections")) {
      return { rows: [{ source_type: "shop", container_id: "shop-container", owner_device_id: "shop-device" }] };
    }
    if (sql.includes("FROM browser_session_connection_leases_v2")) return { rows: [] };
    if (sql.includes("INSERT INTO browser_session_connection_leases_v2")) {
      return { rows: [{ device_id: "shop-device", container_id: "shop-container", expires_at: new Date("2026-09-24T03:02:00Z") }] };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
  const result = await createBrowserSessionContainerRepository(fake.pool).acquireCanonicalConnectionLease({
    connectionId: 82, deviceId: "shop-device", containerId: "shop-container",
    now: new Date("2026-09-24T03:00:00Z"), ttlMs: 120000,
  });
  assert.equal(result.status, "acquire");
  assert.equal(fake.calls.some(({ statement }) => statement.includes("FROM browser_session_connection_bindings")), false);
});

test("设备连接列表仍包含非多会话来源的已绑定连接", async () => {
  const queries = [];
  const repository = createBrowserSessionContainerRepository({
    async query(sql) {
      queries.push(String(sql));
      return { rows: [] };
    },
  });
  await repository.listConnectionBindingsByDevice("shop-device");
  assert.match(queries[1], /connection\.source_type NOT IN \('compass', 'qianchuan'\)/);
});

test("连接身份对账只统计未收口的全局账号身份", async () => {
  const calls = [];
  const repository = createBrowserSessionContainerRepository({
    async query(sql, params = []) {
      calls.push({ statement: String(sql).replace(/\s+/g, " ").trim(), params });
      return { rows: [{ total: 3, assigned: 2, unique_ids: 2 }] };
    },
  });

  const result = await repository.getConnectionIdentityAudit();

  assert.deepEqual(result, { total: 3, assigned: 2, unique_ids: 2 });
  assert.match(calls[0].statement, /COUNT\(connection\.account_id\)::int AS assigned/);
  assert.match(calls[0].statement, /DISTINCT \(connection\.source_type, connection\.account_id\)/);
  assert.match(calls[0].statement, /lifecycle_state, 'active'\) <> 'superseded'/);
});

test("连接列表返回全局账号展示名，同时保留旧账号名作为兼容字段", async () => {
  const calls = [];
  const repository = createBrowserSessionContainerRepository({
    async query(sql, params = []) {
      calls.push({ statement: String(sql).replace(/\s+/g, " ").trim(), params });
      return {
        rows: [{
          connection_id: 43,
          source_type: "compass",
          room_name: "吹风机直播间",
          account_name: "小号",
          account_id: 2,
          account_display_name: "吹风机小号",
        }],
      };
    },
  });

  const connections = await repository.listConnections();

  assert.equal(connections[0].account_name, "小号");
  assert.equal(connections[0].account_display_name, "吹风机小号");
  assert.match(calls[0].statement, /account\.display_name AS account_display_name/);
  assert.match(calls[0].statement, /LEFT JOIN live_accounts AS account ON account\.id = connection\.account_id/);
});

test("身份迁移预览在精确候选缺失时提供全部已确认账号供人工确认", async () => {
  const calls = [];
  const repository = createBrowserSessionContainerRepository({
    async query(sql, params = []) {
      calls.push({ statement: String(sql).replace(/\s+/g, " ").trim(), params });
      return { rows: [] };
    },
  });

  const result = await repository.previewIdentityMigrations({ sourceConnectionIds: [12, 12] });

  assert.deepEqual(result, []);
  assert.deepEqual(calls[0].params[0], [12]);
  assert.match(calls[0].statement, /'matchType', 'exact'/);
  assert.match(calls[0].statement, /'matchType', 'manual'/);
  assert.match(calls[0].statement, /FROM live_accounts AS account WHERE account.status = 'confirmed'/);
});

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
            connection_id: 81,
            source_type: "compass",
            room_name: "水泵直播间",
            account_name: "大号",
            container_id: "container-compass-big",
            owner_device_id: "device-compass-big",
          },
        ],
      };
    }
    if (statement.startsWith("INSERT INTO browser_session_connection_bindings")) return { rows: [{ connection_id: 81 }] };
    if (statement.startsWith("INSERT INTO browser_session_connection_aliases")) return { rows: [] };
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
          connection_id: 82,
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
          connection_id: 82,
          source_type: "compass",
          room_name: "水泵直播间",
          account_name: "大号",
          container_id: "container-compass-big",
          owner_device_id: "device-compass-big",
          reservation_token: null,
        }],
      };
    }
    if (statement.startsWith("INSERT INTO browser_session_connection_bindings")) return { rows: [{ connection_id: 82 }] };
    if (statement.startsWith("INSERT INTO browser_session_connection_aliases")) return { rows: [] };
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
    if (statement.includes("FROM browser_session_connection_bindings AS binding")) {
      assert.deepEqual(params, ["container-compass-big"]);
      return { rows: [] };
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

test("连接仓储读取连接、只允许原容器更新地址且不再公开容器迁移", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT connection.*,") && statement.includes("container.label AS container_label")) {
      assert.deepEqual(params, [false]);
      assert.match(statement, /account\.display_name AS account_display_name/);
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
  assert.equal(typeof repository.migrateConnection, "undefined");
  assert.equal(typeof repository.migrateConnectionWithBindingPolicy, "undefined");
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

test("repository no longer exposes proof-free legacy merge; atomic gate covers migration SQL", () => {
  const repository = createBrowserSessionContainerRepository({});
  assert.equal(repository.mergeLegacyDeviceIntoWorkstation, undefined);
  assert.equal(typeof repository.registerAuthenticatedInstallation, "function");
});
