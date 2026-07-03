const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createCaptureLabRouter } = require("../src/routes/capture-lab");
const {
  createLiveDataSheetsRouter,
} = require("../src/routes/live-data-sheets");
const { createCaptureLabService } = require("../src/services/capture-lab-service");
const {
  createSheetAutoUploadService,
  findSheetByUploadEndTime,
} = require("../src/services/sheet-auto-upload-service");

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
  const router = createCaptureLabRouter({
    service: createCaptureLabService({ repository }),
  });
  const app = createApp({
    config: { trustProxy: false },
    captureLabRouter: router,
  });

  const created = await request(app)
    .post("/api/capture-lab/runs")
    .send({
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

test("数据单自动上传按上传时间匹配排班结束时间并调用 OCR", async () => {
  const uploads = [];
  const service = createSheetAutoUploadService({
    now: () => new Date("2026-07-01T09:00:06+08:00"),
    targetType: "qianchuan_data_sheet",
    targetLabel: "千川数据单",
    sheetService: {
      async listDay(date) {
        return {
          sheets:
            date === "2026-07-01"
              ? [
                  {
                    id: 9,
                    scheduleEntryId: 90,
                    businessDate: "2026-07-01",
                    roomName: "水泵直播间",
                    accountName: "大号",
                    startMinute: 360,
                    endMinute: 540,
                  },
                ]
              : [],
        };
      },
      async upload(id, input) {
        uploads.push({ id, input });
        return { id, status: "needs_review" };
      },
    },
  });

  const result = await service.upload(
    {
      status: "succeeded",
      uploadedAt: "2026-07-01T09:00:04+08:00",
      roomName: "水泵直播间",
      accountName: "大号",
    },
    {
      sourceIp: "127.0.0.1",
      file: {
        buffer: Buffer.from("fake image"),
        mimetype: "image/png",
        originalname: "capture.png",
        size: 10,
      },
    }
  );

  assert.equal(result.status, "attached");
  assert.equal(result.targetType, "qianchuan_data_sheet");
  assert.equal(result.sheetId, 9);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].id, 9);
  assert.equal(uploads[0].input.sourceIp, "127.0.0.1");
});

test("数据单自动上传超过排班结束时间误差时跳过 OCR", async () => {
  let uploadCalled = false;
  const service = createSheetAutoUploadService({
    now: () => new Date("2026-07-01T09:08:00+08:00"),
    targetType: "qianchuan_data_sheet",
    targetLabel: "千川数据单",
    sheetService: {
      async listDay(date) {
        return {
          sheets:
            date === "2026-07-01"
              ? [
                  {
                    id: 9,
                    businessDate: "2026-07-01",
                    roomName: "水泵直播间",
                    accountName: "大号",
                    startMinute: 360,
                    endMinute: 540,
                  },
                ]
              : [],
        };
      },
      async upload() {
        uploadCalled = true;
      },
    },
  });

  const result = await service.upload(
    {
      uploadedAt: "2026-07-01T09:08:00+08:00",
      roomName: "水泵直播间",
      accountName: "大号",
    },
    {
      file: {
        buffer: Buffer.from("fake image"),
        mimetype: "image/png",
        originalname: "capture.png",
        size: 10,
      },
    }
  );

  assert.equal(uploadCalled, false);
  assert.equal(result.status, "skipped");
  assert.equal(result.reason, "no_match");
});

test("数据单自动上传缺少直播间或账号时不靠时间猜测", async () => {
  let uploadCalled = false;
  let listCalled = false;
  const service = createSheetAutoUploadService({
    now: () => new Date("2026-07-01T10:00:00+08:00"),
    targetType: "live_data_sheet",
    targetLabel: "直播数据单",
    sheetService: {
      async listDay() {
        listCalled = true;
        return { sheets: [] };
      },
      async upload() {
        uploadCalled = true;
      },
    },
  });

  const result = await service.upload(
    {
      uploadedAt: "2026-07-01T10:00:00+08:00",
    },
    {
      file: {
        buffer: Buffer.from("fake image"),
        mimetype: "image/png",
        originalname: "capture.png",
        size: 10,
      },
    }
  );

  assert.equal(result.status, "skipped");
  assert.equal(result.reason, "missing_scope");
  assert.equal(listCalled, false);
  assert.equal(uploadCalled, false);
});

