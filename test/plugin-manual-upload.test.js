const assert = require("node:assert/strict");
const test = require("node:test");
const LiveDashboardSubmission = require("../extensions/qianchuan-material-capture/live-dashboard-submission");
const { create } = require("../extensions/qianchuan-material-capture/live-dashboard-auto-submission-controller");

function harness({ profileId = "qianchuan_dashboard", accountId = 41, stale = false, protectedResult = false } = {}) {
  const local = {};
  const requests = [];
  const executor = { id: "manual", profileId, accountId: 41, roomName: "room", accountName: "account" };
  const route = profileId === "qianchuan_dashboard" ? "/api/qianchuan-data-sheets" : "/api/live-data-sheets";
  const sheet = { id: 71, revision: 3, accountId, businessDate: "2020-01-01", startMinute: 600, endMinute: 660 };
  const capturedAt = new Date(Date.now() - (stale ? 24 * 3600000 : 0)).toISOString();
  const controller = create({
    chrome: { storage: { local: {
      async get(keys) { return Object.fromEntries(keys.map((key) => [key, local[key]])); },
      async set(values) { Object.assign(local, values); },
    } } },
    LiveDashboardSubmission,
    autoFollowProfileIds: new Set([profileId]),
    submissionsKey: "submissions", autoUploadRecordsKey: "records", autoUploadRecordsSchemaVersion: 2,
    getCaptureLabExecutors: async () => [executor],
    listRecentDataSheetsForScope: async () => { throw new Error("manual must not query automatic date window"); },
    pluginSheetAccess: {
      async uploadHeaders() {
        return { "x-collector-device-id": "fixture-device", "x-collector-device-credential": "fixture-proof" };
      },
      async sheet(input) {
        assert.equal(input.sheetId, 71);
        requests.push({ path: "/api/plugin-sheet-access/sheet", options: { body: input } });
        return sheet;
      },
      async operation(input) {
        assert.equal(input.sheetId, 71);
        assert.equal(input.captureContext.connectionId, 9);
        return { sheetId: 71, token: "selected-71", submissionKey: "manual-71", inputSchemaVersion: "qianchuan-v1" };
      },
    },
    getLiveDashboardBridgeStates: async () => ({}),
    findLiveDashboardState: () => ({ lastSeenAt: capturedAt, snapshot: {
      capturedAt, metrics: { totalCost: 100 }, completeness: { readyForStructuredImport: true },
    } }),
    getLiveDashboardDataSources: async () => [{ sourceType: "qianchuan", accountId: 41, roomName: "room", accountName: "account" }],
    liveDashboardSourceTypeForProfile: () => "qianchuan",
    claimLiveDashboardConnection: async () => ({ captureContext: { accountId: 41, connectionId: 9 } }),
    browserExtensionVersion: () => "test",
    errorWithFailureNode: (error, failureNode) => Object.assign(error, { failureNode }),
    requestJson: async (path, options = {}) => {
      requests.push({ path, options });
      if (path === `${route}/input-submissions`) return { protected: protectedResult, sheet: { id: 71, status: "completed" } };
      throw new Error(`unexpected request: ${path}`);
    },
  });
  return { requests, submit: () => controller.submitCurrentLiveDashboard({ executorInstanceId: "manual", dataSheetId: 71 }) };
}

test("千川人工上传直接按历史数据单 ID 获取凭据，不依赖最近日期候选或自动结束窗口", async () => {
  const { submit, requests } = harness();
  const result = await submit();
  assert.equal(result.sheetId, 71);
  assert.equal(result.status, "submitted");
  const upload = requests.find(({ path }) => path.endsWith("/input-submissions"));
  assert.equal(upload.options.body.operationToken, "selected-71");
  assert.deepEqual(upload.options.headers, {
    "x-collector-device-id": "fixture-device", "x-collector-device-credential": "fixture-proof",
  });
  assert.equal(upload.options.body.sourceMetadata.executionContext.triggerType, "manual");
});

test("千川手动上传保留服务端已完成保护结果，不强制覆盖", async () => {
  const { submit, requests } = harness({ protectedResult: true });
  const result = await submit();
  assert.equal(result.status, "protected");
  const upload = requests.find(({ path }) => path.endsWith("/input-submissions"));
  assert.equal(upload.options.body.forceOverwrite, undefined);
});

for (const profileId of ["qianchuan_dashboard", "compass_live_dashboard"]) {
  test(`${profileId} 人工目标拒绝其他账号，且不会开始采集上传`, async () => {
    const { submit, requests } = harness({ profileId, accountId: 99 });
    await assert.rejects(submit(), /不属于当前绑定账号/);
    assert.equal(requests.length, 1);
  });
  test(`${profileId} 放开目标日期不等于接受过期页面缓存`, async () => {
    const { submit, requests } = harness({ profileId, stale: true });
    await assert.rejects(submit(), /最近数据已过期/);
    assert.equal(requests.length, 1);
  });
}
