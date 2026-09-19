const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createCaptureLabRouter } = require("../src/routes/capture-lab");
const { createCaptureLabService } = require("../src/services/capture-lab-service");
const { createPluginUploadAccessService } = require("../src/services/plugin-upload-access-service");

function createMemoryRepository() {
  let nextId = 1;
  const runs = [];

  return {
    runs,
    async createRun(input) {
      const row = {
        id: nextId,
        page_url: input.pageUrl,
        page_title: input.pageTitle,
        trigger_type: input.triggerType,
        status: input.status,
        interval_ms: input.intervalMs,
        duration_ms: input.durationMs,
        started_at: input.startedAt,
        finished_at: input.finishedAt,
        tabs: input.tabs,
        summary: input.summary,
        error_code: input.errorCode,
        error_message: input.errorMessage,
        raw_payload: input.rawPayload,
        created_at: new Date("2026-06-30T12:00:00.000Z"),
      };
      nextId += 1;
      runs.unshift(row);
      return row;
    },
    async listRuns({ limit }) {
      return runs.slice(0, limit);
    },
    async getRun(id) {
      return runs.find((run) => Number(run.id) === Number(id)) || null;
    },
  };
}

test("采集实验服务保存独立运行日志并汇总稳定性指标", async () => {
  const repository = createMemoryRepository();
  const service = createCaptureLabService({ repository });

  const run = await service.recordRun({
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    pageTitle: "巨量千川",
    triggerType: "scheduled",
    intervalMs: 60 * 60 * 1000,
    durationMs: 5200,
    tabs: [
      {
        tabType: "live_room",
        status: "succeeded",
        recordCount: 1,
        fieldCompleteness: 0.8,
      },
      {
        tabType: "video",
        status: "failed",
        recordCount: 0,
        fieldCompleteness: 0,
        errorMessage: "没有识别到素材表格",
      },
    ],
  });

  assert.equal(run.status, "failed");
  assert.equal(run.summary.totalRecords, 1);
  assert.equal(run.summary.succeededTabs, 1);
  assert.equal(run.summary.failedTabs, 1);
  assert.equal(run.summary.averageFieldCompleteness, 0.4);
  assert.equal(run.intervalMs, 60 * 60 * 1000);

  const listed = await service.listRuns({ limit: 10 });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, run.id);
});

test("采集实验 HTTP API 支持写入、列表和详情", async () => {
  const repository = createMemoryRepository();
  const service = createCaptureLabService({ repository });
  const router = createCaptureLabRouter({
    service,
    uploadAccess: createPluginUploadAccessService({
      captureLabService: service,
      browserSessionContainerService: { getAuthorizedTerminalDeviceContext: async (proof) => {
        assert.equal(proof.deviceCredential, "fixture-proof");
        return { device: { id: "fixture" } };
      } },
      repository: { connections: async () => [{ connection_id: 1, account_id: 7,
        source_type: "qianchuan", container_id: "fixture", room_name: "room", account_name: "account" }] },
    }),
  });
  const app = createApp({
    config: { trustProxy: false },
    captureLabRouter: router,
  });

  const created = await request(app)
    .post("/api/capture-lab/runs")
    .set("x-collector-device-id", "fixture")
    .set("x-collector-device-credential", "fixture-proof")
    .send({
      profileId: "qianchuan_material", accountId: 7,
      pageUrl:
        "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
      pageTitle: "巨量千川",
      triggerType: "manual",
      status: "succeeded",
      durationMs: 3100,
      tabs: [
        {
          tabType: "video",
          status: "succeeded",
          recordCount: 10,
          fieldCompleteness: 0.9,
        },
      ],
    })
    .expect(201);

  assert.equal(created.body.data.summary.totalRecords, 10);

  const list = await request(app).get("/api/capture-lab/runs?limit=5").expect(200);
  assert.equal(list.body.data.length, 1);

  const detail = await request(app)
    .get(`/api/capture-lab/runs/${created.body.data.id}`)
    .expect(200);
  assert.equal(detail.body.data.status, "succeeded");
});
