const crypto = require("node:crypto");

function larkError(message, status = 502, code = "LARK_UPSTREAM_ERROR") {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  error.code = code;
  error.upstreamStatus = status;
  return error;
}

function normalizeReceiveIdType(value) {
  const text = String(value || "chat_id").trim();
  return text || "chat_id";
}

function createLarkOpenApiService({
  appId = process.env.LARK_APP_ID,
  appSecret = process.env.LARK_APP_SECRET,
  fetchImpl = globalThis.fetch,
} = {}) {
  const isConfigured = Boolean(appId && appSecret);

  async function getTenantAccessToken() {
    if (!appId || !appSecret) {
      throw larkError(
        "未配置 LARK_APP_ID / LARK_APP_SECRET，无法发送飞书消息",
        503,
        "LARK_NOT_CONFIGURED"
      );
    }
    if (typeof fetchImpl !== "function") {
      throw larkError("当前 Node.js 运行时不支持 fetch，无法发送飞书消息", 503, "LARK_FETCH_UNAVAILABLE");
    }

    const response = await fetchImpl(
      "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.code !== 0) {
      throw larkError("获取飞书 tenant_access_token 失败", response.status || 502, "LARK_AUTH_FAILED");
    }
    if (!data.tenant_access_token) {
      throw larkError("飞书 tenant_access_token 响应缺少 token", 502, "LARK_AUTH_RESPONSE_INVALID");
    }
    return data.tenant_access_token;
  }

  return {
    isConfigured,

    async sendInteractiveMessage({
      chatId,
      receiveIdType,
      card,
      idempotencyKey = crypto.randomUUID(),
      signal,
    }) {
      const receiveId = String(chatId || "").trim();
      if (!receiveId) {
        throw larkError(
          "缺少飞书接收群 chat_id，请配置直播间飞书目标",
          400,
          "LARK_TARGET_MISSING"
        );
      }
      if (!card || typeof card !== "object") {
        throw larkError("飞书卡片内容不能为空", 400, "LARK_CARD_INVALID");
      }
      const token = await getTenantAccessToken();
      const type = normalizeReceiveIdType(receiveIdType);
      const url = new URL("https://open.feishu.cn/open-apis/im/v1/messages");
      url.searchParams.set("receive_id_type", type);

      const response = await fetchImpl(url.toString(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          receive_id: receiveId,
          msg_type: "interactive",
          content: JSON.stringify(card),
          uuid: idempotencyKey,
        }),
        signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.code !== 0) {
        throw larkError("飞书消息发送失败", response.status || 502, "LARK_SEND_REJECTED");
      }

      return {
        ok: true,
        chatId: receiveId,
        receiveIdType: type,
        messageId: data.data?.message_id || null,
      };
    },

    async sendTextMessage({
      chatId,
      receiveIdType,
      text,
      idempotencyKey = crypto.randomUUID(),
      signal,
    }) {
      const receiveId = String(chatId || "").trim();
      if (!receiveId) {
        throw larkError(
          "缺少飞书接收群 chat_id，请配置直播间飞书目标",
          400,
          "LARK_TARGET_MISSING"
        );
      }
      const contentText = String(text || "").trim();
      if (!contentText) {
        throw larkError("飞书消息内容不能为空", 400, "LARK_TEXT_INVALID");
      }
      const token = await getTenantAccessToken();
      const type = normalizeReceiveIdType(receiveIdType);
      const url = new URL("https://open.feishu.cn/open-apis/im/v1/messages");
      url.searchParams.set("receive_id_type", type);

      const response = await fetchImpl(url.toString(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          receive_id: receiveId,
          msg_type: "text",
          content: JSON.stringify({ text: contentText }),
          uuid: idempotencyKey,
        }),
        signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.code !== 0) {
        throw larkError("飞书消息发送失败", response.status || 502, "LARK_SEND_REJECTED");
      }

      return {
        ok: true,
        chatId: receiveId,
        receiveIdType: type,
        messageId: data.data?.message_id || null,
      };
    },

    async revokeMessage({ messageId, signal } = {}) {
      const normalizedMessageId = String(messageId || "").trim();
      if (!normalizedMessageId) {
        throw larkError("缺少飞书消息 message_id，无法撤回", 400, "LARK_MESSAGE_ID_MISSING");
      }
      const token = await getTenantAccessToken();
      const response = await fetchImpl(
        `https://open.feishu.cn/open-apis/im/v1/messages/${encodeURIComponent(
          normalizedMessageId
        )}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=utf-8",
          },
          signal,
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.code !== 0) {
        throw larkError("飞书消息撤回失败", response.status || 502, "LARK_REVOKE_REJECTED");
      }

      return {
        ok: true,
        messageId: normalizedMessageId,
      };
    },
  };
}

module.exports = {
  createLarkOpenApiService,
  larkError,
};
