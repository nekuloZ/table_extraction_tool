const assert = require("node:assert/strict");
const test = require("node:test");

const { createSnapshotService } = require("../src/services/snapshot-service");
const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("../src/domain/qianchuan-metric-definitions");

function detection(text, left, top, right, bottom) {
  return {
    DetectedText: text,
    Confidence: 100,
    Polygon: [
      { X: left, Y: top },
      { X: right, Y: top },
      { X: right, Y: bottom },
      { X: left, Y: bottom },
    ],
  };
}

test("上传按 R2、OCR、解析、数据库顺序保存并比较上一条", async () => {
  const calls = [];
  const repository = {
    async insertSnapshot(snapshot) {
      calls.push(["db", snapshot]);
      return {
        id: 2,
        uploaded_at: "2026-06-21T06:30:00.000Z",
        business_date: "2026-06-21",
        source_ip: "203.0.113.10",
        ...snapshot,
      };
    },
    async getPreviousSnapshot() {
      return {
        id: 1,
        metrics: {
          dealItems: { value: 1, kind: "counter" },
        },
      };
    },
  };
  const service = createSnapshotService({
    repository,
    storage: {
      async uploadBuffer() {
        calls.push(["r2"]);
        return "table-extraction/2026/06/21/image.png";
      },
    },
    ocr: {
      async recognize() {
        calls.push(["ocr"]);
        return {
          requestId: "request-1",
          elapsedMs: 1200,
          raw: { RequestId: "request-1" },
          detections: [
            detection("成交件数", 100, 20, 170, 40),
            detection("2", 100, 50, 120, 75),
          ],
        };
      },
    },
    readImageSize: () => ({ width: 1334, height: 773, type: "png" }),
    now: () => new Date("2026-06-21T06:30:00.000Z"),
  });

  const result = await service.uploadSnapshot({
    file: {
      buffer: Buffer.from("image"),
      originalname: "dashboard.png",
      mimetype: "image/png",
      size: 5,
    },
    sourceIp: "::ffff:203.0.113.10",
  });

  assert.deepEqual(
    calls.slice(0, 2).map(([name]) => name),
    ["r2", "ocr"]
  );
  assert.equal(calls[2][0], "db");
  assert.equal(result.snapshot.metrics.dealItems.value, 2);
  assert.equal(result.comparison.dealItems.growthRate, 100);
  assert.equal(result.snapshot.sourceIp, "203.0.113.10");
});

test("初次上传 OCR 连接失败时保存失败快照并返回可读错误", async () => {
  const inserts = [];
  const service = createSnapshotService({
    repository: {
      async insertSnapshot(snapshot) {
        inserts.push(snapshot);
        return {
          id: inserts.length,
          uploaded_at: "2026-06-21T06:30:00.000Z",
          business_date: "2026-06-21",
          ...snapshot,
        };
      },
    },
    storage: {
      async uploadBuffer() {
        return "table-extraction/2026/06/21/image.png";
      },
    },
    ocr: {
      async recognize() {
        const error = new Error("socket hang up");
        error.code = "ECONNRESET";
        throw error;
      },
    },
    readImageSize: () => ({ width: 1334, height: 773, type: "png" }),
    now: () => new Date("2026-06-21T06:30:00.000Z"),
  });

  await assert.rejects(
    () =>
      service.uploadSnapshot({
        file: {
          buffer: Buffer.from("image"),
          originalname: "dashboard.png",
          mimetype: "image/png",
          size: 5,
        },
        sourceIp: "203.0.113.10",
      }),
    (error) => {
      assert.equal(error.message, "OCR 服务连接失败，请稍后重试");
      assert.equal(error.status, 502);
      assert.equal(error.expose, true);
      return true;
    }
  );

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].status, "failed");
  assert.equal(inserts[0].errorMessage, "OCR 服务连接失败，请稍后重试");
});

test("数据单上传使用数据单日期并把快照关联到数据单", async () => {
  let inserted;
  const service = createSnapshotService({
    repository: {
      async insertSnapshot(snapshot) {
        inserted = snapshot;
        return {
          id: 3,
          uploaded_at: "2026-06-23T06:30:00.000Z",
          business_date: snapshot.businessDate,
          live_data_sheet_id: snapshot.liveDataSheetId,
          ...snapshot,
        };
      },
    },
    storage: {
      async uploadBuffer() {
        return "table-extraction/image.png";
      },
    },
    ocr: {
      async recognize() {
        return {
          requestId: "request-3",
          elapsedMs: 100,
          raw: {},
          detections: [
            detection("成交件数", 100, 20, 170, 40),
            detection("2", 100, 50, 120, 75),
          ],
        };
      },
    },
    readImageSize: () => ({ width: 1334, height: 773, type: "png" }),
  });

  const result = await service.uploadSnapshot({
    file: {
      buffer: Buffer.from("image"),
      originalname: "dashboard.png",
      mimetype: "image/png",
      size: 5,
    },
    sourceIp: "127.0.0.1",
    businessDate: "2026-06-22",
    liveDataSheetId: 18,
    capturedAt: "2026-06-22T12:00:00.000Z",
    roomName: "直播间 1",
    accountName: "大号",
    profileType: "compass_live_dashboard",
    compare: false,
  });

  assert.equal(inserted.businessDate, "2026-06-22");
  assert.equal(inserted.liveDataSheetId, 18);
  assert.equal(inserted.capturedAt.toISOString(), "2026-06-22T12:00:00.000Z");
  assert.equal(inserted.roomName, "直播间 1");
  assert.equal(inserted.accountName, "大号");
  assert.equal(inserted.profileType, "compass_live_dashboard");
  assert.equal(result.snapshot.liveDataSheetId, 18);
  assert.deepEqual(result.comparison, {});
});

