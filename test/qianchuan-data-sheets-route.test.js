const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createQianchuanDataSheetsRouter,
} = require("../src/routes/qianchuan-data-sheets");

function createRouter(service = {}) {
  return createQianchuanDataSheetsRouter({
    service,
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
}

test("千川数据单 API 支持确认和重置清零", async () => {
  const calls = [];
  const router = createRouter({
    async confirm(id, input) {
      calls.push(["confirm", id, input]);
      return { id: Number(id), status: "completed" };
    },
    async reset(id) {
      calls.push(["reset", id]);
      return { id: Number(id), status: "pending" };
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: router,
  });

  const confirmResponse = await request(app)
    .post("/api/qianchuan-data-sheets/8/confirm")
    .send({});
  const resetResponse = await request(app)
    .post("/api/qianchuan-data-sheets/8/reset")
    .send({});

  assert.equal(confirmResponse.status, 200);
  assert.equal(resetResponse.status, 200);
  assert.equal(calls[0][0], "confirm");
  assert.deepEqual(calls[1], ["reset", "8"]);
});

test("千川数据单 API 只通过显式接口关联实际直播数据单", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async bindLiveDataSheet(id, input) {
        calls.push([id, input]);
        return { id: Number(id), liveDataSheetId: input.liveDataSheetId };
      },
    }),
  });

  const response = await request(app)
    .post("/api/qianchuan-data-sheets/8/live-data-sheet-link")
    .send({
      liveDataSheetId: 31,
      expectedRevision: 4,
      liveExpectedRevision: 9,
      reason: "核对实际场次",
    });
  const removedContinuation = await request(app)
    .patch("/api/qianchuan-data-sheets/8/continuation")
    .send({ mode: "manual_yes", predecessorSheetId: 7 });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [["8", {
    liveDataSheetId: 31,
    expectedRevision: 4,
    liveExpectedRevision: 9,
    reason: "核对实际场次",
  }]]);
  assert.equal(removedContinuation.status, 404);
});

test("千川数据单 API 只展示实际录入的人工关联候选", async () => {
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async listLiveDataSheetLinkCandidates(id) {
        assert.equal(id, "8");
        return [{ id: 31, occurrenceState: "recorded", revision: 9 }];
      },
    }),
  });

  const response = await request(app).get(
    "/api/qianchuan-data-sheets/8/live-data-sheet-link-candidates"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, [
    { id: 31, occurrenceState: "recorded", revision: 9 },
  ]);
});

test("千川数据单 API 只列出待归属插件输入，并通过稳定 ID 归属", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async listUnresolvedPluginInputs() {
        calls.push(["list-unresolved"]);
        return [{ id: 51, submissionKey: "plugin:qianchuan:unknown:1" }];
      },
      async assignUnresolvedInput(inputVersionId, input) {
        calls.push(["assign", inputVersionId, input]);
        return { status: 202, inputVersion: { id: Number(inputVersionId), sheetId: input.sheetId } };
      },
    }),
  });

  const listed = await request(app).get("/api/qianchuan-data-sheets/unresolved-inputs");
  const assigned = await request(app)
    .post("/api/qianchuan-data-sheets/input-submissions/51/assign")
    .send({ sheetId: 18, expectedRevision: 6 });

  assert.equal(listed.status, 200);
  assert.equal(listed.body.data[0].id, 51);
  assert.equal(assigned.status, 202);
  assert.deepEqual(calls[0], ["list-unresolved"]);
  assert.deepEqual(calls[1], ["assign", "51", { sheetId: 18, expectedRevision: 6 }]);
});

test("千川数据单 API 拒绝确认时的直接人工字段覆盖", async () => {
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async confirm() {
        throw new Error("不应调用确认服务");
      },
    }),
  });

  const response = await request(app)
    .post("/api/qianchuan-data-sheets/8/confirm")
    .send({ manualOverrides: { qianchuanSpend: 1200 } });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "SHEET_MANUAL_OVERRIDE_REMOVED");
});

