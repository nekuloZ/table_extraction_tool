const { imageSize } = require("image-size");
const { compareSnapshots } = require("../domain/compare-snapshots");
const { extractSnapshot } = require("../domain/extract-snapshot");
const { toShanghaiDate } = require("../db");

function publicError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function publicOcrError(error) {
  if (error?.expose) return error;
  const wrapped = publicError("OCR 服务连接失败，请稍后重试", 502);
  wrapped.cause = error;
  return wrapped;
}

function normalizeIp(value) {
  return String(value || "").replace(/^::ffff:/, "") || null;
}

function normalizeBusinessDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value || "");
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : text;
}

function serializeSnapshot(row, { includeRaw = false } = {}) {
  const snapshot = {
    id: Number(row.id),
    uploadedAt: row.uploaded_at || row.uploadedAt || null,
    capturedAt: row.captured_at || row.capturedAt || row.uploaded_at || null,
    businessDate: normalizeBusinessDate(
      row.business_date || row.businessDate
    ),
    sourceIp: row.source_ip || row.sourceIp || null,
    imageObjectKey: row.image_object_key || row.imageObjectKey || null,
    originalFilename:
      row.original_filename || row.originalFilename || "upload.png",
    mimeType: row.mime_type || row.mimeType || null,
    imageWidth: Number(row.image_width || row.imageWidth || 0),
    imageHeight: Number(row.image_height || row.imageHeight || 0),
    fileSize: Number(row.file_size || row.fileSize || 0),
    status: row.status || "success",
    ocrRequestId: row.ocr_request_id || row.ocrRequestId || null,
    ocrElapsedMs: Number(row.ocr_elapsed_ms || row.ocrElapsedMs || 0),
    metrics: row.metrics || {},
    modules: row.modules || {},
    errorMessage: row.error_message || row.errorMessage || null,
    roomName: row.room_name || row.roomName || "",
    roomId:
      row.room_id === null || row.room_id === undefined
        ? null
        : Number(row.room_id),
    accountName: row.account_name || row.accountName || "",
    profileType: row.profile_type || row.profileType || "",
    liveDataSheetId:
      row.live_data_sheet_id === null ||
      row.live_data_sheet_id === undefined
        ? row.liveDataSheetId || null
        : Number(row.live_data_sheet_id),
    qianchuanDataSheetId:
      row.qianchuan_data_sheet_id === null ||
      row.qianchuan_data_sheet_id === undefined
        ? row.qianchuanDataSheetId || null
        : Number(row.qianchuan_data_sheet_id),
  };
  if (includeRaw) snapshot.ocrRaw = row.ocr_raw || row.ocrRaw || null;
  return snapshot;
}

function validateImage(file, dimensions) {
  if (!file?.buffer) throw publicError("请选择要上传的图片");
  if (!["image/png", "image/jpeg"].includes(file.mimetype)) {
    throw publicError("仅支持 PNG 或 JPEG 图片");
  }
  if (!["png", "jpg"].includes(dimensions.type)) {
    throw publicError("图片实际格式不是 PNG 或 JPEG");
  }
  if (dimensions.width < 600 || dimensions.height < 400) {
    throw publicError(
      `图片分辨率过低（${dimensions.width}×${dimensions.height}），请上传至少 600×400 的原始截图`
    );
  }
  if (dimensions.width > 10_000 || dimensions.height > 10_000) {
    throw publicError("图片边长不能超过 10000 像素");
  }
}

function snapshotOcrStatus(snapshot) {
  if (snapshot.status === "failed") return "failed";
  if (snapshot.ocrRequestId && Object.keys(snapshot.metrics || {}).length) {
    return "recognized";
  }
  if (snapshot.ocrRequestId) return "empty";
  return "pending";
}

