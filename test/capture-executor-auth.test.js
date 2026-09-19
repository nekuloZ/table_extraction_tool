const test = require("node:test");
const assert = require("node:assert/strict");
const { createCaptureService } = require("../src/services/capture-service");
const { create } = require("../extensions/qianchuan-material-capture/capture-executor-controller");

test("executor registration rejects missing device proof before persistence", async () => {
  let writes = 0;
  const service = createCaptureService({ repository: {
    createExecutor: async () => { writes++; return { id: 1 }; },
  } });
  await assert.rejects(service.registerExecutor({ executorType: "qianchuan_material",
    roomName: "room", accountName: "account", connectionId: 1 }), { status: 401 });
  assert.equal(writes, 0);
});

for (const method of ["heartbeat", "claimTask", "uploadTask", "failTask"]) {
  test(method + " requires device proof in addition to executor secret", async () => {
    const service = createCaptureService({ repository: {
      getExecutorByCredential: async () => { assert.fail("must reject missing device proof before lookup"); },
    } });
    await assert.rejects(service[method]({ executorId: 1, secret: "fixture", taskId: 1 }), { status: 401 });
  });
}

test("plugin refuses registration without host credentials and preserves an active task", async () => {
  const storage = {};
  let requests = 0;
  const plugin = create({ executorKey: "executor", activeTaskKey: "task",
    normalizeBaseUrl: value => value,
    chrome: { storage: { local: { get: async () => storage }, sync: { set: async () => {} } } },
    resolveBrowserSessionWorkstation: async () => null,
    requestJson: async () => { requests++; throw new Error("must not request"); },
  });
  await assert.rejects(plugin.registerExecutor({ connectionId: 1 }), /设备凭据/);
  storage.task = { id: 1 };
  await assert.rejects(plugin.registerExecutor({ connectionId: 1 }), /未完成/);
  assert.equal(requests, 0);
  assert.equal(storage.task.id, 1);
});

test("plugin retains executor and active task when a report acknowledgement is lost", async () => {
  const storage = { executor: { id: 7, secret: "fixture-secret" }, task: { id: 11 } };
  const plugin = create({ executorKey: "executor", activeTaskKey: "task",
    resolveBrowserSessionWorkstation: async () => ({ id: "fixture-device", credential: "fixture-proof" }),
    chrome: { storage: { local: {
      get: async () => storage,
      remove: async keys => keys.forEach(key => delete storage[key]),
    } } },
    requestJson: async (_url, { body }) => {
      assert.equal(body.deviceId, "fixture-device");
      assert.equal(body.deviceCredential, "fixture-proof");
      throw new Error("fixture lost acknowledgement");
    },
  });
  for (const method of ["uploadTask", "failTask"]) {
    await assert.rejects(plugin[method]({ taskId: 11 }), /lost acknowledgement/);
    assert.equal(storage.executor.id, 7);
    assert.equal(storage.task.id, 11);
  }
});
