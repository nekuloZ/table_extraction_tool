const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const request = require("supertest");

const {
  cancelPendingBinding,
  prepareContainerDeletion,
} = require("../extensions/qianchuan-material-capture/browser-session-binding-cancellation");
const { createApp } = require("../src/app");
const {
  hashBrowserSessionCredential,
} = require("../src/domain/browser-session-device");
const {
  createBrowserSessionContainerRepository,
} = require("../src/db/repositories/browser-session-container-repository");
const {
  createBrowserSessionContainersRouter,
} = require("../src/routes/browser-session-containers");
const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");
const { createBrowserSessionLauncher } = require("../scripts/browser-session-launcher");
const { createFakePool } = require("../test-support/fake-pool.cjs");

const scope = {
  sourceType: "shop",
  roomName: "吹风机直播间",
  accountName: "大号",
};

test("取消绑定先撤销服务端预留，本机会话已删除时仍视为成功", async () => {
  const calls = [];
  const result = await cancelPendingBinding({
    containerId: "session-shop-big",
    scope: { ...scope, reservationToken: "reservation-current" },
    async cancelReservation(input) {
      calls.push(["server", input]);
      return { status: "cancelled" };
    },
    client: {
      async cancelBindingIntent(input) {
        calls.push(["local", input]);
        throw new Error("浏览器容器尚未登记");
      },
    },
  });

  assert.deepEqual(calls.map(([type]) => type), ["server", "local"]);
  assert.equal(calls[0][1].reservationToken, "reservation-current");
  assert.equal(result.cancelled, true);
  assert.equal(result.local.missingContainer, true);
});

test("账号级预留取消不要求历史直播间名，并保留规范连接 ID", async () => {
  const calls = [];
  await cancelPendingBinding({
    containerId: "session-fan-small",
    scope: {
      sourceType: "compass",
      accountName: "小号",
      accountId: 2,
      connectionId: 43,
      reservationToken: "reservation-current",
    },
    async cancelReservation(input) { calls.push(["server", input]); return { status: "cancelled" }; },
    client: {
      async cancelBindingIntent(input) { calls.push(["local", input]); return { cancelled: true }; },
    },
  });

  assert.deepEqual(calls, [
    ["server", {
      sourceType: "compass",
      roomName: "",
      accountName: "小号",
      accountId: 2,
      connectionId: 43,
      reservationToken: "reservation-current",
    }],
    ["local", { containerId: "session-fan-small" }],
  ]);
});

test("删除独立会话前阻止仍有正式绑定的数据连接", async () => {
  await assert.rejects(
    () => prepareContainerDeletion({
      containerId: "session-shop-big",
      client: {
        async getBindingWizardStatus() {
          throw new Error("不应读取待绑定状态");
        },
      },
      async listConnections() {
        return [{
          ...scope,
          bindingStatus: "bound",
          sessionContainerId: "session-shop-big",
        }];
      },
      async cancelReservation() {
        throw new Error("不应取消正式绑定");
      },
    }),
    (error) => error.code === "container_has_bound_connections" && /先解绑/.test(error.message)
  );
});

test("删除只有待绑定意图的会话时先清服务端预留再清本机意图", async () => {
  const calls = [];
  const result = await prepareContainerDeletion({
    containerId: "session-shop-big",
    client: {
      async getBindingWizardStatus() {
        calls.push("status");
        return { bindingIntent: scope };
      },
      async cancelBindingIntent() {
        calls.push("local");
        return { cancelled: true };
      },
    },
    async listConnections() {
      calls.push("connections");
      return [{ ...scope, bindingStatus: "unbound", sessionContainerId: "" }];
    },
    async cancelReservation() {
      calls.push("server");
      return { status: "cancelled" };
    },
  });

  assert.deepEqual(calls, ["connections", "status", "server", "local"]);
  assert.equal(result.ready, true);
  assert.equal(result.cancelledPendingBinding, true);
});