test("千川数据单恢复历史版本通过专用追加版本接口", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async restoreMetricVersion(sheetId, metricVersionId, input) {
        calls.push([sheetId, metricVersionId, input]);
        return { accepted: true, status: 200, sheet: { id: Number(sheetId), status: "needs_review" } };
      },
    }),
  });

  const response = await request(app)
    .post("/api/qianchuan-data-sheets/12/metric-versions/41/restore")
    .send({ expectedRevision: 6, reopen: true, completedRevisions: { 13: 2 } });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [["12", "41", {
    expectedRevision: 6,
    reopen: true,
    completedRevisions: { 13: 2 },
  }]]);
});


test("千川数据单 API 只接受版本化插件输入，并拒绝旧结构化导入", async () => {
  const calls = [];
  const router = createRouter({
    async submitPluginInput(input) {
      calls.push(input);
      return { accepted: true, status: 201, sheet: { id: 82, status: "needs_review" } };
    },
  });
  const app = createApp({ config: { trustProxy: false }, qianchuanDataSheetRouter: router });
  const response = await request(app)
    .post("/api/qianchuan-data-sheets/input-submissions")
    .send({ operationToken: "signed", submissionKey: "plugin:82:1", rawPayload: {} });
  const legacyResponse = await request(app)
    .post("/api/qianchuan-data-sheets/82/structured-import")
    .send({ metrics: {} });

  assert.equal(response.status, 201);
  assert.equal(calls[0].operationToken, "signed");
  assert.equal(legacyResponse.status, 404);
});


test("千川数据单 API 返回版本化输入证据", async () => {
  const router = createRouter({
    async listInputEvidence(sheetId) {
      assert.equal(sheetId, "12");
      return [{ id: 4, status: "adopted", metricsCount: 36 }];
    },
  });
  const app = createApp({ config: { trustProxy: false }, qianchuanDataSheetRouter: router });
  const response = await request(app).get("/api/qianchuan-data-sheets/12/input-evidence");

  assert.equal(response.status, 200);
  assert.equal(response.body.data[0].metricsCount, 36);
});

test("千川 OCR 补录必须先预览再提交候选，旧截图池入口已移除", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: createRouter({
      async prepareOcrInput(id, input) {
        calls.push(["preview", id, input.file.mimetype]);
        return { id: 27, basePatch: { qianchuanSpend: 200 } };
      },
      async submitOcrInput(id, input) {
        calls.push(["submit", id, input.previewId]);
        return { status: 202, inputVersionId: 28 };
      },
      async submitManualInput(id, input) {
        calls.push(["manual", id, input]);
        return { status: 202, inputVersionId: 29 };
      },
    }),
  });

  const preview = await request(app)
    .post("/api/qianchuan-data-sheets/12/ocr-previews")
    .attach("image", Buffer.from("png"), {
      filename: "qianchuan.png",
      contentType: "image/png",
    });
  const submitted = await request(app)
    .post("/api/qianchuan-data-sheets/12/ocr-inputs")
    .send({ previewId: 27, expectedRevision: 5 });
  const manual = await request(app)
    .post("/api/qianchuan-data-sheets/12/manual-inputs")
    .send({
      basePatch: { qianchuanSpend: 200 },
      reason: "插件异常且无截图，按账户账单人工核算",
      expectedRevision: 5,
    });
  const legacySnapshot = await request(app).get(
    "/api/qianchuan-data-sheets/12/snapshots"
  );
  const legacySwitch = await request(app)
    .patch("/api/qianchuan-data-sheets/12/current-snapshot")
    .send({ snapshotId: 8 });

  assert.equal(preview.status, 201);
  assert.equal(submitted.status, 202);
  assert.equal(manual.status, 202);
  assert.equal(legacySnapshot.status, 404);
  assert.equal(legacySwitch.status, 404);
  assert.deepEqual(calls[0], ["preview", "12", "image/png"]);
  assert.deepEqual(calls[1], ["submit", "12", 27]);
  assert.equal(calls[2][0], "manual");
  assert.equal(calls[2][2].reason, "插件异常且无截图，按账户账单人工核算");
});
