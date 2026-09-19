const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCollectorRuntime } = require("../desktop/collector/collector-runtime");
const { createTerminalSessionRegistry } = require("../desktop/collector/terminal-session-registry");
const { createBrowserSessionLauncher, buildChromeLaunchArgs } = require("../scripts/browser-session-launcher");

const confirmation = "competitor-profile-confirmation-v1";
const direct = "competitor-profile-direct-v1";
const profileUrl = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=fixture-profile";
async function fixture(t, kind = "collect", targetKind = "enterprise", options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-dispatch-gate-"));
  let runtime;
  t.after(async () => {
    await runtime?.stop();
    await fs.rm(root, { recursive: true, force: true });
  });
  let time = Date.parse("2026-09-19T00:00:00Z");
  const now = () => new Date(time);
  const state = { opens: [], claims: [], failures: [], queued: true, claimed: false, error: null, openError: null };
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(root, "containers.json"), profileRoot: path.join(root, "profiles"),
    chromePath: "fixture-browser.exe", isolatedBrowserPath: "fixture-browser.exe", extensionPath: "", platform: "win32",
    execFile(_file, _args, _options, callback) { callback(null, "123\n", ""); },
    spawnProcess(file, args) {
      if (state.openError) throw state.openError;
      state.opens.push({ file, args });
      return { unref() {} };
    },
  });
  await launcher.createContainer({ id: "session-11", label: "Fixture session" });
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "registry.json"), now });
  await registry.load();
  await registry.upsertSession({
    containerId: "session-11", label: "Fixture session", installationId: "fixture-device",
    deviceCredential: "fixture-credential", remoteSessionId: 11, state: "ready",
  });
  const capability = kind === "collect" ? direct : confirmation;
  const claimRoute = kind === "collect" ? "/runs/claim" : "/identity-lookups/claim";
  const requiredCode = kind === "collect" ? "PROFILE_DIRECT_UPGRADE_REQUIRED" : "PROFILE_CONFIRMATION_UPGRADE_REQUIRED";
  runtime = createCollectorRuntime({
    agentRoot: root, apiBaseUrl: "http://127.0.0.1:1", bridgePort: 0, now, ...options,
    terminalSessionRegistry: registry, browserLauncher: launcher,
    setIntervalFn: () => ({ unref() {} }), clearIntervalFn() {},
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      let data = {};
      if (url.endsWith("/claim")) {
        data = null;
        if (url.endsWith(claimRoute)) {
          state.claims.push(body);
          assert.equal(body.installationId, "fixture-device");
          assert.equal(body.deviceCredential, "fixture-credential");
          assert.equal(body.protocolVersion, 3);
          assert.equal(options.headers?.Cookie, undefined);
          if (state.error) return { ok: false, status: 409, async json() { return { error: "fixture rejection", code: state.error }; } };
          if (state.queued && !state.claimed) {
            if (!body.pluginCapabilities?.includes(capability)) {
              return { ok: false, status: 409, async json() { return { error: "capability missing", code: requiredCode }; } };
            }
            state.claimed = true;
            data = {
              id: kind === "collect" ? 201 : 301, collectionSessionId: 11, claimToken: "fixture-claim",
              pageRoute: targetKind === "creator" ? "buyin" : "compass",
              targetSnapshot: { targetKind, confirmedProfile: { profileUrl, pageUid: "fixture-profile" } },
              purpose: "profile_confirmation", expectedIdentity: { targetKind }, accountName: "Fixture target",
            };
          }
        }
      }
      if (url.endsWith("/fail")) state.failures.push(body);
      return { ok: true, status: 200, async json() { return { data }; } };
    },
  });
  const input = { containerId: "session-11", collectionSessionId: 11, protocolVersion: 3,
    pluginCapabilities: [capability], pageRoute: kind === "collect" || targetKind === "creator" ? "buyin" : "compass",
    pageReady: true, pageProfileUrl: profileUrl };
  const take = value => kind === "collect" ? runtime.takeNextCollectionTask(value) : runtime.takeNextIdentityLookupTask(value);
  const bootstrap = async () => {
    // The actual page poll advertises capability before a task is issued.
    await take(input);
    await runtime.poll();
    assert.equal(state.claimed, true);
    assert.equal(registry.getExecutionSessionByContainer("session-11").state, "busy");
    assert.equal(runtime.getStatus().activeTasks[0].state, "ready");
  };
  return { runtime, registry, launcher, state, root, input, take, bootstrap, advance: ms => { time += ms; } };
}

