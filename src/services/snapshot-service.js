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
      compare = true,
      definitions,
    }) {
      let dimensions;
      try {
        dimensions = readImageSize(file.buffer);
      } catch {
        throw publicError("无法读取图片，请确认文件未损坏");
      }
      validateImage(file, dimensions);

      const receivedAt = now();
      const businessDate = requestedBusinessDate
        ? normalizeBusinessDate(requestedBusinessDate)
        : toShanghaiDate(receivedAt);
      const normalizedIp = normalizeIp(sourceIp);
      const imageObjectKey = await storage.uploadBuffer({
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
        now: receivedAt,
      });

      try {
        const ocrResult = await ocr.recognize(file.buffer);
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
          await repository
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
            })
            .catch(() => {});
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