function createSnapshotService({
  repository,
  storage,
  ocr,
  readImageSize = imageSize,
  now = () => new Date(),
}) {
  return {
    async uploadSnapshot({
      file,
      sourceIp,
      businessDate: requestedBusinessDate,
      liveDataSheetId,
      qianchuanDataSheetId,
      capturedAt,
      roomId,
      roomName,
      accountName,
      profileType,
      compare = true,
      definitions,
      retainOnOcrFailure = false,
    }) {
      let dimensions;
      try {
        dimensions = readImageSize(file.buffer);
      } catch {
        throw publicError("无法读取图片，请确认文件未损坏");
      }
      validateImage(file, dimensions);

      const receivedAt = now();
      const normalizedCapturedAt =
        capturedAt instanceof Date
          ? capturedAt
          : Number.isFinite(new Date(capturedAt).getTime())
            ? new Date(capturedAt)
            : receivedAt;
      const businessDate = requestedBusinessDate
        ? normalizeBusinessDate(requestedBusinessDate)
        : toShanghaiDate(normalizedCapturedAt);
      const normalizedIp = normalizeIp(sourceIp);
      const imageObjectKey = await storage.uploadBuffer({
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
        now: receivedAt,
      });

      try {
        let ocrResult;
        try {
          ocrResult = await ocr.recognize(file.buffer);
        } catch (error) {
          throw publicOcrError(error);
        }
        const extracted = extractSnapshot({
          detections: ocrResult.detections,
          width: dimensions.width,
          height: dimensions.height,
          definitions,
        });
        const row = await repository.insertSnapshot({
          businessDate,
          sourceIp: normalizedIp,
          imageObjectKey,
          originalFilename: file.originalname,
          mimeType: file.mimetype,
          imageWidth: dimensions.width,
          imageHeight: dimensions.height,
          fileSize: file.size ?? file.buffer.length,
          status: "success",
          ocrRequestId: ocrResult.requestId,
          ocrElapsedMs: ocrResult.elapsedMs,
          metrics: extracted.metrics,
          modules: extracted.modules,
          ocrRaw: ocrResult.raw,
          liveDataSheetId,
          qianchuanDataSheetId,
          capturedAt: normalizedCapturedAt,
          roomId,
          roomName,
          accountName,
          profileType,
        });
        const snapshot = serializeSnapshot(row);
        const previous =
          compare && repository.getPreviousSnapshot
            ? await repository.getPreviousSnapshot(businessDate, row.id)
            : null;
        return {
          snapshot,
          comparison: compare ? compareSnapshots(snapshot, previous) : {},
        };
      } catch (error) {
        if (repository.insertSnapshot) {
          const failed = await repository
            .insertSnapshot({
              businessDate,
              sourceIp: normalizedIp,
              imageObjectKey,
              originalFilename: file.originalname,
              mimeType: file.mimetype,
              imageWidth: dimensions.width,
              imageHeight: dimensions.height,
              fileSize: file.size ?? file.buffer.length,
              status: "failed",
              metrics: {},
              modules: {},
              errorMessage: error.message,
              liveDataSheetId,
              qianchuanDataSheetId,
              capturedAt: normalizedCapturedAt,
              roomId,
              roomName,
              accountName,
              profileType,
            })
            .catch(() => {});
          if (retainOnOcrFailure && failed) {
            return {
              snapshot: serializeSnapshot(failed),
              comparison: {},
              ocrFailed: true,
            };
          }
        }
        throw error;
      }
    },

    async listDay(businessDate = toShanghaiDate(now())) {
      const rows = await repository.listSnapshots(businessDate);
      const ascending = [...rows].reverse();
      const withComparisons = ascending.map((row, index) => {
        const snapshot = serializeSnapshot(row);
        const previous = index > 0 ? serializeSnapshot(ascending[index - 1]) : null;
        return {
          snapshot,
          comparison:
            snapshot.status === "success"
              ? compareSnapshots(snapshot, previous)
              : {},
        };
      });
      return withComparisons.reverse();
    },

    async listCandidates(input = {}) {
      if (!repository.listSnapshotCandidates) return [];
      const rows = await repository.listSnapshotCandidates(input);
      return rows.map((row) => {
        const snapshot = serializeSnapshot(row);
        return {
          ...snapshot,
          ocrStatus: snapshotOcrStatus(snapshot),
        };
      });
    },

    async getSnapshotDetails(id) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      const snapshot = serializeSnapshot(row, { includeRaw: true });
      const previous = await repository.getPreviousSnapshot(
        snapshot.businessDate,
        snapshot.id
      );
      return {
        snapshot,
        comparison: compareSnapshots(snapshot, previous),
      };
    },

    async reprocessSnapshotMetrics(id, { definitions } = {}) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      const width = Number(row.image_width || row.imageWidth || 0);
      const height = Number(row.image_height || row.imageHeight || 0);
      const ocrRaw = row.ocr_raw || row.ocrRaw || null;
      const detections = ocrRaw?.TextDetections || [];
      if (!width || !height || !detections.length) {
        throw publicError("截图缺少 OCR 原文或尺寸信息，无法重算指标");
      }
      const extracted = extractSnapshot({
        detections,
        width,
        height,
        definitions,
      });
      const updated = await repository.updateSnapshotRecognition(id, {
        status: "success",
        ocrRequestId: row.ocr_request_id || row.ocrRequestId || null,
        ocrElapsedMs: row.ocr_elapsed_ms || row.ocrElapsedMs || null,
        metrics: extracted.metrics,
        modules: extracted.modules,
        ocrRaw,
        errorMessage: null,
      });
      return serializeSnapshot(updated, { includeRaw: true });
    },

    async getImageUrl(id) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      return {
        url: `/api/snapshots/${Number(row.id || id)}/image`,
      };
    },

    async getImage(id) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      return {
        buffer: await storage.downloadBuffer(
          row.image_object_key || row.imageObjectKey
        ),
        mimeType: row.mime_type || row.mimeType || "application/octet-stream",
      };
    },

    async rerunOcr(id, { definitions } = {}) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      const image = await this.getImage(id);
      const width = Number(row.image_width || row.imageWidth || 0);
      const height = Number(row.image_height || row.imageHeight || 0);
      if (!width || !height) {
        throw publicError("截图缺少尺寸信息，无法重新识别");
      }
      try {
        const ocrResult = await ocr.recognize(image.buffer);
        const extracted = extractSnapshot({
          detections: ocrResult.detections,
          width,
          height,
          definitions,
        });
        const updated = await repository.updateSnapshotRecognition(id, {
          status: "success",
          ocrRequestId: ocrResult.requestId,
          ocrElapsedMs: ocrResult.elapsedMs,
          metrics: extracted.metrics,
          modules: extracted.modules,
          ocrRaw: ocrResult.raw,
          errorMessage: null,
        });
        return serializeSnapshot(updated, { includeRaw: true });
      } catch (error) {
        await repository.updateSnapshotRecognition(id, {
          status: "failed",
          metrics: {},
          modules: {},
          errorMessage: error.message,
        });
        throw publicError(error.message || "截图识别失败", 502);
      }
    },
  };
}

module.exports = {
  createSnapshotService,
  normalizeBusinessDate,
  normalizeIp,
  publicError,
  serializeSnapshot,
  validateImage,
};
