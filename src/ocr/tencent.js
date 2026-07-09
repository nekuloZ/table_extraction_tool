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

function isRetryableOcrError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "").toLowerCase();
  return (
    ["ECONNRESET", "ETIMEDOUT", "ESOCKETTIMEDOUT", "EAI_AGAIN"].includes(code) ||
    message.includes("socket hang up") ||
    message.includes("timeout")
  );
}

function publicOcrError(error) {
  const wrapped = new Error("OCR 服务连接失败，请稍后重试");
  wrapped.status = 502;
  wrapped.expose = true;
  wrapped.cause = error;
  return wrapped;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTencentOcr(config, dependencies = {}) {
  const client = dependencies.client || createTencentClient(config);
  const sleep = dependencies.sleep || wait;
  const maxAttempts = Math.max(1, Number(config?.maxAttempts || 2));
  const retryDelayMs = Math.max(0, Number(config?.retryDelayMs || 300));

  return {
    async recognize(buffer) {
      const startedAt = Date.now();
      let response;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          response = await client.GeneralAccurateOCR({
            ImageBase64: buffer.toString("base64"),
            IsWords: true,
          });
          break;
        } catch (error) {
          const shouldRetry =
            attempt < maxAttempts && isRetryableOcrError(error);
          if (!shouldRetry) {
            throw isRetryableOcrError(error) ? publicOcrError(error) : error;
          }
          await sleep(retryDelayMs);
        }
      }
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
  isRetryableOcrError,
  normalizeOcrResponse,
};
