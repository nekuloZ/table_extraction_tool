const assert = require("node:assert/strict");
const test = require("node:test");

const { loadConfig } = require("../src/config");

test("生产配置缺少关键依赖时拒绝启动", () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: "production" }),
    /DATABASE_URL, TENCENT_SECRET_ID, TENCENT_SECRET_KEY/
  );
});

test("配置解析端口、上传限制和可信代理", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "27890",
    DATABASE_URL: "postgres://user:pass@db:5432/table_extraction",
    TENCENT_SECRET_ID: "secret-id",
    TENCENT_SECRET_KEY: "secret-key",
    R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
    R2_ACCESS_KEY_ID: "r2-access",
    R2_SECRET_ACCESS_KEY: "r2-secret",
    R2_BUCKET: "table-extraction-private",
    TRUST_PROXY: "1",
    MAX_UPLOAD_MB: "8",
    LARK_APP_ID: "cli_app_id",
    LARK_APP_SECRET: "cli_secret",
    LARK_SCHEDULE_APP_ID: "cli_schedule_app_id",
    LARK_SCHEDULE_APP_SECRET: "cli_schedule_secret",
    LARK_SCHEDULE_CHAT_ID: "oc_test",
    LARK_SCHEDULE_ROOM_TARGETS:
      "吹风机直播间=oc_blower;水泵直播间=oc_pump",
  });

  assert.equal(config.port, 27890);
  assert.equal(config.maxUploadBytes, 8 * 1024 * 1024);
  assert.equal(config.trustProxy, 1);
  assert.equal(config.r2.bucket, "table-extraction-private");
  assert.equal(config.lark.appId, "cli_app_id");
  assert.equal(config.lark.scheduleAppId, "cli_schedule_app_id");
  assert.equal(config.lark.scheduleAppSecret, "cli_schedule_secret");
  assert.equal(config.lark.scheduleChatId, "oc_test");
  assert.equal(config.lark.scheduleReceiveIdType, "chat_id");
  assert.deepEqual(config.lark.scheduleRoomTargets, {
    "吹风机直播间": { chatId: "oc_blower" },
    "水泵直播间": { chatId: "oc_pump" },
  });
});
