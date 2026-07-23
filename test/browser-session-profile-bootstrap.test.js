const test = require("node:test");
const assert = require("node:assert/strict");

const ProfileBootstrap = require("../extensions/qianchuan-material-capture/browser-session-profile-bootstrap");

test("empty isolated container starts profile bootstrap instead of guessing a generic connection", () => {
  assert.deepEqual(
    ProfileBootstrap.resolveContainerOpenAction({ containerId: "container-a", status: {}, connections: [] }),
    { kind: "profile_bootstrap" }
  );
});

test("pending generic binding is resumed before collection bootstrap", () => {
  assert.deepEqual(
    ProfileBootstrap.resolveContainerOpenAction({
      containerId: "container-a",
      status: {
        pairing: { status: "pending", pairingUrl: "http://127.0.0.1:27890/browser-session-pair" },
        bindingIntent: { purpose: "connection_binding" },
      },
      connections: [],
    }),
    { kind: "resume_connection_pairing", url: "http://127.0.0.1:27890/browser-session-pair" }
  );
});

test("multiple generic connections require an explicit selection", () => {
  const connections = [
    { id: 2, sessionContainerId: "container-a", pageUrl: "https://compass.jinritemai.com/b", sourceType: "compass" },
    { id: 1, sessionContainerId: "container-a", pageUrl: "https://qianchuan.jinritemai.com/a", sourceType: "qianchuan" },
  ];
  const action = ProfileBootstrap.resolveContainerOpenAction({ containerId: "container-a", connections });
  assert.equal(action.kind, "select_connection");
  assert.deepEqual(action.connections.map((item) => item.id), [2, 1]);
  assert.deepEqual(
    ProfileBootstrap.resolveContainerOpenAction({ containerId: "container-a", connections, sourceId: "1" }),
    { kind: "open_connection", url: "https://qianchuan.jinritemai.com/a", source: connections[1] }
  );
});

test("profile bootstrap saves the isolated context and never claims a generic connection", async () => {
  const calls = [];
  const result = await ProfileBootstrap.completeProfileBootstrap({
    input: { containerId: "container-a", code: "code-a" },
    targetUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
    client: {
      async verifyPairing(input) {
        calls.push(["verify", input]);
        return { id: "container-a", label: "吹风机", mode: "isolated" };
      },
    },
    async saveContainerContext(container) {
      calls.push(["save", container]);
      return { context: { containerId: container.id } };
    },
    async updateTab(url) {
      calls.push(["open", url]);
    },
  });
  assert.equal(result.container.context.containerId, "container-a");
  assert.deepEqual(calls, [
    ["verify", { containerId: "container-a", code: "code-a", purpose: "profile_bootstrap" }],
    ["save", { id: "container-a", label: "吹风机", mode: "isolated" }],
    ["open", "https://buyin.jinritemai.com/dashboard/servicehall/daren-square"],
  ]);
});
