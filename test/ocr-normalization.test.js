const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createTencentOcr,
  normalizeOcrResponse,
} = require("../src/ocr/tencent");

test("标准化 GeneralAccurateOCR 响应并保留坐标", () => {
  const normalized = normalizeOcrResponse({
    TextDetections: [
      {
        DetectedText: "曝光次数",
        Confidence: 100,
        Polygon: [
          { X: 10, Y: 20 },
          { X: 80, Y: 20 },
          { X: 80, Y: 40 },
          { X: 10, Y: 40 },
        ],
      },
    ],
    RequestId: "request-1",
  });

  assert.equal(normalized.requestId, "request-1");
  assert.equal(normalized.detections[0].DetectedText, "曝光次数");
  assert.equal(normalized.detections[0].Polygon[0].X, 10);
});

test("OCR 客户端发送整图 Base64 并开启单词坐标", async () => {
  let params;
  const client = {
    async GeneralAccurateOCR(nextParams) {
      params = nextParams;
      return { TextDetections: [], RequestId: "request-2" };
    },
  };
  const ocr = createTencentOcr({}, { client });

  const result = await ocr.recognize(Buffer.from("image"));

  assert.equal(params.ImageBase64, Buffer.from("image").toString("base64"));
  assert.equal(params.IsWords, true);
  assert.equal(result.requestId, "request-2");
  assert.ok(result.elapsedMs >= 0);
});
