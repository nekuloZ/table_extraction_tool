const assert = require("node:assert/strict");
const test = require("node:test");

const {
  decideConnectionLease,
  normalizeBrowserSessionDevice,
} = require("../src/domain/browser-session-device");

test("设备登记只接受本机凭据，并默认进入待授权状态", () => {
  const device = normalizeBrowserSessionDevice({
    id: "device-operator-a",
    label: "运营电脑",
    credential: "local-secret-value",
  });

  assert.deepEqual(device, {
    id: "device-operator-a",
    label: "运营电脑",
    credential: "local-secret-value",
    status: "pending",
  });
  assert.throws(
    () => normalizeBrowserSessionDevice({ id: "device-operator-a", label: "运营电脑" }),
    /设备凭据/
  );
});

test("租约只允许当前设备续约，过期后才允许另一设备接管", () => {
  const now = new Date("2026-07-11T03:00:00.000Z");
  const active = {
    deviceId: "device-a",
    expiresAt: "2026-07-11T03:02:00.000Z",
  };

  assert.deepEqual(
    decideConnectionLease({ existing: active, deviceId: "device-a", now, ttlMs: 120000 }),
    { status: "renew", expiresAt: "2026-07-11T03:02:00.000Z" }
  );
  assert.deepEqual(
    decideConnectionLease({ existing: active, deviceId: "device-b", now, ttlMs: 120000 }),
    {
      status: "conflict",
      expiresAt: "2026-07-11T03:02:00.000Z",
    }
  );
  assert.deepEqual(
    decideConnectionLease({
      existing: active,
      deviceId: "device-b",
      now: new Date("2026-07-11T03:02:01.000Z"),
      ttlMs: 120000,
    }),
    { status: "acquire", expiresAt: "2026-07-11T03:04:01.000Z" }
  );
});

test("同一设备的另一个会话不能续约正在使用的采集通道", () => {
  const now = new Date("2026-09-24T03:00:00.000Z");
  const existing = {
    deviceId: "device-a",
    containerId: "container-one",
    expiresAt: "2026-09-24T03:02:00.000Z",
  };
  assert.deepEqual(
    decideConnectionLease({ existing, deviceId: "device-a", containerId: "container-two", now, ttlMs: 120000 }),
    { status: "conflict", expiresAt: "2026-09-24T03:02:00.000Z" }
  );
  assert.deepEqual(
    decideConnectionLease({ existing, deviceId: "device-a", containerId: "container-one", now, ttlMs: 120000 }),
    { status: "renew", expiresAt: "2026-09-24T03:02:00.000Z" }
  );
});
