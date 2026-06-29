function createSnapshotRepository(pool) {
  return {
    async insertSnapshot(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO snapshots (
            business_date, source_ip, image_object_key, original_filename,
            mime_type, image_width, image_height, file_size, status,
            ocr_request_id, ocr_elapsed_ms, metrics, modules, ocr_raw,
            error_message, live_data_sheet_id, qianchuan_data_sheet_id
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15, $16, $17
          )
          RETURNING *
        `,
        [
          snapshot.businessDate,
          snapshot.sourceIp || null,
          snapshot.imageObjectKey,
          snapshot.originalFilename,
          snapshot.mimeType,
          snapshot.imageWidth,
          snapshot.imageHeight,
          snapshot.fileSize,
          snapshot.status,
          snapshot.ocrRequestId || null,
          snapshot.ocrElapsedMs || null,
          snapshot.metrics || {},
          snapshot.modules || {},
          snapshot.ocrRaw || null,
          snapshot.errorMessage || null,
          snapshot.liveDataSheetId || null,
          snapshot.qianchuanDataSheetId || null,
        ]
      );
      return result.rows[0];
    },

    async getPreviousSnapshot(businessDate, currentId) {
      const result = await pool.query(
        `
          SELECT *
          FROM snapshots
          WHERE business_date = $1
            AND id < $2
            AND status = 'success'
          ORDER BY id DESC
          LIMIT 1
        `,
        [businessDate, currentId]
      );
      return result.rows[0] || null;
    },

    async listSnapshots(businessDate) {
      const result = await pool.query(
        `
          SELECT
            id, uploaded_at, business_date, source_ip, image_object_key,
            original_filename, mime_type, image_width, image_height,
            file_size, status, ocr_request_id, ocr_elapsed_ms,
            metrics, modules, error_message
          FROM snapshots
          WHERE business_date = $1
          ORDER BY id DESC
        `,
        [businessDate]
      );
      return result.rows;
    },

    async getSnapshot(id) {
      const result = await pool.query(
        "SELECT * FROM snapshots WHERE id = $1 LIMIT 1",
        [id]
      );
      return result.rows[0] || null;
    },
  };
}


module.exports = {
  createSnapshotRepository,
};
