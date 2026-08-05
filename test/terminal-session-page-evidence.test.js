const assert = require("node:assert/strict");
const test = require("node:test");

const {
  classify,
} = require("../extensions/qianchuan-material-capture/terminal-session-page-evidence");

test("页面证据仅把真实登录页归为登录失效", () => {
  assert.deepEqual(classify({ isLoginPage: true, isAccessDenied: true }), {
    evidence: "login_page",
    reason: "login_page",
  });
  assert.equal(classify({ isBuyinPage: true }).evidence, "ready_page");
  assert.equal(classify({ isCompassCompetitorRankPage: true }).evidence, "ready_page");
  assert.equal(classify({ isAccessDenied: true }).evidence, "unknown");
  assert.equal(classify({ isWorkbenchMismatch: true }).evidence, "unknown");
  assert.equal(classify({}).evidence, "unknown");
});
