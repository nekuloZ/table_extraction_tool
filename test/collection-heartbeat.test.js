const assert = require("node:assert/strict");
const test = require("node:test");
const { createCollectionHeartbeat } = require("../desktop/collector/collection-heartbeat");
const session = (id, state = "needs_login") => ({ containerId: `container-${id}`, remoteSessionId: id, installationId: "device", deviceCredential: "credential", protocolVersion: 3, state });
const ack = (id) => ({ accepted: true, collectionSessionId: id, containerId: `container-${id}`, receivedAt: "2026-09-07T06:00:00.000Z" });

test("心跳不依赖登录或 revision；无正确回执不宣称连接，失败十五秒后重试", async () => {
  let time = Date.parse("2026-09-07T06:00:00.000Z");
  let succeeds = false;
  const calls = [];
  const heartbeat = createCollectionHeartbeat({ listSessions: () => [session(1)], now: () => new Date(time), request: async (url, options) => {
    calls.push({ url, options });
    return succeeds ? ack(1) : ack(2);
  } });
  await heartbeat.poll();
  assert.equal(heartbeat.status("container-1").connected, false);
  assert.equal(heartbeat.status("container-1").code, "HEARTBEAT_ACK_INVALID");
  assert.equal(calls[0].options.signal instanceof AbortSignal, true);
  assert.deepEqual(Object.keys(calls[0].options.body).sort(), ["collectionSessionId", "containerId", "deviceCredential", "deviceId", "protocolVersion"]);
  time += 14999;
  await heartbeat.poll();
  assert.equal(calls.length, 1);
  succeeds = true;
  time += 1;
  await heartbeat.poll();
  assert.equal(heartbeat.status("container-1").connected, true);
  assert.equal(heartbeat.status("container-1").receivedAt, ack(1).receivedAt);
  time += 29999;
  await heartbeat.poll();
  assert.equal(calls.length, 2);
  time += 1;
  await heartbeat.poll();
  assert.equal(calls.length, 3);
});

test("断网不缓存旧心跳；退役不再上报，一个会话异常不影响另一个确认", async () => {
  let list = [session(1), session(2, "busy"), session(3, "retired")];
  const calls = [];
  const heartbeat = createCollectionHeartbeat({ listSessions: () => list, request: async (_url, { body }) => {
    calls.push(body.collectionSessionId);
    if (body.collectionSessionId === 1) throw new Error("network unavailable");
    return ack(2);
  } });
  await heartbeat.poll();
  assert.deepEqual(calls, [1, 2]);
  assert.equal(heartbeat.status("container-1").connected, false);
  assert.equal(heartbeat.status("container-2").connected, true);
  list = [];
  await heartbeat.poll();
  assert.equal(heartbeat.status("container-2").receivedAt, null);
});

test("重复 tick 合并在途请求，慢会话不会阻止另一会话确认", async () => {
  let release;
  let calls = 0;
  const heartbeat = createCollectionHeartbeat({ listSessions: () => [session(1), session(2)], request: async (_url, { body }) => {
    calls += 1;
    if (body.collectionSessionId === 1) await new Promise((resolve) => { release = resolve; });
    return ack(body.collectionSessionId);
  } });
  const first = heartbeat.poll();
  const second = heartbeat.poll();
  await new Promise(setImmediate);
  assert.equal(first, second);
  assert.equal(calls, 2);
  assert.equal(heartbeat.status("container-2").connected, true);
  release();
  await first;
});