test("数据单自动上传提供数据单 ID 时优先精确挂载", async () => {
  let uploadedId = null;
  let listCalled = false;
  const service = createSheetAutoUploadService({
    now: () => new Date("2026-07-01T10:00:00+08:00"),
    targetType: "qianchuan_data_sheet",
    targetLabel: "千川数据单",
    sheetService: {
      async listDay() {
        listCalled = true;
        return { sheets: [] };
      },
      async get(id) {
        return {
          id,
          businessDate: "2026-07-01",
          roomName: "水泵直播间",
          accountName: "大号",
          startMinute: 360,
          endMinute: 540,
        };
      },
      async upload(id) {
        uploadedId = Number(id);
        return { id: Number(id), status: "needs_review" };
      },
    },
  });

  const result = await service.upload(
    {
      uploadedAt: "2026-07-01T13:00:00+08:00",
      qianchuanDataSheetId: 42,
    },
    {
      file: {
        buffer: Buffer.from("fake image"),
        mimetype: "image/png",
        originalname: "capture.png",
        size: 10,
      },
    }
  );

  assert.equal(result.status, "attached");
  assert.equal(result.matchedBy, "sheet_id");
  assert.equal(result.sheetId, 42);
  assert.equal(uploadedId, 42);
  assert.equal(listCalled, false);
});

test("数据单自动上传 HTTP API 支持 multipart 并返回归档结果", async () => {
  const sheetService = {
    async listDay(date) {
      return {
        sheets:
          date === "2026-07-01"
            ? [
                {
                  id: 3,
                  businessDate: "2026-07-01",
                  roomName: "水泵直播间",
                  accountName: "小号",
                  startMinute: 480,
                  endMinute: 600,
                },
              ]
            : [],
      };
    },
    async upload(id) {
      return { id, status: "needs_review" };
    },
  };
  const autoUploadService = createSheetAutoUploadService({
    sheetService,
    now: () => new Date("2026-07-01T10:00:00+08:00"),
    targetType: "live_data_sheet",
    targetLabel: "直播数据单",
  });
  const router = createLiveDataSheetsRouter({
    service: sheetService,
    autoUploadService,
    config: { maxUploadBytes: 1024 * 1024, uploadRateLimit: 30 },
  });
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: router,
  });

  const response = await request(app)
    .post("/api/live-data-sheets/auto-upload")
    .field(
      "payload",
      JSON.stringify({
        pageUrl:
          "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
        pageTitle: "直播大屏",
        triggerType: "manual",
        status: "succeeded",
        uploadedAt: "2026-07-01T10:00:03+08:00",
        tabs: [
          {
            tabType: "live_dashboard_screenshot",
            status: "succeeded",
            recordCount: 1,
          },
        ],
        rawPayload: {
          profileId: "compass_live_dashboard",
          roomName: "水泵直播间",
          accountName: "小号",
        },
      })
    )
    .attach("image", Buffer.from("fake image"), {
      filename: "capture.png",
      contentType: "image/png",
    })
    .expect(201);

  assert.equal(response.body.data.status, "attached");
  assert.equal(response.body.data.targetType, "live_data_sheet");
  assert.equal(response.body.data.sheetId, 3);
});

test("按排班结束时间匹配支持跨日班次", () => {
  const result = findSheetByUploadEndTime({
    uploadedAt: new Date("2026-07-02T02:00:01+08:00"),
    roomName: "水泵直播间",
    accountName: "大号",
    sheets: [
      {
        id: 1,
        businessDate: "2026-07-01",
        roomName: "水泵直播间",
        accountName: "大号",
        startMinute: 22 * 60,
        endMinute: 26 * 60,
      },
    ],
  });

  assert.equal(result.status, "matched");
  assert.equal(result.match.sheet.id, 1);
});
