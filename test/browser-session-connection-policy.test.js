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

test("抖店与精选联盟不能作为普通数据连接创建", () => {
  for (const sourceType of ["shop", "buyin"]) {
    const result = validateSessionConnectionBinding({
      containerMode: "isolated",
      existingConnections: [],
      candidate: { sourceType, roomName: "吹风机直播间", accountName: "店铺 A" },
    });
    assert.deepEqual(result, { ok: false, code: "unsupported_source_type" });
  }
});
