const test = require("node:test");
const assert = require("node:assert/strict");
const Runner = require("../extensions/qianchuan-material-capture/collector-task-runner");
const Controller = require("../extensions/qianchuan-material-capture/competitor-page-message-controller");
const capability = "competitor-profile-confirmation-v1";
test("direct capability requires loaded executor and fresh page metadata support", async () => {
  let available = true;
  for (const loaded of [false, true]) {
    const runner = Runner.create({ confirmProfileForLookup: async () => {}, captureCollectorTaskForTab: async () => {},
      supportsDirectProfile: () => loaded, ensureCollectorContentScript: async () => {},
      sendTabMessage: async () => ({ ok: true, capabilities: available ? [capability] : [] }) });
    available = true;
    assert.deepEqual(await runner.probeProfileConfirmationCapabilities({ id: 1 }),
      loaded ? [capability, "competitor-profile-direct-v1"] : [capability]);
    available = false;
    assert.deepEqual(await runner.probeProfileConfirmationCapabilities({ id: 1 }), []);
  }
});
test("terminal package retains shared URL module at its runtime require path", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.resolve(__dirname, "..");
  const config = fs.readFileSync(path.join(root, "desktop/collector/electron-builder.yml"), "utf8");
  assert.match(config, /- extensions\/qianchuan-material-capture\/competitor-profile-url\.js/);
  assert.equal(typeof require("../extensions/qianchuan-material-capture/competitor-profile-url").parsePersistentProfileUrl, "function");
});
test("page reports capability only when reader and URL contract are available", () => {
  for (const available of [undefined, false, true]) {
    let response;
    const controller = Controller.create({ hasProfileMetadataReader: available === undefined ? undefined : () => available });
    controller.handle({ type: "PROFILE_CONFIRMATION_CAPABILITIES" }, value => { response = value; });
    assert.deepEqual(response.capabilities, available === true ? [capability] : []);
  }
});
test("probe uses current tab response rather than plugin version or stale cached result", async () => {
  let response = { ok: true, capabilities: [capability] }, probes = 0;
  const runner = Runner.create({ confirmProfileForLookup: async () => {},
    ensureCollectorContentScript: async tab => { assert.equal(tab.id, 7); },
    sendTabMessage: async (id, message) => {
      assert.equal(id, 7); assert.equal(message.type, "PROFILE_CONFIRMATION_CAPABILITIES"); probes++;
      if (response instanceof Error) throw response;
      return response;
    } });
  for (const value of [{ ok: true, capabilities: [capability] }, { ok: true, capabilities: [] },
    { ok: true, capabilities: capability }, new Error("old content script")]) {
    response = value;
    assert.deepEqual(await runner.probeProfileConfirmationCapabilities({ id: 7 }),
      Array.isArray(value.capabilities) && value.capabilities.includes(capability) ? [capability] : []);
  }
  assert.equal(probes, 4);
  assert.deepEqual(await Runner.create().probeProfileConfirmationCapabilities({ id: 7 }), []);
});
