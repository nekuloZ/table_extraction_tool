const crypto = require("node:crypto");
const { sheetError } = require("./sheet-errors");
const { stableStringify } = require("./sheet-input-token");

function text(value) {
  return String(value || "").trim();
}

function inputEvidence(input) {
  return Array.isArray(input?.evidence) ? input.evidence : [];
}

function rawPayloadBuffer(input) {
  const rawPayload = input?.raw_payload ?? input?.rawPayload;
  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    return null;
  }
  return Buffer.from(stableStringify(rawPayload), "utf8");
}

function unavailable(reason, evidenceIndex) {
  throw sheetError("候选证据不可读，不能采用或确认", {
    status: 409,
    code: "EVIDENCE_UNAVAILABLE",
    details: { reason, evidenceIndex },
  });
}

async function assertInputEvidenceAvailable(
  input,
  { downloadObject = null, downloadSnapshot = null } = {}
) {
  const evidence = inputEvidence(input);
  if (!evidence.length) {
    if (text(input?.source_type || input?.sourceType) === "manual_calculated") {
      return { checked: 0 };
    }
    return unavailable("missing_reference", null);
  }

  for (const [index, item] of evidence.entries()) {
    const objectKey = text(item?.objectKey || item?.object_key);
    const snapshotId = Number(item?.snapshotId || item?.snapshot_id);
    const inlinePayload = item?.inlinePayload === true;
    const expectedHash = text(item?.contentSha256 || item?.content_sha256).toLowerCase();
    let buffer;
    try {
      if (objectKey && typeof downloadObject === "function") {
        buffer = await downloadObject(objectKey);
      } else if (Number.isInteger(snapshotId) && snapshotId > 0 && typeof downloadSnapshot === "function") {
        const image = await downloadSnapshot(snapshotId);
        buffer = image?.buffer || image;
      } else if (inlinePayload) {
        buffer = rawPayloadBuffer(input);
      } else {
        unavailable("missing_reader", index);
      }
    } catch (error) {
      if (error?.code === "EVIDENCE_UNAVAILABLE") throw error;
      return unavailable("object_unreadable", index);
    }
    if (!Buffer.isBuffer(buffer)) return unavailable("invalid_content", index);
    if (expectedHash) {
      const actualHash = crypto.createHash("sha256").update(buffer).digest("hex");
      if (actualHash !== expectedHash) return unavailable("content_digest_mismatch", index);
    }
  }
  return { checked: evidence.length };
}

function createStorageEvidenceVerifier({ storage = null, snapshotService = null } = {}) {
  return (input) =>
    assertInputEvidenceAvailable(input, {
      downloadObject: storage?.downloadBuffer
        ? (objectKey) => storage.downloadBuffer(objectKey)
        : null,
      downloadSnapshot: snapshotService?.getImage
        ? (snapshotId) => snapshotService.getImage(snapshotId)
        : null,
    });
}

module.exports = {
  assertInputEvidenceAvailable,
  createStorageEvidenceVerifier,
};
