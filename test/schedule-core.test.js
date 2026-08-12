const assert = require("node:assert/strict");
const test = require("node:test");

const { createApp } = require("../src/app");
const { scheduleError } = require("../src/services/schedule-core");
const request = require("supertest");

test("排班错误保留稳定 code 和可公开的结构化 details", async () => {
  const error = scheduleError("排班已被其他人更新，请刷新后重试", 409, "REVISION_CONFLICT", {
    resourceId: 7,
    currentRevision: 4,
  });
  assert.equal(error.status, 409);
  assert.equal(error.code, "REVISION_CONFLICT");
  assert.deepEqual(error.details, { resourceId: 7, currentRevision: 4 });

  const app = createApp({
    config: { trustProxy: false },
    healthCheck: async () => {
      throw error;
    },
  });
  await request(app)
    .get("/health")
    .expect(409)
    .expect(({ body }) => {
      assert.equal(body.error, "排班已被其他人更新，请刷新后重试");
      assert.equal(body.code, "REVISION_CONFLICT");
      assert.deepEqual(body.details, { resourceId: 7, currentRevision: 4 });
    });
});
