const assert = require("node:assert/strict");
const test = require("node:test");

const {
  BINDING_WIZARD_STATES,
  deriveBindingWizardState,
  normalizeBindingWizardErrorCode,
  shouldPollBindingWizard,
} = require("../extensions/qianchuan-material-capture/browser-session-binding-wizard-state");

const NOW = Date.parse("2026-07-17T04:00:00.000Z");

test("绑定向导从事实推导七种稳定状态", () => {
  const cases = [
    [{ reservation: { status: "reserved" } }, "reserved"],
    [{ pairing: { status: "pending", expiresAt: "2026-07-17T04:10:00.000Z" } }, "pairing_pending"],
    [{ pairing: { status: "pending", expiresAt: "2026-07-17T03:59:59.000Z" } }, "pairing_expired"],
    [{ bindingIntent: { status: "claiming" } }, "claiming"],
    [{ bindingIntent: { status: "claim_failed", errorCode: "connection_conflict" } }, "claim_failed"],
    [{ connection: { bindingStatus: "bound", pageUrl: "" } }, "bound_pending_page"],
    [{ connection: { bindingStatus: "bound", pageUrl: "https://compass.jinritemai.com/screen/live" } }, "ready"],
  ];

  for (const [facts, expected] of cases) {
    assert.equal(deriveBindingWizardState(facts, { now: NOW }).state, expected);
  }
  assert.deepEqual(new Set(cases.map(([, state]) => state)), new Set(BINDING_WIZARD_STATES));
});

test("最终连接事实优先于过期的本机中间状态", () => {
  const result = deriveBindingWizardState({
    pairing: { status: "pending", expiresAt: "2026-07-17T03:00:00.000Z" },
    bindingIntent: { status: "claim_failed", errorCode: "claim_network_failed" },
    connection: {
      bindingStatus: "bound",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent",
    },
  }, { now: NOW });

  assert.equal(result.state, "ready");
  assert.equal(result.primaryAction, "open_session");
  assert.equal(result.errorCode, "");
});

test("错误只暴露稳定错误码，轮询仅覆盖进行中状态", () => {
  assert.equal(normalizeBindingWizardErrorCode({ code: "connection_already_bound" }), "connection_conflict");
  assert.equal(normalizeBindingWizardErrorCode({ code: "browser_session_agent_not_installed" }), "native_agent_unavailable");
  assert.equal(normalizeBindingWizardErrorCode(new Error("network timeout")), "claim_network_failed");

  for (const state of ["pairing_pending", "claiming", "claim_failed", "bound_pending_page"]) {
    assert.equal(shouldPollBindingWizard(state), true);
  }
  for (const state of ["reserved", "pairing_expired", "ready"]) {
    assert.equal(shouldPollBindingWizard(state), false);
  }
});

test("扩展等待超过 30 秒后才显示帮助提示", () => {
  assert.equal(deriveBindingWizardState({
    pairing: { status: "pending", createdAt: "2026-07-17T03:59:45.000Z", expiresAt: "2026-07-17T04:10:00.000Z" },
  }, { now: NOW }).showExtensionHelp, false);
  assert.equal(deriveBindingWizardState({
    pairing: { status: "pending", createdAt: "2026-07-17T03:59:20.000Z", expiresAt: "2026-07-17T04:10:00.000Z" },
  }, { now: NOW }).showExtensionHelp, true);
});
