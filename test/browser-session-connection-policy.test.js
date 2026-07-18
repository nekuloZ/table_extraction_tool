const assert = require("node:assert/strict");
const test = require("node:test");

const {
  validateSessionConnectionBinding,
} = require("../src/services/browser-session-connection-policy");

test("一个会话只能绑定一个抖音罗盘连接", () => {
  const result = validateSessionConnectionBinding({
    existingConnections: [
      { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
    ],
    candidate: { sourceType: "compass", roomName: "吹风机直播间", accountName: "小号" },
  });

  assert.deepEqual(result, {
    ok: false,
    code: "compass_session_limit",
  });
});

test("一个会话可以绑定多个巨量千川连接", () => {
  const result = validateSessionConnectionBinding({
    existingConnections: [
      { sourceType: "qianchuan", roomName: "水泵直播间", accountName: "大号" },
      { sourceType: "qianchuan", roomName: "吹风机直播间", accountName: "小号" },
    ],
    candidate: { sourceType: "qianchuan", roomName: "水泵直播间", accountName: "小号" },
  });

  assert.deepEqual(result, { ok: true, code: "allowed" });
});

test("抖店会话不能和罗盘或千川混用", () => {
  const shopResult = validateSessionConnectionBinding({
    containerMode: "isolated",
    existingConnections: [
      { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
    ],
    candidate: { sourceType: "shop", roomName: "水泵直播间", accountName: "店铺 A" },
  });
  const compassResult = validateSessionConnectionBinding({
    containerMode: "isolated",
    existingConnections: [
      { sourceType: "shop", roomName: "水泵直播间", accountName: "店铺 A" },
    ],
    candidate: { sourceType: "compass", roomName: "水泵直播间", accountName: "大号" },
  });

  assert.deepEqual(shopResult, { ok: false, code: "shop_session_exclusive" });
  assert.deepEqual(compassResult, { ok: false, code: "shop_session_exclusive" });
});
test("抖店只允许绑定空的独立浏览器会话", () => {
  const sharedResult = validateSessionConnectionBinding({
    containerMode: "shared",
    existingConnections: [],
    candidate: { sourceType: "shop", roomName: "吹风机直播间", accountName: "店铺 A" },
  });
  const isolatedResult = validateSessionConnectionBinding({
    containerMode: "isolated",
    existingConnections: [],
    candidate: { sourceType: "shop", roomName: "吹风机直播间", accountName: "店铺 A" },
  });

  assert.deepEqual(sharedResult, { ok: false, code: "shop_requires_isolated" });
  assert.deepEqual(isolatedResult, { ok: true, code: "allowed" });
});
