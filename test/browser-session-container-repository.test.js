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
      assert.deepEqual(params, ["install-compass-big", "container-compass-big", "0.1.22"]);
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
      assert.deepEqual(params, ["compass", "水泵直播间", "大号", "container-compass-big"]);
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
