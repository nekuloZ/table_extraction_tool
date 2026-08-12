const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLarkOpenApiService,
} = require("../src/services/lark-openapi-service");

function jsonResponse(body, ok = true, statusText = "OK") {
  return {
    ok,
    statusText,
    async json() {
      return body;
    },
  };
}

test("飞书 OpenAPI 明确暴露外部能力是否已配置", () => {
  assert.equal(
    createLarkOpenApiService({ appId: "", appSecret: "" }).isConfigured,
    false
  );
  assert.equal(
    createLarkOpenApiService({ appId: "cli_app_id", appSecret: "cli_secret" })
      .isConfigured,
    true
  );
});

test("飞书 OpenAPI 文本发送先取 tenant token 再发送消息", async () => {
  const calls = [];
  const service = createLarkOpenApiService({
    appId: "cli_app_id",
    appSecret: "cli_secret",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("/auth/v3/tenant_access_token/internal")) {
        return jsonResponse({
          code: 0,
          tenant_access_token: "tenant-token",
        });
      }
      return jsonResponse({ code: 0, data: { message_id: "om_123" } });
    },
  });

  const result = await service.sendTextMessage({
    chatId: "oc_room_1",
    text: "2026-06-29 直播排班",
    idempotencyKey: "schedule-test",
  });

  assert.equal(result.messageId, "om_123");
  assert.equal(result.chatId, "oc_room_1");
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0].init.body).app_id, "cli_app_id");
  assert.match(calls[1].url, /receive_id_type=chat_id/);
  assert.equal(calls[1].init.headers.Authorization, "Bearer tenant-token");

  const payload = JSON.parse(calls[1].init.body);
  assert.equal(payload.receive_id, "oc_room_1");
  assert.equal(payload.msg_type, "text");
  assert.equal(JSON.parse(payload.content).text, "2026-06-29 直播排班");
  assert.equal(payload.uuid, "schedule-test");
});

test("飞书 OpenAPI 卡片发送使用 interactive 消息", async () => {
  const calls = [];
  const service = createLarkOpenApiService({
    appId: "cli_app_id",
    appSecret: "cli_secret",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("/auth/v3/tenant_access_token/internal")) {
        return jsonResponse({
          code: 0,
          tenant_access_token: "tenant-token",
        });
      }
      return jsonResponse({ code: 0, data: { message_id: "om_card" } });
    },
  });

  const card = {
    config: { wide_screen_mode: true },
    header: {
      title: { tag: "plain_text", content: "2026-06-29 直播排班" },
    },
    elements: [],
  };
  const result = await service.sendInteractiveMessage({
    chatId: "oc_room_1",
    card,
    idempotencyKey: "schedule-card-test",
  });

  assert.equal(result.messageId, "om_card");
  assert.equal(calls.length, 2);

  const payload = JSON.parse(calls[1].init.body);
  assert.equal(payload.receive_id, "oc_room_1");
  assert.equal(payload.msg_type, "interactive");
  assert.deepEqual(JSON.parse(payload.content), card);
  assert.equal(payload.uuid, "schedule-card-test");
});

test("飞书 OpenAPI 文本发送缺少 chat_id 时返回可读错误", async () => {
  const service = createLarkOpenApiService({
    appId: "cli_app_id",
    appSecret: "cli_secret",
    fetchImpl: async () => {
      throw new Error("不应发起网络请求");
    },
  });

  await assert.rejects(
    () => service.sendTextMessage({ text: "hello" }),
    (error) => error.code === "LARK_TARGET_MISSING"
  );
});

test("飞书 OpenAPI 可撤回机器人刚发送的消息", async () => {
  const calls = [];
  const service = createLarkOpenApiService({
    appId: "cli_app_id",
    appSecret: "cli_secret",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("/auth/v3/tenant_access_token/internal")) {
        return jsonResponse({
          code: 0,
          tenant_access_token: "tenant-token",
        });
      }
      return jsonResponse({ code: 0, data: {} });
    },
  });

  const result = await service.revokeMessage({ messageId: "om_123/with space" });

  assert.deepEqual(result, { ok: true, messageId: "om_123/with space" });
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /\/im\/v1\/messages\/om_123%2Fwith%20space$/);
  assert.equal(calls[1].init.method, "DELETE");
  assert.equal(calls[1].init.headers.Authorization, "Bearer tenant-token");
});

test("飞书 OpenAPI 撤回失败时返回可读错误", async () => {
  const service = createLarkOpenApiService({
    appId: "cli_app_id",
    appSecret: "cli_secret",
    fetchImpl: async (url) => {
      if (String(url).includes("/auth/v3/tenant_access_token/internal")) {
        return jsonResponse({
          code: 0,
          tenant_access_token: "tenant-token",
        });
      }
      return jsonResponse({ code: 230001, msg: "message not found" }, false, "Not Found");
    },
  });

  await assert.rejects(
    () => service.revokeMessage({ messageId: "om_missing" }),
    (error) => error.code === "LARK_REVOKE_REJECTED"
  );
});