test("本机容器已删除后取消绑定意图保持幂等", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-orphan-recovery-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    spawnProcess() {
      return { unref() {} };
    },
  });

  try {
    await launcher.createContainer({ id: "session-shop-big", label: "抖店大号" });
    await launcher.beginPairing({
      containerId: "session-shop-big",
      pairingBaseUrl: "http://159.75.92.235:27890/browser-session-pair",
      site: "shop",
      bindingIntent: scope,
    });
    await launcher.deleteContainer("session-shop-big");

    const first = await launcher.cancelBindingIntent({ containerId: "session-shop-big" });
    const second = await launcher.cancelBindingIntent({ containerId: "session-shop-big" });
    assert.equal(first.cancelled, true);
    assert.equal(first.missingContainer, true);
    assert.equal(second.cancelled, true);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("连接仓储取消当前设备拥有的未绑定预留时保留不可认领围栏", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["shop", "吹风机直播间", "大号"]);
      return { rows: [{
        source_type: "shop",
        room_name: "吹风机直播间",
        account_name: "大号",
        container_id: null,
        owner_device_id: "device-one",
        reservation_token: "reservation-current",
        reservation_state: "reserved",
      }] };
    }
    if (statement.startsWith("UPDATE browser_session_connections")) {
      assert.deepEqual(params, ["shop", "吹风机直播间", "大号", "device-one"]);
      assert.match(statement, /reservation_state = 'cancelled'/);
      return { rows: [{
        source_type: "shop",
        room_name: "吹风机直播间",
        account_name: "大号",
        container_id: null,
        owner_device_id: null,
        reservation_state: "cancelled",
      }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.cancelConnectionReservation({
    ...scope,
    deviceId: "device-one",
    reservationToken: "reservation-current",
  });

  assert.equal(result.status, "cancelled");
  assert.equal(fake.released, true);
});

test("删除 Profile 初始化意图时只清本机状态，不要求数据连接范围", async () => {
  const calls = [];
  const result = await prepareContainerDeletion({
    containerId: "session-buyin-main",
    client: {
      async getBindingWizardStatus() {
        calls.push("status");
        return { bindingIntent: { purpose: "profile_bootstrap", site: "buyin" } };
      },
      async cancelBindingIntent(input) {
        calls.push(["local", input]);
        return { cancelled: true };
      },
    },
    async listConnections() {
      calls.push("connections");
      return [];
    },
    async cancelReservation() {
      throw new Error("Profile 初始化不应取消服务端数据连接预留");
    },
  });

  assert.deepEqual(calls, ["connections", "status", ["local", { containerId: "session-buyin-main" }]]);
  assert.equal(result.ready, true);
  assert.equal(result.cancelledPendingBinding, true);
  assert.equal(result.localOnly, true);
});

test("取消不能撤销同一电脑后来重新预留的数据连接", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT * FROM browser_session_connections")) {
      assert.deepEqual(params, ["shop", "吹风机直播间", "大号"]);
      return {
        rows: [{
          source_type: "shop",
          room_name: "吹风机直播间",
          account_name: "大号",
          container_id: null,
          owner_device_id: "device-one",
          reservation_token: "reservation-new",
          reservation_state: "reserved",
        }],
      };
    }
    if (statement.startsWith("UPDATE browser_session_connections")) {
      throw new Error("a stale cancellation must not mutate a newer reservation");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createBrowserSessionContainerRepository(fake.pool);

  const result = await repository.cancelConnectionReservation({
    ...scope,
    deviceId: "device-one",
    reservationToken: "reservation-old",
  });

  assert.equal(result.status, "stale_reservation");
  assert.equal(fake.released, true);
});

test("取消预留 API 校验设备归属并保持重复调用幂等", async () => {
  const reservations = new Map([["shop|吹风机直播间|大号", {
    source_type: "shop",
    room_name: "吹风机直播间",
    account_name: "大号",
    container_id: null,
    owner_device_id: "device-one",
  }]]);
  const repository = {
    async getInstallation(id) {
      return id === "install-one" ? { id, device_id: "device-one" } : null;
    },
    async getDevice(id) {
      return id === "device-one"
        ? {
            id,
            status: "authorized",
            credential_hash: hashBrowserSessionCredential("secret-one"),
          }
        : null;
    },
    async cancelConnectionReservation(input) {
      const key = [input.sourceType, input.roomName, input.accountName].join("|");
      const connection = reservations.get(key) || null;
      if (!connection) return { status: "absent", connection: null };
      reservations.delete(key);
      return { status: "cancelled", connection };
    },
  };
  const service = createBrowserSessionContainerService({ repository });
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }),
  });
  const payload = {
    ...scope,
    installationId: "install-one",
    deviceCredential: "secret-one",
  };

  await request(app)
    .post("/api/browser-sessions/connections/reservations/cancel")
    .send(payload)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.status, "cancelled"));
  await request(app)
    .post("/api/browser-sessions/connections/reservations/cancel")
    .send(payload)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.status, "already_absent"));
});
