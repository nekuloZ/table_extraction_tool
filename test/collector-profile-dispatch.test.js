const test = require("node:test");
const assert = require("node:assert/strict");
const { createCollectionDispatcher } = require("../desktop/collector/collection-dispatcher");
const capability = "competitor-profile-confirmation-v1";
test("runtime opens saved homepage for enterprise and rejects invalid URL", () => {
  const { platformUrlForRun } = require("../desktop/collector/collector-runtime");
  const url = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1";
  assert.equal(platformUrlForRun({ pageRoute: "compass", targetSnapshot: { confirmedProfile: { profileUrl: url } } }), url);
  assert.throws(() => platformUrlForRun({ targetSnapshot: { confirmedProfile: { profileUrl: "https://example.com" } } }),
    { code: "PROFILE_DIRECT_INVALID_SNAPSHOT" });
});
test("direct probe is independent and expires before claim", async () => {
  const f = fixture();
  const claim = async () => { await f.dispatcher.claimForCollectionSession(f.remote); return f.claims.at(-1).pluginCapabilities; };
  await f.dispatcher.takeNextCollectionTask(f.input);
  assert.deepEqual(await claim(), []);
  await f.dispatcher.takeNextCollectionTask({ ...f.input, pluginCapabilities: ["competitor-profile-direct-v1"] });
  assert.deepEqual(await claim(), ["competitor-profile-direct-v1"]);
  f.advance(30000);
  assert.deepEqual(await claim(), []);
});
test("enterprise direct task dispatches to buyin only with current executor capability", async () => {
  const f = fixture(); f.setDirectWork();
  assert.equal((await f.dispatcher.takeNextCollectionTask({ ...f.input, pluginCapabilities: ["competitor-profile-direct-v1"] })).id, 4);
  const old = fixture(); old.setDirectWork();
  assert.equal(await old.dispatcher.takeNextCollectionTask(old.input), null);
  assert.equal(old.failures[0].errorCode, "PROFILE_DIRECT_UPGRADE_REQUIRED");
});
function fixture() {
  let time = 100000, work = null;
  const local = { containerId: "c1", remoteSessionId: 7, revision: 1, state: "ready" };
  const remote = { containerId: "c1", collectionSessionId: 7 };
  const claims = [], failures = [];
  const dispatcher = createCollectionDispatcher({
    now: () => new Date(time), normalizeText: v => String(v || "").trim(),
    collectionSessionProtocolVersion: 3,
    requireTerminalSession: async id => { if (id !== local.containerId) throw new Error("missing"); return local; },
    getActiveSessionWork: () => null, activeTasks: new Map(),
    findActiveSessionWork: predicate => work && predicate(work) ? work : null,
    request: async (_url, { body }) => { claims.push(body); return null; },
    collectionSessionRequestContext: () => ({ collectionSessionId: 7 }),
    executionCoordinator: { accept: async () => ({ accepted: true }) },
    failIdentityLookupTask: async (_id, value) => { failures.push(value); },
    failCollectionTask: async (_id, value) => { failures.push(value); },
    serializeTask: task => ({ id: task.run.id }), reportCollectionProgress: async () => {},
    notify: () => {},
  });
  const input = { containerId: "c1", collectionSessionId: 7, protocolVersion: 3, pageRoute: "buyin", pluginCapabilities: [capability],
    pageProfileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=p1", pageReady: true };
  return { dispatcher, local, remote, claims, failures, input,
    advance: ms => { time += ms; },
    setDirectWork: () => { work = { kind: "collect", state: "ready", session: remote,
      attempt: { id: "a1", revision: 1 }, run: { id: 4, pageRoute: "compass", targetSnapshot: { confirmedProfile: { profileUid: "p", profileUrl: input.pageProfileUrl } } } }; },
    setWork: () => { work = { kind: "identity_lookup", state: "ready", session: remote, attempt: { id: "a1", revision: 1 },
      lookup: { id: 3, purpose: "profile_confirmation", expectedIdentity: { targetKind: "creator" } } }; },
  };
}
test("claim requires fresh same-session same-revision probe", async () => {
  const f = fixture();
  const claim = async () => { await f.dispatcher.claimIdentityLookupForCollectionSession(f.remote); return f.claims.at(-1).pluginCapabilities; };
  assert.deepEqual(await claim(), []);
  await f.dispatcher.takeNextIdentityLookupTask(f.input);
  assert.deepEqual(await claim(), [capability]);
  f.advance(30000);
  assert.deepEqual(await claim(), []);
  await f.dispatcher.takeNextIdentityLookupTask(f.input);
  f.local.revision++;
  assert.deepEqual(await claim(), []);
  await f.dispatcher.takeNextIdentityLookupTask(f.input);
  await f.dispatcher.takeNextIdentityLookupTask({ ...f.input, pluginCapabilities: [] });
  assert.deepEqual(await claim(), []);
  await f.dispatcher.takeNextIdentityLookupTask({ ...f.input, collectionSessionId: 99 });
  assert.deepEqual(await claim(), []);
});
test("actual executor is rechecked before accepting final task", async () => {
  const f = fixture();
  f.setWork();
  assert.equal((await f.dispatcher.takeNextIdentityLookupTask(f.input)).id, 3);
  assert.equal(f.failures.length, 0);
  const old = fixture();
  old.setWork();
  assert.equal(await old.dispatcher.takeNextIdentityLookupTask({ ...old.input, pluginCapabilities: [] }), null);
  assert.equal(old.failures[0].errorCode, "PROFILE_CONFIRMATION_UPGRADE_REQUIRED");
});
