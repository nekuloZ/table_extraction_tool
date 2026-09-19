const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createLiveDataSheetsRouter,
} = require("../src/routes/live-data-sheets");

function createRouter(service = {}, inputAdmission) {
  return createLiveDataSheetsRouter({
    service,
    inputAdmission,
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
}

test("数据单 API 按日期列出，并由服务端签发插件输入目标", async () => {
  const calls = [];
  const router = createRouter({
    async listDay(date) {
      calls.push(["list", date]);
      return { businessDate: date, sheets: [], issues: [] };
    },
    async listPluginInputTargets(date) {
      calls.push(["targets", date]);
      return { businessDate: date, targets: [{ sheetId: 8, token: "signed" }] };
    },
  });
  const app = createApp({
    config: { trustProxy: 1 },
    liveDataSheetRouter: router,
  });

  const listResponse = await request(app).get(
    "/api/live-data-sheets?date=2026-06-22"
  );
  const targetResponse = await request(app).get(
    "/api/live-data-sheets/input-submission-targets?date=2026-06-22"
  );
  const legacyUploadResponse = await request(app)
    .post("/api/live-data-sheets/8/upload")
    .attach("image", Buffer.from("fake-png"), { filename: "dashboard.png" });

  assert.equal(listResponse.status, 200);
  assert.equal(targetResponse.status, 200);
  assert.equal(targetResponse.body.data.targets[0].token, "signed");
  assert.deepEqual(calls[1], ["targets", "2026-06-22"]);
  assert.equal(legacyUploadResponse.status, 404);
});

test("新版插件目标接口先按账号解析数据单，并单独确认上传验证", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async resolvePluginTarget(input) {
        calls.push(["resolve", input]);
        return { status: "auto_targeted", target: { sheetId: 8 } };
      },
      async recordPluginTargetSmoke(input) {
        calls.push(["smoke", input]);
        return { connection: { connectionId: 9 } };
      },
      async listPluginTargetManualCandidates(input) {
        calls.push(["manual-candidates", input]);
        return { status: "manual_pending", candidates: [{ sheetId: 8 }] };
      },
      async selectPluginTargetManually(input) {
        calls.push(["manual-select", input]);
        return { status: "manual_selected", target: { sheetId: 8 } };
      },
    }),
  });
  const body = {
    captureContext: { installationId: "install-a", connectionId: 9, accountId: 41 },
    capturedAt: "2026-09-01T10:15:00.000Z",
  };

  await request(app)
    .post("/api/live-data-sheets/plugin-targets/resolve")
    .send(body)
    .expect(200)
    .expect(({ body: response }) => assert.equal(response.data.target.sheetId, 8));
  await request(app)
    .post("/api/live-data-sheets/plugin-targets/smoke")
    .send({ ...body, selectionToken: "signed" })
    .expect(200);
  await request(app)
    .post("/api/live-data-sheets/plugin-targets/manual-candidates")
    .send({ captureId: "0b9acec8-34b8-4a01-8d6c-8d4543490611" })
    .expect(200)
    .expect(({ body: response }) => assert.equal(response.data.candidates[0].sheetId, 8));
  await request(app)
    .post("/api/live-data-sheets/plugin-targets/manual-select")
    .send({
      captureId: "0b9acec8-34b8-4a01-8d6c-8d4543490611",
      sheetId: 8,
      reasonCode: "OPERATOR_CONFIRMED",
    })
    .expect(200)
    .expect(({ body: response }) => assert.equal(response.data.target.sheetId, 8));

  assert.deepEqual(calls, [
    ["resolve", body],
    ["smoke", { ...body, selectionToken: "signed" }],
    ["manual-candidates", { captureId: "0b9acec8-34b8-4a01-8d6c-8d4543490611" }],
    [
      "manual-select",
      {
        captureId: "0b9acec8-34b8-4a01-8d6c-8d4543490611",
        sheetId: 8,
        reasonCode: "OPERATOR_CONFIRMED",
      },
    ],
  ]);
});