test("低分辨率图片在产生 OCR 费用前被拒绝", async () => {
  let uploaded = false;
  const service = createSnapshotService({
    repository: {},
    storage: {
      async uploadBuffer() {
        uploaded = true;
      },
    },
    ocr: {},
    readImageSize: () => ({ width: 129, height: 99, type: "png" }),
  });

  await assert.rejects(
    service.uploadSnapshot({
      file: {
        buffer: Buffer.from("tiny"),
        originalname: "tiny.png",
        mimetype: "image/png",
        size: 4,
      },
      sourceIp: "127.0.0.1",
    }),
    /图片分辨率过低/
  );
  assert.equal(uploaded, false);
});

test("当天历史按时间倒序返回，并逐条与上一条比较", async () => {
  const service = createSnapshotService({
    repository: {
      async listSnapshots() {
        return [
          {
            id: 2,
            uploaded_at: "2026-06-21T06:30:00.000Z",
            metrics: { dealItems: { value: 3, kind: "counter" } },
          },
          {
            id: 1,
            uploaded_at: "2026-06-21T06:00:00.000Z",
            metrics: { dealItems: { value: 2, kind: "counter" } },
          },
        ];
      },
    },
    storage: {},
    ocr: {},
  });

  const rows = await service.listDay("2026-06-21");

  assert.equal(rows[0].snapshot.id, 2);
  assert.equal(rows[0].comparison.dealItems.delta, 1);
  assert.deepEqual(rows[1].comparison, {});
});

test("原图地址指向应用解密接口", async () => {
  const service = createSnapshotService({
    repository: {
      async getSnapshot() {
        return {
          id: 9,
          image_object_key: "table-extraction/encrypted.bin",
          mime_type: "image/png",
        };
      },
    },
    storage: {
      async downloadBuffer() {
        return Buffer.from("image");
      },
    },
    ocr: {},
  });

  assert.deepEqual(await service.getImageUrl(9), {
    url: "/api/snapshots/9/image",
  });
  assert.deepEqual(await service.getImage(9), {
    buffer: Buffer.from("image"),
    mimeType: "image/png",
  });
});

test("详情查询将 PostgreSQL DATE 标准化后再查上一条", async () => {
  let previousDate;
  const service = createSnapshotService({
    repository: {
      async getSnapshot() {
        return {
          id: 2,
          business_date: new Date("2026-06-21T00:00:00.000Z"),
          metrics: { dealItems: { value: 2, kind: "counter" } },
        };
      },
      async getPreviousSnapshot(businessDate) {
        previousDate = businessDate;
        return {
          id: 1,
          metrics: { dealItems: { value: 1, kind: "counter" } },
        };
      },
    },
    storage: {},
    ocr: {},
  });

  const detail = await service.getSnapshotDetails(2);

  assert.equal(previousDate, "2026-06-21");
  assert.equal(detail.snapshot.businessDate, "2026-06-21");
  assert.equal(detail.comparison.dealItems.delta, 1);
});

test("可用已保存 OCR 原文按新 definitions 重算截图指标", async () => {
  let saved;
  const service = createSnapshotService({
    repository: {
      async getSnapshot() {
        return {
          id: 21,
          image_width: 3200,
          image_height: 1800,
          business_date: "2026-07-06",
          status: "success",
          ocr_request_id: "ocr-old",
          ocr_elapsed_ms: 800,
          ocr_raw: {
            TextDetections: [
              detection("实时在线人数", 253, 1088, 443, 1137),
              detection("4", 324, 1146, 372, 1214),
            ],
          },
          metrics: {},
          modules: {},
        };
      },
      async updateSnapshotRecognition(id, input) {
        saved = { id, input };
        return {
          id,
          image_width: 3200,
          image_height: 1800,
          business_date: "2026-07-06",
          ...input,
        };
      },
    },
    storage: {},
    ocr: {},
  });

  const snapshot = await service.reprocessSnapshotMetrics(21, {
    definitions: QIANCHUAN_METRIC_DEFINITIONS,
  });

  assert.equal(saved.id, 21);
  assert.equal(saved.input.ocrRequestId, "ocr-old");
  assert.equal(snapshot.metrics.qianchuanOnlineViewers.value, 4);
  assert.equal(
    snapshot.metrics.qianchuanOnlineViewers.label,
    "下播/接播前在线人数"
  );
});
