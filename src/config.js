const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseTrustProxy(value) {
  if (!value) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? parsed : value;
}

function normalizeScheduleTarget(value) {
  if (value && typeof value === "object") {
    const chatId = String(value.chatId || value.chat_id || "").trim();
    const receiveIdType = String(
      value.receiveIdType || value.receive_id_type || ""
    ).trim();
    if (!chatId) return null;
    return {
      chatId,
      ...(receiveIdType ? { receiveIdType } : {}),
    };
  }
  const chatId = String(value || "").trim();
  return chatId ? { chatId } : null;
}

function parseScheduleRoomTargets(value) {
  const text = String(value || "").trim();
  if (!text) return {};
  if (text.startsWith("{")) {
    const parsed = JSON.parse(text);
    return Object.fromEntries(
      Object.entries(parsed)
        .map(([roomName, target]) => [
          String(roomName || "").trim(),
          normalizeScheduleTarget(target),
        ])
        .filter(([roomName, target]) => roomName && target)
    );
  }

  return Object.fromEntries(
    text
      .split(/[\n;,]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const separatorIndex = item.indexOf("=");
        if (separatorIndex < 0) return null;
        const roomName = item.slice(0, separatorIndex).trim();
        const target = normalizeScheduleTarget(item.slice(separatorIndex + 1));
        return roomName && target ? [roomName, target] : null;
      })
      .filter(Boolean)
  );
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  const required = [
    "DATABASE_URL",
    "TENCENT_SECRET_ID",
    "TENCENT_SECRET_KEY",
    "R2_ENDPOINT",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
    "R2_ENCRYPTION_KEY",
  ];
  const missing = required.filter((name) => !env[name]);

  if (nodeEnv === "production" && missing.length > 0) {
    throw new Error(`Missing required configuration: ${missing.join(", ")}`);
  }

  const maxUploadMb = parsePositiveInteger(env.MAX_UPLOAD_MB, 8);
  const scheduleRoomTargets = {
    ...parseScheduleRoomTargets(env.LARK_SCHEDULE_ROOM_TARGETS),
  };
  const blowerTarget = normalizeScheduleTarget(env.LARK_SCHEDULE_BLOWER_CHAT_ID);
  const pumpTarget = normalizeScheduleTarget(env.LARK_SCHEDULE_PUMP_CHAT_ID);
  if (blowerTarget) scheduleRoomTargets["吹风机直播间"] = blowerTarget;
  if (pumpTarget) scheduleRoomTargets["水泵直播间"] = pumpTarget;

  return {
    nodeEnv,
    port: parsePositiveInteger(env.PORT, 27890),
    databaseUrl: env.DATABASE_URL || "",
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    uploadRateLimit: parsePositiveInteger(env.UPLOAD_RATE_LIMIT, 30),
    collaborationAuditSecret:
      env.COLLABORATION_AUDIT_SECRET || env.R2_ENCRYPTION_KEY || "",
    // 最小内部写权限（目标架构 §5.3）：Web 写操作要求 X-Internal-Token；空值表示本阶段不强制。
    internalWriteToken: env.INTERNAL_WRITE_TOKEN || "",
    disableQianchuanData: env.DISABLE_QIANCHUAN_DATA === "true",
    tencent: {
      secretId: env.TENCENT_SECRET_ID || "",
      secretKey: env.TENCENT_SECRET_KEY || "",
      region: env.TENCENT_REGION || "ap-guangzhou",
    },
    r2: {
      endpoint: env.R2_ENDPOINT || "",
      accessKeyId: env.R2_ACCESS_KEY_ID || "",
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || "",
      bucket: env.R2_BUCKET || "",
      prefix: env.R2_PREFIX || "table-extraction",
      encryptionKey: env.R2_ENCRYPTION_KEY || "",
    },
    lark: {
      appId: env.LARK_APP_ID || "",
      appSecret: env.LARK_APP_SECRET || "",
      scheduleAppId: env.LARK_SCHEDULE_APP_ID || env.LARK_APP_ID || "",
      scheduleAppSecret:
        env.LARK_SCHEDULE_APP_SECRET || env.LARK_APP_SECRET || "",
      scheduleChatId: env.LARK_SCHEDULE_CHAT_ID || "",
      scheduleReceiveIdType: env.LARK_SCHEDULE_RECEIVE_ID_TYPE || "chat_id",
      scheduleRoomTargets,
    },
  };
}

module.exports = {
  loadConfig,
  parseTrustProxy,
  parseScheduleRoomTargets,
};
