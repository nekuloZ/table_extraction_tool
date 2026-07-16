const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  loadOrCreateBrowserSessionWorkstationIdentity,
} = require("../scripts/browser-session-workstation");

test("浏览器会话代理在整台电脑上复用稳定身份", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "browser-session-workstation-"));
  const identityPath = path.join(root, "workstation-identity.json");
  let uuidCalls = 0;
  try {
    const first = await loadOrCreateBrowserSessionWorkstationIdentity({
      identityPath,
      hostname: () => "OPS-PC",
      randomUUID: () => `fixed-${++uuidCalls}`,
      randomBytes: () => Buffer.from("0123456789abcdef0123456789abcdef", "hex"),
    });
    const second = await loadOrCreateBrowserSessionWorkstationIdentity({
      identityPath,
      hostname: () => "CHANGED-NAME",
      randomUUID: () => `fixed-${++uuidCalls}`,
      randomBytes: () => Buffer.from("ffffffffffffffffffffffffffffffff", "hex"),
    });

    assert.deepEqual(second, first);
    assert.equal(first.id, "workstation-fixed-1");
    assert.equal(first.label, "OPS-PC");
    assert.equal(first.credential, "0123456789abcdef0123456789abcdef");
    assert.equal(uuidCalls, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("损坏的电脑身份文件不会被静默替换", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "browser-session-workstation-invalid-"));
  const identityPath = path.join(root, "workstation-identity.json");
  try {
    await fs.writeFile(identityPath, "{}", "utf8");
    await assert.rejects(
      () => loadOrCreateBrowserSessionWorkstationIdentity({ identityPath }),
      /电脑身份文件损坏/
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
