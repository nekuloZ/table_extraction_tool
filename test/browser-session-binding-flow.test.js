const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const extensionRoot = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const readExtension = (name) => fs.readFileSync(path.join(extensionRoot, name), "utf8");
const { buildBindingWizardView } = require(path.join(
  extensionRoot,
  "browser-session-binding-wizard-view.js"
));

test("闭环向导七种状态都有唯一主操作和固定三步", () => {
  const cases = {
    reserved: "start_pairing",
    pairing_pending: "check_status",
    pairing_expired: "retry_pairing",
    claiming: "check_status",
    claim_failed: "retry_claim",
    bound_pending_page: "open_session",
    ready: "open_session",
  };
  for (const [state, primaryAction] of Object.entries(cases)) {
    const view = buildBindingWizardView({ state, primaryAction }, {});
    assert.equal(view.state, state);
    assert.equal(view.primaryAction, primaryAction);
    assert.equal(view.steps.length, 3);
    assert.ok(view.primaryLabel);
  }
});

test("等待扩展超过 30 秒时显示持久帮助，认领失败显示服务端原因", () => {
  const waiting = buildBindingWizardView(
    { state: "pairing_pending", primaryAction: "check_status", showExtensionHelp: true },
    {}
  );
  assert.match(waiting.helpText, /30 秒/);
  assert.match(waiting.helpText, /最新版扩展/);

  const failed = buildBindingWizardView(
    { state: "claim_failed", primaryAction: "retry_claim", errorCode: "claim_network_failed" },
    { bindingIntent: { errorMessage: "HTTP 503" } }
  );
  assert.equal(failed.detail, "HTTP 503");
  assert.match(failed.errorText, /网络失败/);
});

test("数据连接抽屉只在可见前台进行 2 秒有限轮询，并可恢复和取消", () => {
  const content = readExtension("content-script.js");
  assert.match(content, /LIVE_DASHBOARD_BINDING_WIZARD_POLL_MS = 2 \* 1000/);
  assert.match(content, /LIVE_DASHBOARD_BINDING_WIZARD_TIMEOUT_MS = 10 \* 60 \* 1000/);
  assert.match(content, /document\.visibilityState !== "visible"/);
  assert.match(content, /drawer\.activeView !== "config"/);
  assert.match(content, /LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY/);
  assert.match(content, /BROWSER_SESSION_BINDING_STATUS/);
  assert.match(content, /BROWSER_SESSION_BINDING_RETRY/);
  assert.match(content, /BROWSER_SESSION_BINDING_CANCEL/);
  assert.match(content, /BROWSER_SESSION_BINDING_OPEN/);
  assert.match(content, /reservationToken/);
  assert.match(content, /reservationToken: liveDashboardBindingWizard\.reservationToken/);
  assert.match(content, /const reservationToken = String\(source\.reservationToken \|\| ""\)\.trim\(\)/);
  assert.match(content, /BROWSER_SESSION_CONTAINER_BEGIN_PAIRING[\s\S]*reservationToken,/);
  assert.match(content, /BROWSER_SESSION_BINDING_CANCEL[\s\S]*reservationToken: liveDashboardBindingWizard\.reservationToken/);
  assert.match(content, /let pairingError = null/);
  assert.match(content, /if \(pairingError\) throw pairingError/);
});

test("闭环向导满足固定三步、ARIA、sticky 主操作和窄屏单栏合同", () => {
  const content = readExtension("content-script.js");
  assert.match(content, /预留数据连接/);
  assert.match(content, /绑定独立会话/);
  assert.match(content, /连接实际页面/);
  assert.match(content, /aria-live=\\\"polite\\\"/);
  assert.match(content, /aria-current/);
  assert.match(content, /role=\\\"alert\\\"/);
  assert.match(content, /\.binding-wizard-actions\{position:sticky/);
  assert.match(content, /@media\(max-width:768px\)/);
  assert.match(content, /\.binding-wizard-actions\{grid-template-columns:1fr\}/);
});
