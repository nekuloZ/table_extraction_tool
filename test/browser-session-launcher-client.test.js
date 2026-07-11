const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionLauncherClient,
} = require("../extensions/qianchuan-material-capture/browser-session-launcher-client.js");

test("插件本机启动器客户端只传递公开容器字段", async () => {
  const requests = [];
  const client = createBrowserSessionLauncherClient({
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      return {
        ok: true,
        status: 201,
        async json() {
          return {
            data: { id: "container-compass-big", label: "罗盘大号", mode: "isolated" },
          };
        },
      };
    },
  });

  const created = await client.createContainer({
    id: "container-compass-big",
    label: "罗盘大号",
    userDataDir: "C:\\must-not-leak",
  });

  assert.deepEqual(created, { id: "container-compass-big", label: "罗盘大号", mode: "isolated" });
  assert.equal(requests[0].url, "http://127.0.0.1:17891/v1/containers");
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    id: "container-compass-big",
    label: "罗盘大号",
  });
});

test("插件本机启动器客户端将不可用错误转成明确提示", async () => {
  const client = createBrowserSessionLauncherClient({
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });

  await assert.rejects(() => client.health(), /浏览器会话代理未启动/);
});

test("插件本机启动器客户端可登记共享容器，不传递 Profile 路径", async () => {
  const requests = [];
  const client = createBrowserSessionLauncherClient({
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      return {
        ok: true,
        async json() {
          return {
            data: { id: "container-default", label: "默认浏览器", mode: "shared" },
          };
        },
      };
    },
  });

  const shared = await client.registerSharedContainer({
    id: "container-default",
    label: "默认浏览器",
  });
  assert.deepEqual(shared, {
    id: "container-default",
    label: "默认浏览器",
    mode: "shared",
  });
  assert.equal(requests[0].url, "http://127.0.0.1:17891/v1/containers/register-shared");
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    id: "container-default",
    label: "默认浏览器",
  });
});

test("插件将代理离线和旧版代理接口分别标记为可处理错误", async () => {
  const offline = createBrowserSessionLauncherClient({
    fetchImpl: async () => { throw new TypeError("Failed to fetch"); },
  });
  await assert.rejects(
    () => offline.health(),
    (error) => error.code === "browser_session_agent_offline" && /浏览器会话代理未启动/.test(error.message)
  );

  const outdated = createBrowserSessionLauncherClient({
    fetchImpl: async () => ({
      ok: false,
      status: 404,
      async json() { return { error: "本机启动器接口不存在" }; },
    }),
  });
  await assert.rejects(
    () => outdated.health(),
    (error) => error.code === "browser_session_agent_outdated" && /版本过旧/.test(error.message)
  );
});