const tencentcloud = require("tencentcloud-sdk-nodejs");

function normalizeOcrResponse(response) {
  const payload = response?.Response || response || {};
  const detections = Array.isArray(payload.TextDetections)
    ? payload.TextDetections
    : [];

  return {
    requestId: payload.RequestId || null,
    detections: detections.map((detection) => ({
      DetectedText: detection.DetectedText || "",
      Confidence: Number(detection.Confidence) || null,
      Polygon: Array.isArray(detection.Polygon)
        ? detection.Polygon.map((point) => ({
            X: Number(point.X),
            Y: Number(point.Y),
          }))
        : [],
      AdvancedInfo: detection.AdvancedInfo || "",
    })),
    raw: payload,
  };
}

function createTencentClient(config) {
  const OcrClient = tencentcloud.ocr.v20181119.Client;
  return new OcrClient({
    credential: {
      secretId: config.secretId,
      secretKey: config.secretKey,
    },
    region: config.region,
    profile: {
      httpProfile: {
        endpoint: "ocr.tencentcloudapi.com",
      },
    },
  });
}

function createTencentOcr(config, dependencies = {}) {
  const client = dependencies.client || createTencentClient(config);

  return {
    async recognize(buffer) {
      const startedAt = Date.now();
      const response = await client.GeneralAccurateOCR({
        ImageBase64: buffer.toString("base64"),
        IsWords: true,
      });
      const normalized = normalizeOcrResponse(response);
      return {
        ...normalized,
        elapsedMs: Date.now() - startedAt,
      };
    },
  };
}

module.exports = {
  createTencentOcr,
  normalizeOcrResponse,
};
