const OWNER = {
  live: "live_data_sheet_id",
  qianchuan: "qianchuan_data_sheet_id",
};

function ownerColumn(sheetType) {
  const column = OWNER[sheetType];
  if (!column) throw new Error(`未知 OCR 预览数据域: ${sheetType}`);
  return column;
}

function json(value) {
  return JSON.stringify(value || {});
}

function normalize(row) {
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    snapshot_id: Number(row.snapshot_id),
    live_data_sheet_id:
      row.live_data_sheet_id == null ? null : Number(row.live_data_sheet_id),
    qianchuan_data_sheet_id:
      row.qianchuan_data_sheet_id == null
        ? null
        : Number(row.qianchuan_data_sheet_id),
    submitted_input_version_id:
      row.submitted_input_version_id == null
        ? null
        : Number(row.submitted_input_version_id),
  };
}

function createSheetOcrPreviewRepository(pool) {
  return {
    withClient(client) {
      return createSheetOcrPreviewRepository(client);
    },

    async createPreview({
      sheetType,
      sheetId,
      snapshotId,
      contentSha256,
      basePatch,
      sourceMetadata,
      capturedAt = null,
    }) {
      const column = ownerColumn(sheetType);
      const ownerValues = {
        live_data_sheet_id: null,
        qianchuan_data_sheet_id: null,
      };
      ownerValues[column] = Number(sheetId);
      const result = await pool.query(
        `
          INSERT INTO sheet_ocr_previews (
            sheet_type, live_data_sheet_id, qianchuan_data_sheet_id,
            snapshot_id, content_sha256, base_patch, source_metadata, captured_at
          )
          VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
          RETURNING *
        `,
        [
          sheetType,
          ownerValues.live_data_sheet_id,
          ownerValues.qianchuan_data_sheet_id,
          Number(snapshotId),
          String(contentSha256),
          json(basePatch),
          json(sourceMetadata),
          capturedAt || null,
        ]
      ).catch(error => {
        if (['SNAPSHOT_DELETE_PENDING', 'SNAPSHOT_EVIDENCE_UNAVAILABLE'].includes(error.message)) {
          throw Object.assign(new Error('原截图正在删除或已删除，请重新选择截图'), {
            status: 409, code: 'BACKUP_DELETE_INCOMPLETE', expose: true,
          });
        }
        throw error;
      });
      return normalize(result.rows[0]);
    },

    async getPreviewForUpdate({ sheetType, sheetId, previewId }) {
      const column = ownerColumn(sheetType);
      const result = await pool.query(
        `
          SELECT *
          FROM sheet_ocr_previews
          WHERE id = $1
            AND sheet_type = $2
            AND ${column} = $3
          FOR UPDATE
        `,
        [Number(previewId), sheetType, Number(sheetId)]
      );
      return normalize(result.rows[0]);
    },

    async markSubmitted({ previewId, inputVersionId }) {
      const result = await pool.query(
        `
          UPDATE sheet_ocr_previews
          SET submitted_input_version_id = $2
          WHERE id = $1
            AND submitted_input_version_id IS NULL
          RETURNING *
        `,
        [Number(previewId), Number(inputVersionId)]
      );
      return normalize(result.rows[0]);
    },
  };
}

module.exports = {
  createSheetOcrPreviewRepository,
};
