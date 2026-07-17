const assert = require("node:assert/strict");
const test = require("node:test");

const {
  BROWSER_SESSION_AGENT_ACTIONS,
  createBrowserSessionNativeHost,
} = require("../scripts/browser-session-native-host");

test("Native Host 暴露绑定向导查询、更新和取消动作", async () => {
  const calls = [];
  const host = createBrowserSessionNativeHost({
    createLauncher() {
      return {
        async getBindingWizardStatus(input) {
          calls.push(["status", input]);
          return { container: { id: input.containerId }, pairing: null, bindingIntent: null };
        },
        async updateBindingIntent(input) {
          calls.push(["update", input]);
          return input;
        },
        async cancelBindingIntent(input) {
          calls.push(["cancel", input]);
          return { cancelled: true };
        },
      };
    },
  });

  for (const action of ["getBindingWizardStatus", "updateBindingIntent", "cancelBindingIntent"]) {
    assert.ok(BROWSER_SESSION_AGENT_ACTIONS.includes(action));
  }
  assert.equal(
    (await host.dispatch({ action: "getBindingWizardStatus", payload: { containerId: "session-one" } })).container.id,
    "session-one"
  );
  assert.equal(
    (await host.dispatch({ action: "updateBindingIntent", payload: { containerId: "session-one", status: "claiming" } })).status,
    "claiming"
  );
  assert.equal(
    (await host.dispatch({ action: "cancelBindingIntent", payload: { containerId: "session-one" } })).cancelled,
    true
  );
  assert.deepEqual(calls, [
    ["status", { containerId: "session-one" }],
    ["update", { containerId: "session-one", status: "claiming" }],
    ["cancel", { containerId: "session-one" }],
  ]);
});
