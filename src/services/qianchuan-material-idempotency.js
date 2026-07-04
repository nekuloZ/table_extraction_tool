const crypto = require("node:crypto");

function stableValue(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stableValue);
  if (typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = stableValue(value[key]);
        return result;
      }, {});
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(stableValue(value));
}

function normalizeCaptureMoment(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isFinite(date.getTime())) return date.toISOString();
  return String(value).trim();
}

function captureMomentFromInput(input = {}) {
  const rawPayload = input.rawPayload || {};
  return normalizeCaptureMoment(
    input.capturedAt ||
      input.uploadedAt ||
      input.finishedAt ||
      rawPayload.capturedAt ||
      rawPayload.uploadedAt ||
      rawPayload.finishedAt
  );
}

function hashFingerprint(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function buildMaterialImportFingerprint({ input = {}, context = {}, payload }) {
  const capturedAt = captureMomentFromInput(input);
  if (!capturedAt || !payload) return "";
  const payloadIdentity = Array.isArray(payload.tabs)
    ? {
        tabs: payload.tabs.map((tab) => ({
          tabType: tab.tabType || "",
          source: tab.source || "",
          rawRecords: tab.rawRecords || [],
          tabSummary: tab.tabSummary || null,
        })),
      }
    : {
        tabType: payload.tabType || "",
        source: payload.source || "",
        rawRecords: payload.rawRecords || [],
        tabSummary: payload.tabSummary || null,
      };
  return hashFingerprint(
    stableStringify({
      version: 2,
      capturedAt,
      businessDate: context.businessDate || "",
      roomName: context.roomName || "",
      accountName: context.accountName || "",
      ...payloadIdentity,
    })
  );
}

module.exports = {
  buildMaterialImportFingerprint,
  captureMomentFromInput,
  stableStringify,
};
