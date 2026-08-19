const crypto = require("node:crypto");
const {
  issueSheetInputToken,
  stableStringify,
  verifySheetInputToken,
} = require("./sheet-input-token");
const { sheetError } = require("./sheet-errors");

const SOURCE_TYPES = new Set(["plugin_auto", "ocr_manual", "manual_calculated"]);
const REVIEW_REASON_CODES = new Set([
  "SHEET_INPUT_TARGET_UNRESOLVED",
  "SHEET_INPUT_REVISION_CONFLICT",
  "SHEET_INPUT_SUBMISSION_CONFLICT",
  "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
  "SHEET_INPUT_SCHEMA_UNSUPPORTED",
  "SHEET_INPUT_COMPLETED_PROTECTED",
  "SHEET_DOWNSTREAM_COMPLETED_CONFLICT",
  "SHEET_INPUT_CURRENT_MANUAL_PROTECTED",
]);

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function text(value) {
  return String(value || "").trim();
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hashInputPayload({ sheetType, sourceType, basePatch, rawPayload, evidence, manualReason = null }) {
  return sha256(
    stableStringify({
      sheetType,
      sourceType,
      basePatch: object(basePatch),
      rawPayload: object(rawPayload),
      manualReason: sourceType === "manual_calculated" ? text(manualReason) : null,
      evidence: (Array.isArray(evidence) ? evidence : []).map((item) => ({
        contentSha256: text(item?.contentSha256 || item?.content_sha256),
        objectKey: text(item?.objectKey || item?.object_key),
        snapshotId: Number(item?.snapshotId || item?.snapshot_id) || null,
        inlinePayload: item?.inlinePayload === true,
      })),
    })
  );
}

function normalizeEvidence(input, { required = true } = {}) {
  const list = Array.isArray(input) ? input : input ? [input] : [];
  const evidence = list.map((item) => {
    const source = object(item);
    const contentSha256 = text(source.contentSha256 || source.content_sha256);
    const objectKey = text(source.objectKey || source.object_key);
    const snapshotId = Number(source.snapshotId || source.snapshot_id);
    const inlinePayload = source.inlinePayload === true;
    if (!contentSha256 || !/^[a-f0-9]{64}$/i.test(contentSha256)) {
      throw sheetError("输入证据缺少内容摘要", {
        status: 400,
        code: "SHEET_INPUT_EVIDENCE_INVALID",
      });
    }
    if (
      !objectKey &&
      (!Number.isInteger(snapshotId) || snapshotId <= 0) &&
      !inlinePayload
    ) {
      throw sheetError("输入证据缺少不可变存储引用", {
        status: 400,
        code: "SHEET_INPUT_EVIDENCE_INVALID",
      });
    }
    return {
      contentSha256: contentSha256.toLowerCase(),
      ...(objectKey ? { objectKey } : {}),
      ...(Number.isInteger(snapshotId) && snapshotId > 0 ? { snapshotId } : {}),
      ...(inlinePayload ? { inlinePayload: true } : {}),
      mimeType: text(source.mimeType || source.mime_type) || null,
      originalFilename:
        text(source.originalFilename || source.original_filename) || null,
    };
  });
  if (required && !evidence.length) {
    throw sheetError("输入必须先持久化至少一份证据", {
      status: 400,
      code: "SHEET_INPUT_EVIDENCE_REQUIRED",
    });
  }
  return evidence;
}

function metricValueIsSupported(value) {
  const actual =
    value && typeof value === "object" && !Array.isArray(value)
      ? value.value
      : value;
  return (
    actual === null ||
    typeof actual === "string" ||
    (typeof actual === "number" && Number.isFinite(actual))
  );
}

function validateBasePatch({ sheetType, inputSchemaVersion, basePatch, registry }) {
  const patch = object(basePatch);
  const known = new Set(registry?.inputMetricKeys || []);
  const calculated = new Set(registry?.calculatedMetricKeys || []);
  const schemaVersion = text(registry?.schemaVersion);
  const unsupportedKeys = [];
  const ignoredCalculatedKeys = [];
  const sanitized = {};
  for (const [key, value] of Object.entries(patch)) {
    // 插件会完整采集页面指标；已知派生字段绝不能覆盖系统计算，
    // 但也不能把一次可用的原始输入误判为整包 schema 不兼容。
    if (calculated.has(key)) {
      ignoredCalculatedKeys.push(key);
      continue;
    }
    if (!known.has(key) || !metricValueIsSupported(value)) {
      unsupportedKeys.push(key);
      continue;
    }
    sanitized[key] = value;
  }
  const schemaSupported = Boolean(schemaVersion) && text(inputSchemaVersion) === schemaVersion;
  return {
    basePatch: sanitized,
    schemaSupported: schemaSupported && unsupportedKeys.length === 0,
    unsupportedKeys,
    ignoredCalculatedKeys,
    expectedSchemaVersion: schemaVersion || null,
    reasonCode:
      schemaSupported && unsupportedKeys.length === 0
        ? null
        : "SHEET_INPUT_SCHEMA_UNSUPPORTED",
    details: {
      ...(schemaSupported ? {} : { expectedSchemaVersion: schemaVersion || null }),
      ...(unsupportedKeys.length ? { unsupportedKeys } : {}),
      ...(ignoredCalculatedKeys.length ? { ignoredCalculatedKeys } : {}),
    },
  };
}

function normalizeSourceMetadata({ sourceType, sourceMetadata, capturedAt, actorId, actorName }) {
  const metadata = object(sourceMetadata);
  if (sourceType === "plugin_auto") {
    const pluginVersion = text(metadata.pluginVersion);
    if (!pluginVersion) {
      throw sheetError("插件输入缺少插件版本", {
        status: 400,
        code: "SHEET_INPUT_PLUGIN_METADATA_REQUIRED",
      });
    }
    return {
      ...metadata,
      pluginVersion,
      capturedAt: capturedAt || metadata.capturedAt || null,
    };
  }
  if (sourceType === "manual_calculated") {
    const calculationReason = text(metadata.calculationReason);
    if (!calculationReason) {
      throw sheetError("人工核算必须填写原因", {
        status: 400,
        code: "SHEET_INPUT_MANUAL_REASON_REQUIRED",
      });
    }
    return {
      ...metadata,
      calculationReason,
      operator: {
        actorId: text(actorId) || null,
        actorName: text(actorName) || null,
      },
    };
  }
  if (!Object.prototype.hasOwnProperty.call(metadata, "ocrRaw")) {
    throw sheetError("OCR 输入缺少 OCR 原文记录", {
      status: 400,
      code: "SHEET_INPUT_OCR_EVIDENCE_REQUIRED",
    });
  }
  return {
    ...metadata,
    ocrRaw: metadata.ocrRaw,
    operator: {
      actorId: text(actorId) || null,
      actorName: text(actorName) || null,
    },
  };
}

function normalizeSubmission({
  sheetType,
  sourceType,
  submissionKey,
  inputSchemaVersion,
  basePatch,
  rawPayload,
  evidence,
  sourceMetadata,
  capturedAt = null,
  actorId = null,
  actorName = null,
  registry,
}) {
  if (!["live", "qianchuan"].includes(sheetType)) {
    throw sheetError("数据单输入数据域无效", {
      status: 400,
      code: "SHEET_INPUT_DOMAIN_INVALID",
    });
  }
  if (!SOURCE_TYPES.has(sourceType)) {
    throw sheetError("数据单输入来源无效", {
      status: 400,
      code: "SHEET_INPUT_SOURCE_INVALID",
    });
  }
  const normalizedSubmissionKey = text(submissionKey);
  if (!normalizedSubmissionKey) {
    throw sheetError("数据单输入缺少 submissionKey", {
      status: 400,
      code: "SHEET_INPUT_SUBMISSION_KEY_REQUIRED",
    });
  }
  const normalizedSchemaVersion = text(inputSchemaVersion);
  if (!normalizedSchemaVersion) {
    throw sheetError("数据单输入缺少 input_schema_version", {
      status: 400,
      code: "SHEET_INPUT_SCHEMA_VERSION_REQUIRED",
    });
  }
  const normalizedEvidence = normalizeEvidence(evidence, {
    required: sourceType !== "manual_calculated",
  });
  const validation = validateBasePatch({
    sheetType,
    inputSchemaVersion: normalizedSchemaVersion,
    basePatch,
    registry,
  });
  const normalizedRawPayload = object(rawPayload);
  const normalizedMetadata = normalizeSourceMetadata({
    sourceType,
    sourceMetadata,
    capturedAt,
    actorId,
    actorName,
  });
  const payloadHash = hashInputPayload({
    sheetType,
    sourceType,
    basePatch: object(basePatch),
    rawPayload: normalizedRawPayload,
    evidence: normalizedEvidence,
    manualReason: normalizedMetadata.calculationReason || null,
  });
  return {
    sheetType,
    sourceType,
    submissionKey: normalizedSubmissionKey,
    inputSchemaVersion: normalizedSchemaVersion,
    basePatch: validation.basePatch,
    rawPayload: normalizedRawPayload,
    evidence: normalizedEvidence,
    sourceMetadata: normalizedMetadata,
    payloadHash,
    capturedAt,
    actorId,
    actorName,
    ...validation,
  };
}

function reviewResponse(input, reasonCode, { idempotent = false, details = {} } = {}) {
  return {
    accepted: false,
    pending: true,
    idempotent,
    status: 202,
    code: reasonCode,
    inputVersionId: Number(input.id),
    details,
  };
}

function isRootIdempotencyConflict(error) {
  return (
    error?.code === "23505" &&
    String(error?.constraint || "") === "sheet_input_versions_root_idempotency_idx"
  );
}

function createSheetInputVersioningService({
  repository,
  registries,
  tokenSecret,
  now = () => Date.now(),
  tokenTtlMs,
}) {
  if (!repository) throw new Error("数据单输入账本仓库未配置");
  if (!registries?.live || !registries?.qianchuan) {
    throw new Error("数据单输入字段注册表未配置");
  }

  function registryFor(sheetType) {
    const registry = registries[sheetType];
    if (!registry) throw new Error(`未知数据单输入字段域: ${sheetType}`);
    return registry;
  }

  async function persistRoot({
    submission,
    sheetId = null,
    reviewReasonCode = null,
    activeRepository = repository,
  }) {
    const existing = await activeRepository.findExactRoot({
      sheetType: submission.sheetType,
      sourceType: submission.sourceType,
      submissionKey: submission.submissionKey,
      payloadHash: submission.payloadHash,
    });
    if (existing) {
      return { input: existing, idempotent: true, submissionConflict: false };
    }
    const sameKey = await activeRepository.listRootBySubmissionKey({
      sheetType: submission.sheetType,
      sourceType: submission.sourceType,
      submissionKey: submission.submissionKey,
    });
    let input;
    try {
      input = await activeRepository.createInput({
        ...submission,
        sheetId,
        reviewReasonCode:
          reviewReasonCode ||
          (sameKey.length ? "SHEET_INPUT_SUBMISSION_CONFLICT" : submission.reasonCode),
      });
    } catch (error) {
      if (!isRootIdempotencyConflict(error)) throw error;
      const concurrent = await activeRepository.findExactRoot({
        sheetType: submission.sheetType,
        sourceType: submission.sourceType,
        submissionKey: submission.submissionKey,
        payloadHash: submission.payloadHash,
      });
      if (!concurrent) throw error;
      return { input: concurrent, idempotent: true, submissionConflict: false };
    }
    return { input, idempotent: false, submissionConflict: sameKey.length > 0 };
  }

  return {
    issuePluginToken({ sheetType, sheetId, revision, submissionKey, inputSchemaVersion }) {
      return issueSheetInputToken(
        {
          sheetType,
          sheetId,
          baseRevision: revision,
          submissionKey,
          inputSchemaVersion: inputSchemaVersion || registryFor(sheetType).schemaVersion,
        },
        { secret: tokenSecret, now, ttlMs: tokenTtlMs }
      );
    },

    verifyPluginToken(token) {
      return verifySheetInputToken(token, { secret: tokenSecret, now });
    },

    normalizeSubmission(input) {
      return normalizeSubmission({
        ...input,
        registry: registryFor(input.sheetType),
      });
    },

    async persistRootCandidate(input) {
      const submission = this.normalizeSubmission(input);
      return persistRoot({
        submission,
        sheetId: input.sheetId || null,
        reviewReasonCode: input.reviewReasonCode || null,
        activeRepository: input.repository || repository,
      });
    },

    async assignUnresolvedInput({
      inputVersionId,
      sheetType,
      sheetId,
      repository: activeRepository = repository,
    }) {
      const original = await activeRepository.getInputForUpdate(inputVersionId);
      if (!original) {
        throw sheetError("待归属输入不存在", { status: 404, code: "SHEET_INPUT_NOT_FOUND" });
      }
      if (original.sheet_type !== sheetType) {
        throw sheetError("待归属输入与目标数据域不一致", {
          status: 409,
          code: "SHEET_INPUT_DOMAIN_MISMATCH",
        });
      }
      if (original.live_data_sheet_id || original.qianchuan_data_sheet_id) {
        throw sheetError("该输入已归属，不能改写原始记录", {
          status: 409,
          code: "SHEET_INPUT_ALREADY_ASSIGNED",
        });
      }
      const existing = await activeRepository.findAssignedChild({
        parentInputVersionId: original.id,
        sheetType,
        sheetId,
      });
      if (existing) return { input: existing, idempotent: true };
      const child = await activeRepository.createInput({
        sheetType,
        sheetId,
        parentInputVersionId: original.id,
        sourceType: original.source_type,
        submissionKey: original.submission_key,
        payloadHash: original.payload_hash,
        inputSchemaVersion: original.input_schema_version,
        basePatch: original.base_patch,
        rawPayload: original.raw_payload,
        evidence: original.evidence,
        sourceMetadata: original.source_metadata,
        actorId: original.actor_id,
        actorName: original.actor_name,
        capturedAt: original.captured_at,
        reviewReasonCode: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
      });
      return { input: child, idempotent: false };
    },

    reviewResponse,
  };
}

module.exports = {
  REVIEW_REASON_CODES,
  SOURCE_TYPES,
  createSheetInputVersioningService,
  hashInputPayload,
  normalizeEvidence,
  normalizeSubmission,
  reviewResponse,
  isRootIdempotencyConflict,
  validateBasePatch,
};
