const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "extensions", "qianchuan-material-capture", "live-dashboard-network-bridge.js"),
  "utf8"
);

function createHarness() {
  const attributes = new Map();
  const document = {
    documentElement: {
      setAttribute(name, value) {
        attributes.set(name, value);
      },
    },
    dispatchEvent() {},
  };
  class FakeXhr {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    }
  }
  FakeXhr.prototype.open = function open() {};
  FakeXhr.prototype.send = function send() {};
  const window = {
    fetch: async () => ({
      url: "https://compass.jinritemai.com/other",
      clone() {
        return { json: async () => ({}) };
      },
    }),
  };
  const context = {
    window,
    document,
    XMLHttpRequest: FakeXhr,
    URL,
    location: { href: "https://compass.jinritemai.com/screen/live/talent" },
    CustomEvent: class CustomEvent {
      constructor(type) {
        this.type = type;
      }
    },
    Date,
  };
  vm.runInNewContext(source, context);
  return { attributes, window };
}

test("页面后续覆盖 fetch 后，直播大屏拦截仍能读取结束时间", async () => {
  const { attributes, window } = createHarness();
  const targetUrl =
    "https://compass.jinritemai.com/compass_api/author/live/live_screen/live_base_info?room_id=7660867778835958571";

  // 模拟罗盘启动后重写 window.fetch 的真实行为。
  window.fetch = async () => ({
    url: targetUrl,
    clone() {
      return {
        json: async () => ({
          data: {
            live_start_time: "2026/07/10 19:59:47",
            live_end_time: "2026/07/11 00:00:44",
            live_status: 4,
          },
        }),
      };
    },
  });

  await window.fetch(targetUrl);
  await new Promise((resolve) => setImmediate(resolve));

  const payload = JSON.parse(attributes.get("data-qianchuan-live-base-info"));
  assert.equal(payload.liveStartTime, "2026/07/10 19:59:47");
  assert.equal(payload.liveEndTime, "2026/07/11 00:00:44");
  assert.equal(payload.liveStatus, 4);
});