test("数据单 API 支持确认、标记未开播和重置清零", async () => {
  const calls = [];
  const router = createRouter({
    async confirm(id, input) {
      calls.push(["confirm", id, input]);
      return { id: Number(id), status: "completed" };
    },
    async markNotStarted(id, input) {
      calls.push(["not-started", id, input]);
      return { id: Number(id), status: "not_started" };
    },
    async reset(id) {
      calls.push(["reset", id]);
      return { id: Number(id), status: "pending" };
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: router,
  });

  const confirmResponse = await request(app)
    .post("/api/live-data-sheets/8/confirm")
    .send({});
  const notStartedResponse = await request(app)
    .post("/api/live-data-sheets/9/not-started")
    .send({ reason: "临时停播" });
  const resetResponse = await request(app)
    .post("/api/live-data-sheets/10/reset")
    .send({});

  assert.equal(confirmResponse.status, 200);
  assert.equal(notStartedResponse.status, 200);
  assert.equal(resetResponse.status, 200);
  assert.equal(calls[0][0], "confirm");
  assert.equal(calls[1][0], "not-started");
  assert.deepEqual(calls[2], ["reset", "10"]);
});

test("直播数据单 API 只列出待归属插件输入，并通过稳定 ID 归属", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async listUnresolvedPluginInputs() {
        calls.push(["list-unresolved"]);
        return [{ id: 41, submissionKey: "plugin:live:unknown:1" }];
      },
      async assignUnresolvedInput(inputVersionId, input) {
        calls.push(["assign", inputVersionId, input]);
        return { status: 202, inputVersion: { id: Number(inputVersionId), sheetId: input.sheetId } };
      },
    }),
  });

  const listed = await request(app).get("/api/live-data-sheets/unresolved-inputs");
  const assigned = await request(app)
    .post("/api/live-data-sheets/input-submissions/41/assign")
    .send({ sheetId: 8, expectedRevision: 3 });

  assert.equal(listed.status, 200);
  assert.equal(listed.body.data[0].id, 41);
  assert.equal(assigned.status, 202);
  assert.deepEqual(calls[0], ["list-unresolved"]);
  assert.deepEqual(calls[1], ["assign", "41", { sheetId: 8, expectedRevision: 3 }]);
});

test("数据单 API 拒绝确认时的直接人工字段覆盖", async () => {
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async confirm() {
        throw new Error("不应调用确认服务");
      },
    }),
  });

  const response = await request(app)
    .post("/api/live-data-sheets/8/confirm")
    .send({ manualOverrides: { liveRevenue: 1200 } });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "SHEET_MANUAL_OVERRIDE_REMOVED");
});

test("直播数据单恢复历史版本通过专用追加版本接口", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async restoreMetricVersion(sheetId, metricVersionId, input) {
        calls.push([sheetId, metricVersionId, input]);
        return { accepted: true, status: 200, sheet: { id: Number(sheetId), status: "needs_review" } };
      },
    }),
  });

  const response = await request(app)
    .post("/api/live-data-sheets/8/metric-versions/31/restore")
    .send({ expectedRevision: 4, reopen: false });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [["8", "31", { expectedRevision: 4, reopen: false }]]);
});

test("数据单 API 只接受版本化插件输入，不再开放直接指标导入", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async submitPluginInput(input) {
        calls.push(input);
        return { accepted: true, status: 201, sheet: { id: 8, status: "needs_review" } };
      },
    }, { async admit(_type, input) { return { input }; } }),
  });
  const response = await request(app)
    .post("/api/live-data-sheets/input-submissions")
    .send({ operationToken: "signed", submissionKey: "plugin:8:1", rawPayload: {} })
    .expect(201);
  const legacyResponse = await request(app)
    .post("/api/live-data-sheets/8/import")
    .send({ metrics: {} });

  assert.equal(response.body.data.accepted, true);
  assert.equal(calls[0].operationToken, "signed");
  assert.equal(legacyResponse.status, 404);
});

