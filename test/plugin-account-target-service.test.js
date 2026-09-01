const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createPluginAccountTargetService,
} = require("../src/services/plugin-account-target-service");

function createService({ enabled = true } = {}) {
  const smoke = [];
  const now = new Date("2026-09-01T10:20:00.000Z");
  const browserSessionContainerService = {
    async getAccountTargetRollout() {
      return { enabled, readiness: { ready: enabled } };
    },
    async getAccountTargetContext() {
      return {
        connection: { connectionId: 9, accountId: 41 },
        device: { id: "workstation-a" },
        rollout: { enabled },
      };
    },
    async markAccountTargetSmoke(input) {
      smoke.push(input);
      return { connectionId: input.connectionId, accountTargetSmokeAt: now.toISOString() };
    },
  };
  const service = createPluginAccountTargetService({
    liveDataSheetRepository: {
      async listPluginTargetCandidates() {
        return [{
          id: 11,
          revision: 3,
          room_id: 7,
          room_name: "吹风机直播间",
          account_id: 41,
          account_name: "小小号",
          business_date: "2026-09-01",
          start_minute: 18 * 60,
          end_minute: 20 * 60,
          segment_no: 1,
        }];
      },
    },
    browserSessionContainerService,
    inputVersioningService: {
      async issuePluginToken(input) {
        return `operation:${input.sheetId}:${input.revision}`;
      },
    },
    tokenSecret: "test-secret",
    now: () => now,
  });
  return { service, smoke };
}

test("灰度关闭时保留旧插件兼容路径，不要求先重绑", async () => {
  const { service } = createService({ enabled: false });
  const result = await service.resolve({ capturedAt: "2026-09-01T10:15:00.000Z" });
  assert.equal(result.status, "legacy_fallback");
  assert.equal(result.rollout.enabled, false);
});

test("灰度开启后服务端签发账号目标令牌并在提交时复核", async () => {
  const { service, smoke } = createService();
  const resolved = await service.resolve({
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z",
  });
  assert.equal(resolved.status, "auto_targeted");
  assert.equal(resolved.target.sheetId, 11);
  assert.equal(resolved.target.operationToken, "operation:11:3");

  const validated = await service.validateSubmission({
    captureContext: { installationId: "install-a", connectionId: 9 },
    sheet: { id: 11, revision: 3 },
    selectionToken: resolved.target.selectionToken,
    capturedAt: "2026-09-01T10:15:00.000Z",
  });
  assert.equal(validated.selectionMode, "account_target_v1");

  await service.markSmoke({
    captureContext: { installationId: "install-a", connectionId: 9 },
    selectionToken: resolved.target.selectionToken,
  });
  assert.deepEqual(smoke, [{ connectionId: 9, deviceId: "workstation-a" }]);
});