test("reuseWindow removes only --new-window; default launch stays unchanged", () => {
  const input = { userDataDir: "C:/fixture/profile", extensionPath: "C:/fixture/extension", background: true, url: profileUrl };
  const normal = buildChromeLaunchArgs(input);
  assert.ok(normal.includes("--new-window"));
  assert.deepEqual(buildChromeLaunchArgs({ ...input, reuseWindow: true }), normal.filter(arg => arg !== "--new-window"));
  assert.deepEqual(buildChromeLaunchArgs({ ...input, reuseWindow: false }), normal);
});

for (const kind of ["collect", "identity_lookup"]) {
  for (const target of ["enterprise", "creator"]) {
    test(kind + "/" + target + ": preparation and busy acceptance use actual registry, coordinator and launcher", async t => {
      const f = await fixture(t, kind, target);
      await f.runtime.start();
      assert.equal(f.state.claimed, false);
      assert.equal(f.registry.listAttempts().length, 0, "preparation cannot issue an attempt");
      assert.equal(f.runtime.getStatus().activeTasks.length, 0);
      assert.equal(f.state.opens.length, 1, "missing page capability opens the bound session");
      assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_PREPARING");
      await f.runtime.poll();
      assert.equal(f.state.opens.length, 1, "poll must not repeatedly open windows");
      await f.bootstrap();
      assert.equal(f.state.opens.length, 2, "prepared profile is reused to navigate to task");
      for (const open of f.state.opens) {
        assert.equal(open.args.includes("--new-window"), false);
        assert.ok(open.args.includes("--user-data-dir=" + path.join(f.root, "profiles", "session-11")));
      }
      if (kind === "collect") assert.equal(f.state.opens[1].args.at(-1), profileUrl);
      assert.ok(await f.take(f.input), "busy session must accept the current capable plugin");
      assert.equal(f.runtime.getStatus().activeTasks[0].state, "collecting");
      assert.equal(f.registry.listAttempts()[0].state, "accepted");
      assert.equal(f.state.failures.length, 0);
      assert.equal(await f.take(f.input), null, "same issued task is accepted at most once");
      await f.runtime.poll();
      assert.equal(f.state.opens.length, 2);
    });
  }
  test(kind + ": preparation timeout and five-minute retry are bounded", async t => {
    const f = await fixture(t, kind);
    await f.runtime.start();
    assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_PREPARING");
    f.advance(60000);
    await f.runtime.poll();
    assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_TIMEOUT");
    assert.equal(f.state.opens.length, 1);
    f.advance(240000);
    await f.runtime.poll();
    assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_PREPARING");
    assert.equal(f.state.opens.length, 2);
    assert.equal(f.registry.listAttempts().length, 0);
  });
  test(kind + ": busy does not waive missing executor capability", async t => {
    const f = await fixture(t, kind);
    await f.runtime.start();
    await f.bootstrap();
    assert.equal(await f.take({ ...f.input, pluginCapabilities: [] }), null);
    assert.equal(f.state.failures.length, 1);
    assert.equal(f.state.failures[0].errorCode, kind === "collect" ? "PROFILE_DIRECT_UPGRADE_REQUIRED" : "PROFILE_CONFIRMATION_UPGRADE_REQUIRED");
    assert.equal(f.runtime.getStatus().activeTasks.length, 0);
  });
}
test("empty queue or unrelated service refusal must not open a browser", async t => {
  const f = await fixture(t);
  f.state.queued = false;
  await f.runtime.start();
  assert.equal(f.state.opens.length, 0);
  f.state.error = "DEVICE_REVOKED";
  await f.runtime.poll();
  assert.equal(f.state.opens.length, 0);
  assert.equal(f.registry.listAttempts().length, 0);
  assert.equal(f.runtime.getStatus().lastError.code, "DEVICE_REVOKED");
});
test("preparation open failure is explicit and does not issue or repeatedly launch", async t => {
  const f = await fixture(t);
  f.state.openError = Error("fixture spawn failed");
  await f.runtime.start();
  assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_OPEN_FAILED");
  f.state.openError = null;
  await f.runtime.poll();
  assert.equal(f.runtime.getStatus().lastError.code, "PROFILE_PROBE_OPEN_FAILED");
  assert.equal(f.state.opens.length, 0);
  assert.equal(f.registry.listAttempts().length, 0);
});

test("dispatch-confirmation retry also reuses the isolated profile without issuing another attempt", async t => {
  const f = await fixture(t, "collect", "enterprise", { dispatchConfirmMs: 1000 });
  await f.runtime.start();
  await f.bootstrap();
  const deadline = Date.now() + 5000;
  while (f.state.opens.length < 3 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(f.state.opens.length, 3, "one bounded dispatch retry must open");
  assert.equal(f.state.opens[2].args.includes("--new-window"), false);
  assert.equal(f.state.opens[2].args.at(-1), profileUrl);
  assert.equal(f.registry.listAttempts().length, 1);
  assert.ok(await f.take(f.input));
  assert.equal(f.state.failures.length, 0);
});
