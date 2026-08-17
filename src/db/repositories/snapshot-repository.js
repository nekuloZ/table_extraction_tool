function createSnapshotRepository(pool) {
  return {
    async insertSnapshot(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO snapshots (
            business_date, source_ip, image_object_key, original_filename,
            mime_type, image_width, image_height, file_size, status,
            ocr_request_id, ocr_elapsed_ms, metrics, modules, ocr_raw,
            error_message, live_data_sheet_id, qianchuan_data_sheet_id,
            captured_at, room_id, room_name, account_name, profile_type
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15, $16, $17,
            $18, $19, $20, $21, $22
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
          snapshot.capturedAt || null,
          snapshot.roomId || null,
          snapshot.roomName || null,
          snapshot.accountName || null,
          snapshot.profileType || null,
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

    async listSnapshotCandidates({
      businessDate,
      roomId,
      roomName,
      accountName,
      profileType,
      includeAdjacentDays = false,
    }) {
      const result = await pool.query(
        `
          SELECT
            id, uploaded_at, captured_at, business_date, source_ip,
            image_object_key, original_filename, mime_type, image_width,
            image_height, file_size, status, ocr_request_id,
            ocr_elapsed_ms, metrics, modules, error_message,
            live_data_sheet_id, qianchuan_data_sheet_id,
            room_id, room_name, account_name, profile_type
          FROM snapshots
          WHERE business_date >= (
              $1::date - CASE WHEN $6 THEN INTERVAL '1 day' ELSE INTERVAL '0 day' END
            )::date
            AND business_date <= (
              $1::date + CASE WHEN $6 THEN INTERVAL '1 day' ELSE INTERVAL '0 day' END
            )::date
            AND (
              ($2::smallint IS NOT NULL AND (
                room_id = $2::smallint
                OR (room_id IS NULL AND room_name = $3)
              ))
              OR ($2::smallint IS NULL AND room_name = $3)
            )
            AND account_name = $4
            AND profile_type = $5
          ORDER BY captured_at DESC NULLS LAST, uploaded_at DESC, id DESC
        `,
        [
          businessDate,
          roomId ?? null,
          roomName,
          accountName,
          profileType,
          Boolean(includeAdjacentDays),
        ]
      );
      return result.rows;
    },

    async updateSnapshotRecognition(id, input) {
      const result = await pool.query(
        `
          UPDATE snapshots
          SET
            status = $1,
            ocr_request_id = $2,
            ocr_elapsed_ms = $3,
            metrics = $4,
            modules = $5,
            ocr_raw = $6,
            error_message = $7
          WHERE id = $8
          RETURNING *
        `,
        [
          input.status,
          input.ocrRequestId || null,
          input.ocrElapsedMs || null,
          input.metrics || {},
          input.modules || {},
          input.ocrRaw || null,
          input.errorMessage || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },
  };
}


module.exports = {
  createSnapshotRepository,
};
