const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createBrowserSessionLauncher } = require("../scripts/browser-session-launcher");

test("绑定意图可幂等恢复、更新和取消，且不暴露配对码", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-binding-lifecycle-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    spawnProcess(_executable, args) {
      launches.push(args);
      return { unref() {} };
    },
  });

  try {
    await launcher.createContainer({ id: "container-compass-big", label: "罗盘大号" });
    const input = {
      containerId: "container-compass-big",
      targetUrl: "https://compass.jinritemai.com/",
      site: "compass",
      bindingIntent: {
        sourceType: "compass",
        roomName: "水泵直播间",
        accountName: "大号",
        accountId: 2,
        connectionId: 43,
      },
    };
    const first = await launcher.beginPairing(input);
    const resumed = await launcher.beginPairing(input);
    assert.equal(resumed.pairingUrl, first.pairingUrl);
    assert.equal(launches.length, 1);

    const pairingCode = new URL(first.pairingUrl).searchParams.get("__jarvis_pairing_code");
    const pending = await launcher.getBindingWizardStatus({ containerId: input.containerId });
    assert.equal(pending.pairing.status, "pending");
    assert.equal(pending.bindingIntent.roomName, "水泵直播间");
    assert.equal(pending.bindingIntent.accountId, 2);
    assert.equal(pending.bindingIntent.connectionId, 43);
    assert.equal(JSON.stringify(pending).includes(pairingCode), false);

    assert.equal((await launcher.verifyPairing({ containerId: input.containerId, code: pairingCode })).id, input.containerId);
    assert.equal((await launcher.verifyPairing({ containerId: input.containerId, code: pairingCode })).id, input.containerId);
    assert.equal((await launcher.getBindingWizardStatus({ containerId: input.containerId })).pairing.status, "verified");

    await launcher.updateBindingIntent({
      containerId: input.containerId,
      status: "claimed",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent",
    });
    assert.equal(
      (await launcher.getBindingWizardStatus({ containerId: input.containerId })).bindingIntent.pageUrl,
      "https://compass.jinritemai.com/screen/live/talent"
    );
    await launcher.cancelBindingIntent({ containerId: input.containerId });
    assert.equal((await launcher.getBindingWizardStatus({ containerId: input.containerId })).bindingIntent, null);
    assert.equal((await launcher.listContainers()).length, 1);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("配对码固定 10 分钟过期，过期后显式重试生成新码", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-binding-expiry-"));
  let currentTime = Date.parse("2026-07-17T04:00:00.000Z");
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    now: () => new Date(currentTime),
    spawnProcess() { return { unref() {} }; },
  });

  try {
    await launcher.createContainer({ id: "container-expiring", label: "过期测试" });
    const pairingInput = {
      containerId: "container-expiring",
      targetUrl: "https://compass.jinritemai.com/",
      site: "compass",
      bindingIntent: { sourceType: "compass", roomName: "水泵直播间", accountName: "小号" },
    };
    const first = await launcher.beginPairing(pairingInput);
    const firstCode = new URL(first.pairingUrl).searchParams.get("__jarvis_pairing_code");
    currentTime += 10 * 60 * 1000 + 1;
    await assert.rejects(
      () => launcher.verifyPairing({ containerId: pairingInput.containerId, code: firstCode }),
      /已过期/
    );
    assert.equal(
      (await launcher.getBindingWizardStatus({ containerId: pairingInput.containerId })).pairing.status,
      "expired"
    );
    const retried = await launcher.beginPairing({ ...pairingInput, retryPairing: true });
    assert.notEqual(new URL(retried.pairingUrl).searchParams.get("__jarvis_pairing_code"), firstCode);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});
