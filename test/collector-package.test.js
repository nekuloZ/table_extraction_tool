const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { BROWSER_SESSION_AGENT_FILES } = require("../scripts/browser-session-agent");

const root = path.join(__dirname, "..");

test("同行采集终端提供 Electron 启动和 Windows NSIS 打包合同", () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const builder = fs.readFileSync(
    path.join(root, "desktop", "collector", "electron-builder.yml"),
    "utf8"
  );

  assert.match(packageJson.scripts["start:collector"], /electron desktop\/collector\/main\.js/);
  assert.match(packageJson.scripts["package:collector"], /electron-builder.*--win --x64/);
  assert.ok(packageJson.devDependencies.electron);
  assert.ok(packageJson.devDependencies["electron-builder"]);
  assert.match(builder, /target: nsis/);
  assert.match(builder, /oneClick: false/);
  assert.match(builder, /main: desktop\/collector\/main\.js/);
  assert.match(builder, /from: extensions\/qianchuan-material-capture/);
  assert.match(builder, /to: extension/);
  assert.ok(BROWSER_SESSION_AGENT_FILES.includes("collector-runtime-client.js"));
});
