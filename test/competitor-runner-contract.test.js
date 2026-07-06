const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");

function readRepoFile(...parts) {
  return fs.readFileSync(path.join(repoRoot, ...parts), "utf8");
}

test("同行对比页提供本机登录和执行入口", () => {
  const view = readRepoFile(
    "frontend",
    "dashboard",
    "src",
    "views",
    "CompetitorsView.jsx"
  );

  assert.match(view, /LOCAL_EXECUTOR_BASE = "http:\/\/127\.0\.0\.1:27891"/);
  assert.match(view, /当前浏览器采集/);
  assert.match(view, /Kimi WebBridge/);
  assert.match(view, /\/webbridge\/health/);
  assert.match(view, /\/webbridge\/open/);
  assert.match(view, /\/webbridge\/scrape/);
  assert.match(view, /登录 buyin/);
  assert.match(view, /执行一次采集/);
  assert.match(view, /buyin-competitor-runner\.py --server/);
});

test("buyin 执行器暴露本机助手服务", () => {
  const runner = readRepoFile("scripts", "buyin-competitor-runner.py");

  assert.match(runner, /KIMI_WEBBRIDGE_BASE = "http:\/\/127\.0\.0\.1:10086"/);
  assert.match(runner, /DEFAULT_ASSISTANT_PORT = 27891/);
  assert.match(runner, /ThreadingHTTPServer/);
  assert.match(runner, /Access-Control-Allow-Origin/);
  assert.match(runner, /Access-Control-Allow-Private-Network/);
  assert.match(runner, /path == "\/webbridge\/health"/);
  assert.match(runner, /path == "\/webbridge\/open"/);
  assert.match(runner, /path == "\/webbridge\/scrape"/);
  assert.match(runner, /run_webbridge_capture/);
  assert.match(runner, /path == "\/login"/);
  assert.match(runner, /path == "\/run-once"/);
  assert.match(runner, /parser\.add_argument\("--serve"/);
});
