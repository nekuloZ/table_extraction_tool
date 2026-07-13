const assert = require("node:assert/strict");
const test = require("node:test");

const {
  BROWSER_SESSION_NATIVE_HOST_NAME,
  createBrowserSessionAgentClient,
} = require("../extensions/qianchuan-material-capture/browser-session-launcher-client.js");

test("插件优先通过 Native Messaging 管理本机账号会话", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(hostName, message, callback) {
          requests.push({ hostName, message });
          callback({ id: message.id, ok: true, data: { status: "ok", agent: { transport: "native_messaging" } } });
        },
      },
    },
  });

  const health = await client.health();
  assert.equal(BROWSER_SESSION_NATIVE_HOST_NAME, "com.jarvis.browser_session_agent");
  assert.equal(client.transport, "native_messaging");
  assert.equal(health.status, "ok");
  assert.equal(requests[0].hostName, BROWSER_SESSION_NATIVE_HOST_NAME);
  assert.equal(requests[0].message.action, "health");
});

test("Native Host 未安装时插件明确提示安装浏览器会话代理", async () => {
  const chromeApi = {
    runtime: {
      lastError: null,
      sendNativeMessage(_hostName, _message, callback) {
        chromeApi.runtime.lastError = { message: "Specified native messaging host not found." };
        callback();
        chromeApi.runtime.lastError = null;
      },
    },
  };
  const client = createBrowserSessionAgentClient({ chromeApi });
  await assert.rejects(
    () => client.health(),
    (error) => error.code === "browser_session_agent_not_installed" && /安装浏览器会话代理/.test(error.message)
  );
});
