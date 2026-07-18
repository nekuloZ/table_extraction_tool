const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createBrowserSessionAgentBundle } = require("../scripts/package-browser-session-agent");

test("浏览器会话代理发布包内含 Native Host、内置运行时和一键安装入口", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "browser-session-agent-package-"));
  const sourceRoot = path.join(root, "source");
  const outputRoot = path.join(root, "output");
  await fs.mkdir(sourceRoot, { recursive: true });
  await fs.mkdir(outputRoot, { recursive: true });
  await fs.writeFile(path.join(outputRoot, "start-browser-session-agent.cmd"), "legacy", "utf8");
  await fs.writeFile(path.join(outputRoot, "stop-browser-session-agent.cmd"), "legacy", "utf8");
  await fs.writeFile(path.join(outputRoot, "install-browser-session-agent.vbs"), "legacy", "utf8");
  await fs.writeFile(path.join(sourceRoot, "browser-session-agent.js"), "agent", "utf8");
  await fs.writeFile(path.join(sourceRoot, "browser-session-launcher.js"), "launcher", "utf8");
  await fs.writeFile(path.join(sourceRoot, "browser-session-native-host.js"), "native-host", "utf8");
  await fs.writeFile(path.join(sourceRoot, "browser-session-workstation.js"), "workstation", "utf8");
  await fs.writeFile(path.join(root, "node.exe"), "runtime", "utf8");

  try {
    const bundle = await createBrowserSessionAgentBundle({
      outputRoot,
      sourceRoot,
      runtimePath: path.join(root, "node.exe"),
    });

    assert.equal(bundle.outputRoot, outputRoot);
    assert.equal(await fs.readFile(path.join(outputRoot, "node.exe"), "utf8"), "runtime");
    assert.equal(await fs.readFile(path.join(outputRoot, "browser-session-agent.js"), "utf8"), "agent");
    assert.equal(await fs.readFile(path.join(outputRoot, "browser-session-launcher.js"), "utf8"), "launcher");
    assert.equal(await fs.readFile(path.join(outputRoot, "browser-session-native-host.js"), "utf8"), "native-host");
    assert.equal(await fs.readFile(path.join(outputRoot, "browser-session-workstation.js"), "utf8"), "workstation");
    const installer = await fs.readFile(path.join(outputRoot, "install-browser-session-agent.cmd"), "utf8");
    assert.match(installer, /--install/);
    assert.match(installer, /chcp 65001/);
    assert.match(installer, /更新成功/);
    assert.match(installer, /pause/);
    assert.equal(await fs.readFile(path.join(outputRoot, "VERSION.txt"), "utf8"), "3.2.2\n");
    assert.match(await fs.readFile(path.join(outputRoot, "uninstall-browser-session-agent.cmd"), "utf8"), /NativeMessagingHosts/);
    assert.match(await fs.readFile(path.join(outputRoot, "README.txt"), "utf8"), /账号会话/);
    await assert.rejects(fs.access(path.join(outputRoot, "start-browser-session-agent.cmd")), { code: "ENOENT" });
    await assert.rejects(fs.access(path.join(outputRoot, "stop-browser-session-agent.cmd")), { code: "ENOENT" });
    await assert.rejects(fs.access(path.join(outputRoot, "install-browser-session-agent.vbs")), { code: "ENOENT" });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

const rootPackage = require("../package.json");

test("项目提供浏览器会话代理发布包命令", () => {
  assert.equal(rootPackage.scripts["package:browser-session-agent"], "node scripts/package-browser-session-agent.js");
});
