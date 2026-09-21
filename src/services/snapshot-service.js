const { imageSize } = require("image-size");
const { createHash } = require('node:crypto');
const { historyClassification } = require('./sheet-history-classifier');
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
  if (snapshot.status === 'stored') return 'not_requested';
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
  function backupError(message, code, status = 409) {
    return Object.assign(publicError(message, status), { code });
  }
  function backupScope(sheetType, sheetId) {
    if (!['live', 'qianchuan'].includes(sheetType) || !/^[1-9]\d*$/.test(String(sheetId)) || !Number.isSafeInteger(Number(sheetId))) {
      throw backupError('截图归属无效', 'BACKUP_SCOPE_INVALID', 400);
    }
    return Number(sheetId);
  }
  function requestKey(value) {
    if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      throw backupError('请提供有效的截图请求编号', 'BACKUP_REQUEST_INVALID', 400);
    }
    return value.toLowerCase();
  }
  function assertBackupTarget(target, sheetType) {
    if (!target?.sheet) throw backupError('数据单不存在', 'SHEET_NOT_FOUND', 404);
    if (target.relationChanged) throw backupError('数据单归属已变化，请重试原请求', 'BACKUP_TARGET_CHANGED');
    const source = sheetType === 'live' ? target.sheet : target.parent;
    if (historyClassification(target.sheet, sheetType === 'qianchuan' ? { liveSheet: target.parent } : {}).isHistory ||
        (source?.schedule_entry_id && (!target.schedule || target.schedule.cancelled_at))) {
      throw backupError('历史或停用数据单不能追加截图', 'SHEET_HISTORICAL_READ_ONLY');
    }
    return target.sheet;
  }
  function backupView(row) {
    return {
      id: Number(row.id), uploadedAt: row.uploaded_at || row.uploadedAt || null,
      businessDate: normalizeBusinessDate(row.business_date || row.businessDate),
      originalFilename: row.original_filename || row.originalFilename,
      mimeType: row.mime_type || row.mimeType,
      imageWidth: Number(row.image_width || row.imageWidth), imageHeight: Number(row.image_height || row.imageHeight),
      fileSize: Number(row.file_size || row.fileSize), status: row.status,
      deletionPending: Boolean(row.deletion_started_at),
      requestId: row.backup_request_id || row.requestId || null,
      ocrStatus: row.status === 'stored' ? 'not_requested' : row.status === 'failed' ? 'failed' :
        row.ocr_request_id ? (row.has_ocr_metrics ? 'recognized' : 'empty') : 'pending',
      imageUrl: `/api/snapshots/${row.id}/image`,
    };
  }
  function assertBackupRequestAvailable(row) {
    if (row?.backup_request_retired) throw backupError(
      '该截图已删除或正在删除，旧上传请求已停用；请刷新历史核对', 'BACKUP_REQUEST_RETIRED');
  }
  function receipt(row, hash) {
    assertBackupRequestAvailable(row);
    if (!row || (row.content_sha256 || row.contentSha256) !== hash) {
      throw backupError('该请求编号已用于另一张截图', 'BACKUP_REQUEST_CONFLICT');
    }
    return { snapshot: backupView(row) };
  }
  async function readSnapshotImage(row) {
    assertSnapshotAvailable(row);
    return {
      buffer: await storage.downloadBuffer(row.image_object_key || row.imageObjectKey),
      mimeType: row.mime_type || row.mimeType || 'application/octet-stream',
    };
  }
  async function recognizeImage(buffer, { width, height, definitions }) {
    const ocrResult = await ocr.recognize(buffer);
    const extracted = extractSnapshot({ detections: ocrResult.detections, width, height, definitions });
    return { ocrResult, extracted };
  }
  function assertSnapshotAvailable(row) {
    if (row?.deletion_started_at) throw backupError('截图删除未完成，请在历史截图中重试删除', 'BACKUP_DELETE_INCOMPLETE');
  }
  return {
    async deleteSheetBackup({ sheetType, sheetId, snapshotId }) {
      sheetId = backupScope(sheetType, sheetId);
      snapshotId = backupScope(sheetType, snapshotId);
      let row;
      try {
        row = await repository.withTransaction(async tx => {
          const target = await tx.getBackupTarget(sheetType, sheetId, { lock: true });
          const snapshot = await tx.lockSheetBackup(sheetType, sheetId, snapshotId);
          if (!snapshot) throw backupError('本单截图不存在，请刷新历史核对', 'BACKUP_NOT_FOUND', 404);
          // A committed deletion intent must remain resumable even if the sheet
          // becomes read-only later. It can never introduce a new deletion.
          if (!snapshot.deletion_started_at) assertBackupTarget(target, sheetType);
          if (await tx.hasSnapshotReferences(snapshotId, snapshot.image_object_key)) {
            throw backupError('截图已被 OCR 预览、数据版本或其他记录引用，不能删除', 'BACKUP_REFERENCED');
          }
          if (!snapshot.deletion_started_at) await tx.markSnapshotDeleting(snapshotId);
          return snapshot;
        });
        await storage.deleteObject(row.image_object_key);
        await repository.finishSnapshotDeletion(snapshotId);
        return { deleted: true, snapshotId };
      } catch (error) {
        if (!row && error.expose) throw error;
        if (error.code === '55P03') throw backupError('截图或数据单正在使用，请稍后重试删除', 'BACKUP_TARGET_BUSY');
        // A timeout/commit error is not proof of rollback. The persisted intent
        // lets the same DELETE resume; never claim the original is still intact.
        throw backupError('删除尚未确认完成，原图可能已删除；请重试删除或刷新历史核对', 'BACKUP_DELETE_INCOMPLETE', 503);
      }
    },

    async recognizeSheetSnapshot({ sheetType, sheetId, snapshotId, definitions }) {
      sheetId = backupScope(sheetType, sheetId);
      if (!['string', 'number'].includes(typeof snapshotId) ||
          !/^[1-9]\d*$/.test(String(snapshotId)) || !Number.isSafeInteger(Number(snapshotId))) {
        throw backupError('请选择有效的本单截图', 'SHEET_OCR_SNAPSHOT_INVALID', 400);
      }
      const row = await repository.getSnapshot(Number(snapshotId));
      const owner = sheetType === 'live' ? 'live_data_sheet_id' : 'qianchuan_data_sheet_id';
      const otherOwner = sheetType === 'live' ? 'qianchuan_data_sheet_id' : 'live_data_sheet_id';
      if (!row || Number(row[owner]) !== sheetId || row[otherOwner] != null) {
        throw backupError('本单截图不存在或归属不匹配', 'SHEET_OCR_SNAPSHOT_NOT_FOUND', 404);
      }
      // Read original -> recognize this request -> caller inserts a NEW preview.
      assertSnapshotAvailable(row);
      // Never use rerunOcr/updateSnapshotRecognition or reread mutable OCR results.
      let image;
      try { image = await readSnapshotImage(row); }
      catch { throw backupError('原图暂不可读，备份记录仍保留，请稍后重试', 'EVIDENCE_UNAVAILABLE', 502); }
      const contentSha256 = createHash('sha256').update(image.buffer).digest('hex');
      if (row.content_sha256 && row.content_sha256 !== contentSha256) {
        throw backupError('原图内容校验失败，不能用于本次识别', 'EVIDENCE_UNAVAILABLE', 409);
      }
      let dimensions;
      try { dimensions = readImageSize(image.buffer); }
      catch { throw backupError('原图内容无法解析，不能用于本次识别', 'EVIDENCE_UNAVAILABLE', 409); }
      validateImage({ buffer: image.buffer, mimetype: image.mimeType }, dimensions);
      const { ocrResult, extracted } = await recognizeImage(image.buffer, { ...dimensions, definitions })
        .catch(error => { throw publicOcrError(error); });
      return {
        snapshot: serializeSnapshot(row), contentSha256,
        recognition: { status: 'success', metrics: extracted.metrics, ocrRaw: ocrResult.raw,
          ocrRequestId: ocrResult.requestId || null },
      };
    },

    async saveSheetBackup({ sheetType, sheetId, requestId, file, sourceIp }) {
      sheetId = backupScope(sheetType, sheetId);
      requestId = requestKey(requestId);
      let dimensions;
      try { dimensions = readImageSize(file?.buffer); } catch { throw publicError('无法读取图片，请确认文件未损坏'); }
      validateImage(file, dimensions);
      assertBackupTarget(await repository.getBackupTarget(sheetType, sheetId), sheetType);
      const contentSha256 = createHash('sha256').update(file.buffer).digest('hex');
      const existing = await repository.findBackupRequest(sheetType, sheetId, requestId);
      if (existing) return receipt(existing, contentSha256);
      let imageObjectKey;
      try {
        imageObjectKey = await storage.uploadBuffer({ buffer: file.buffer, filename: file.originalname, contentType: file.mimetype, now: now() });
      } catch {
        throw backupError('原图上传失败，请重试原请求', 'BACKUP_UPLOAD_FAILED', 502);
      }
      // R2 outside transaction -> lock/recheck target -> deduplicated insert/commit.
      // DB failure may leave an unlinked encrypted object; never claim saved.
      try {
        return await repository.withTransaction(async tx => {
          const target = await tx.getBackupTarget(sheetType, sheetId, { lock: true });
          const sheet = assertBackupTarget(target, sheetType);
          const context = sheetType === 'live' ? sheet : target.parent;
          const row = await tx.insertBackup({ sheetType, sheetId, requestId, contentSha256,
            businessDate: normalizeBusinessDate(sheet.business_date), sourceIp: normalizeIp(sourceIp),
            roomId: context.room_id, roomName: context.room_name, accountName: context.account_name,
            profileType: sheetType === 'live' ? 'compass_live_dashboard' : 'qianchuan_dashboard',
            imageObjectKey, originalFilename: file.originalname || 'upload.png', mimeType: file.mimetype,
            imageWidth: dimensions.width, imageHeight: dimensions.height, fileSize: file.buffer.length, status: 'stored' });
          return receipt(row, contentSha256);
        });
      } catch (error) {
        if (error.expose) throw error;
        if (error.code === '55P03') throw backupError('数据单正在变更，请稍后重试原请求', 'BACKUP_TARGET_BUSY');
        const wrapped = backupError('保存结果未确认，请用原请求编号查询或重试', 'BACKUP_SAVE_UNCONFIRMED', 503);
        wrapped.details = { requestId, sheetType, sheetId, stage: 'record_commit' };
        throw wrapped;
      }
    },

    async listSheetBackups({ sheetType, sheetId, requestId, limit = 30, beforeId = null }) {
      sheetId = backupScope(sheetType, sheetId);
      if (!await repository.getBackupTarget(sheetType, sheetId)) throw backupError('数据单不存在', 'SHEET_NOT_FOUND', 404);
      // Read-only receipts/history remain inspectable after target deactivation.
      if (requestId !== undefined) {
        const row = await repository.findBackupRequest(sheetType, sheetId, requestKey(requestId));
        assertBackupRequestAvailable(row);
        return { snapshot: row ? backupView(row) : null };
      }
      if (!/^[1-9]\d*$/.test(String(limit)) || Number(limit) > 100) throw publicError('limit 必须为 1–100');
      if (beforeId !== null) beforeId = backupScope(sheetType, beforeId);
      const rows = await repository.listSheetBackups(sheetType, sheetId, { limit: Number(limit) + 1, beforeId });
      const items = rows.slice(0, Number(limit));
      return { snapshots: items.map(backupView), nextBeforeId: rows.length > Number(limit) ? Number(items.at(-1).id) : null };
    },

    async sheetBackupSummaries(sheetType, ids) {
      for (const id of ids) backupScope(sheetType, id);
      const rows = await repository.summarizeSheetBackups(sheetType, [...new Set(ids.map(Number))]);
      const counts = new Map(rows.map(row => [Number(row.sheet_id), Number(row.count)]));
      return new Map(ids.map(id => [Number(id), { state: 'known', count: counts.get(Number(id)) || 0 }]));
    },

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
      let previousComparable = null;
      const withComparisons = ascending.map(row => {
        const snapshot = serializeSnapshot(row);
        const previous = previousComparable;
        if (snapshot.status !== 'stored') previousComparable = snapshot;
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
        comparison: snapshot.status === 'stored' ? {} : compareSnapshots(snapshot, previous),
      };
    },

    async reprocessSnapshotMetrics(id, { definitions } = {}) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      assertSnapshotAvailable(row);
      if (row.status === 'stored') throw backupError('备份原图须通过独立识别预览补录，不能覆盖原记录', 'BACKUP_REQUIRES_OCR_PREVIEW');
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
      assertSnapshotAvailable(row);
      return {
        url: `/api/snapshots/${Number(row.id || id)}/image`,
      };
    },

    async getImage(id) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      return readSnapshotImage(row);
    },

    async rerunOcr(id, { definitions } = {}) {
      const row = await repository.getSnapshot(id);
      if (!row) throw publicError("记录不存在", 404);
      if (row.status === 'stored') throw backupError('备份原图须通过独立识别预览补录，不能覆盖原记录', 'BACKUP_REQUIRES_OCR_PREVIEW');
      const image = await this.getImage(id);
      const width = Number(row.image_width || row.imageWidth || 0);
      const height = Number(row.image_height || row.imageHeight || 0);
      if (!width || !height) {
        throw publicError("截图缺少尺寸信息，无法重新识别");
      }
      try {
        const { ocrResult, extracted } = await recognizeImage(image.buffer, { width, height, definitions });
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
