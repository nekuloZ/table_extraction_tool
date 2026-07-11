const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createBrowserSessionAgentBundle } = require("../scripts/package-browser-session-agent");

test("浏览器会话代理发布包内含自带运行时、代理脚本和一键安装入口", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "browser-session-agent-package-"));
  const sourceRoot = path.join(root, "source");
  const outputRoot = path.join(root, "output");
  await fs.mkdir(sourceRoot, { recursive: true });
  await fs.writeFile(path.join(sourceRoot, "browser-session-agent.js"), "agent", "utf8");
  await fs.writeFile(path.join(sourceRoot, "browser-session-launcher.js"), "launcher", "utf8");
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
    assert.match(await fs.readFile(path.join(outputRoot, "install-browser-session-agent.cmd"), "utf8"), /node\.exe/);
    assert.match(await fs.readFile(path.join(outputRoot, "install-browser-session-agent.cmd"), "utf8"), /--install/);
    const vbs = await fs.readFile(path.join(outputRoot, "install-browser-session-agent.vbs"), "utf8");
    assert.match(vbs, /WScript\.Shell/);
    assert.match(vbs, /browser-session-agent\.js/);
    assert.match(vbs, /--install/);
    assert.match(vbs, /0, True/);
    const stopCmd = await fs.readFile(path.join(outputRoot, "stop-browser-session-agent.cmd"), "utf8");
    assert.match(stopCmd, /netstat/);
    assert.match(stopCmd, /taskkill/);
    assert.match(stopCmd, /:17891/);
    const uninstallCmd = await fs.readFile(path.join(outputRoot, "uninstall-browser-session-agent.cmd"), "utf8");
    assert.match(uninstallCmd, /reg delete/);
    assert.match(uninstallCmd, /BrowserSessionAgent/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

const rootPackage = require("../package.json");

test("项目提供浏览器会话代理发布包命令", () => {
  assert.equal(rootPackage.scripts["package:browser-session-agent"], "node scripts/package-browser-session-agent.js");
});