test("直播数据单审核 API 只暴露候选流，并移除截图池直写入口", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async getReview(id) {
        calls.push(["review", id]);
        return { sheet: { id: Number(id), status: "needs_review" } };
      },
      async prepareOcrInput(id, input) {
        calls.push(["preview", id, input.file.mimetype]);
        return { id: 17, basePatch: { liveRevenue: 1200 } };
      },
      async submitOcrInput(id, input) {
        calls.push(["submit", id, input]);
        return { status: 202, inputVersionId: 19 };
      },
      async submitManualInput(id, input) {
        calls.push(["manual", id, input]);
        return { status: 202, inputVersionId: 20 };
      },
      async ignoreInputCandidate(inputVersionId, input) {
        calls.push(["ignore", inputVersionId, input.reason]);
        return { ignored: true };
      },
    }),
  });

  const review = await request(app).get("/api/live-data-sheets/8/review");
  const preview = await request(app)
    .post("/api/live-data-sheets/8/ocr-previews")
    .field("payload", JSON.stringify({ capturedAt: "2026-08-14T10:00:00.000Z" }))
    .attach("image", Buffer.from("png"), {
      filename: "evidence.png",
      contentType: "image/png",
    });
  const submitted = await request(app)
    .post("/api/live-data-sheets/8/ocr-inputs")
    .send({ previewId: 17, basePatch: { liveRevenue: 1300 }, expectedRevision: 4 });
  const ignored = await request(app)
    .post("/api/live-data-sheets/input-candidates/19/ignore")
    .send({ reason: "截图重复" });
  const manual = await request(app)
    .post("/api/live-data-sheets/8/manual-inputs")
    .send({
      basePatch: { liveRevenue: 1300 },
      reason: "插件异常且无可用截图，按后台账单人工核算",
      expectedRevision: 4,
    });
  const legacySnapshots = await request(app).get("/api/live-data-sheets/8/snapshots");
  const legacyOcr = await request(app)
    .post("/api/live-data-sheets/8/snapshots/4/ocr")
    .send({});

  assert.equal(review.status, 200);
  assert.equal(preview.status, 201);
  assert.equal(submitted.status, 202);
  assert.equal(manual.status, 202);
  assert.equal(ignored.status, 200);
  assert.equal(legacySnapshots.status, 404);
  assert.equal(legacyOcr.status, 404);
  assert.deepEqual(calls[0], ["review", "8"]);
  assert.deepEqual(calls[1], ["preview", "8", "image/png"]);
  assert.deepEqual(calls[2][0], "submit");
  assert.deepEqual(calls[3], ["ignore", "19", "截图重复"]);
  assert.equal(calls[4][0], "manual");
  assert.equal(calls[4][2].reason, "插件异常且无可用截图，按后台账单人工核算");
});

test("数据单 API 支持新增实际续播段和导出实际数据", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async createActualSegment(id, input) {
        calls.push(["segment", id, input]);
        return { id: 9, segmentNo: 2 };
      },
      async deleteActualSegment(id) {
        calls.push(["delete-segment", id]);
        return { id: Number(id), segmentNo: 2, deleted: true };
      },
      async exportActual(input) {
        calls.push(["export", input]);
        return { filename: "直播实际数据单.xlsx", buffer: Buffer.from("xlsx") };
      },
    }),
  });

  const segmentResponse = await request(app)
    .post("/api/live-data-sheets/8/actual-segments")
    .send({ startMinute: 760, endMinute: 900 });
  const exportResponse = await request(app)
    .get("/api/live-data-sheets/export?month=2026-06");
  const deleteResponse = await request(app)
    .delete("/api/live-data-sheets/9/actual-segment");

  assert.equal(segmentResponse.status, 201);
  assert.equal(segmentResponse.body.data.segmentNo, 2);
  assert.equal(exportResponse.status, 200);
  assert.equal(deleteResponse.status, 200);
  assert.equal(deleteResponse.body.data.deleted, true);
  assert.match(exportResponse.headers["content-disposition"], /attachment/);
  assert.deepEqual(calls[0], ["segment", "8", { startMinute: 760, endMinute: 900 }]);
  assert.equal(calls[1][0], "export");
  assert.equal(calls[1][1].month, "2026-06");
  assert.deepEqual(calls[2], ["delete-segment", "9"]);
});
