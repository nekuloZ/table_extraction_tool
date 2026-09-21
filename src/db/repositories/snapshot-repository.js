const { withTransaction } = require('./transaction');

function backupColumn(sheetType) {
  if (sheetType === 'live') return 'live_data_sheet_id';
  if (sheetType === 'qianchuan') return 'qianchuan_data_sheet_id';
  throw new Error('Invalid screenshot backup domain');
}

const BACKUP_FIELDS = "id, uploaded_at, business_date::text AS business_date, original_filename, mime_type, image_width, image_height, file_size, status, backup_request_id, content_sha256, ocr_request_id, deletion_started_at, (metrics <> '{}'::jsonb) AS has_ocr_metrics";

function createSnapshotRepository(pool) {
  // Called only inside the short backup/delete transaction, never during R2 I/O.
  const lockRequest = (sheetType, sheetId, requestId) => pool.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
    [JSON.stringify(['screenshot-backup',sheetType,String(sheetId),requestId])]);
  return {
    withTransaction(operation) {
      return withTransaction(pool, client => operation(createSnapshotRepository(client)));
    },

    async getBackupTarget(sheetType, id, { lock = false } = {}) {
      backupColumn(sheetType);
      const table = sheetType === 'live' ? 'live_data_sheets' : 'qianchuan_data_sheets';
      const read = async (tableName, key, locked = false) => (await pool.query(
        `SELECT *${tableName === 'schedule_entries' ? '' : ', business_date::text AS business_date'} FROM ${tableName} WHERE id = $1${locked ? ' FOR SHARE NOWAIT' : ''}`, [key]
      )).rows[0] || null;
      const initial = await read(table, id);
      if (!initial) return null;
      const parentId = sheetType === 'live' ? initial.id : initial.live_data_sheet_id;
      const initialParent = sheetType === 'live' ? initial : parentId ? await read('live_data_sheets', parentId) : null;
      // Match cancellation order: schedule -> live parent -> child. NOWAIT avoids
      // waiting in a cycle with legacy mutations; caller retries the same request.
      const scheduleId = initialParent?.schedule_entry_id;
      const schedule = scheduleId ? await read('schedule_entries', scheduleId, lock) : null;
      const parent = parentId ? await read('live_data_sheets', parentId, lock) : null;
      const sheet = sheetType === 'live' ? parent : await read(table, id, lock);
      if (!sheet) return null;
      return { sheet, parent, schedule,
        relationChanged: String(parent?.schedule_entry_id ?? '') !== String(scheduleId ?? '') ||
          (sheetType === 'qianchuan' && String(sheet.live_data_sheet_id ?? '') !== String(parentId ?? '')) };
    },

    async lockSheetBackup(sheetType, sheetId, snapshotId) {
      const column = backupColumn(sheetType);
      return (await pool.query(`SELECT * FROM snapshots WHERE id=$1 AND ${column}=$2
        AND num_nonnulls(live_data_sheet_id,qianchuan_data_sheet_id)=1 FOR UPDATE NOWAIT`,
      [snapshotId, sheetId])).rows[0] || null;
    },

    async hasSnapshotReferences(id, objectKey) {
      return (await pool.query(`SELECT
        EXISTS(SELECT 1 FROM live_data_sheets WHERE current_snapshot_id=$1) OR
        EXISTS(SELECT 1 FROM qianchuan_data_sheets WHERE current_snapshot_id=$1) OR
        EXISTS(SELECT 1 FROM sheet_metric_versions WHERE snapshot_id=$1) OR
        EXISTS(SELECT 1 FROM sheet_ocr_previews WHERE snapshot_id=$1) OR
        EXISTS(SELECT 1 FROM sheet_input_versions WHERE snapshot_evidence_references(evidence,$1,$2)) OR
        EXISTS(SELECT 1 FROM snapshots WHERE image_object_key=$2 AND id<>$1) AS referenced`,
      [id, objectKey])).rows[0].referenced;
    },

    async markSnapshotDeleting(id) {
      const snapshot = await this.getSnapshot(id);
      if (snapshot?.backup_request_id) await lockRequest(
        snapshot.live_data_sheet_id != null ? 'live' : 'qianchuan',
        snapshot.live_data_sheet_id ?? snapshot.qianchuan_data_sheet_id, snapshot.backup_request_id);
      // Keep only identity, not image content, after hard deletion. Late object-key
      // references otherwise become indistinguishable from independent objects.
      await pool.query(`WITH marked AS (
        UPDATE snapshots SET deletion_started_at=NOW() WHERE id=$1 RETURNING *
      ) INSERT INTO snapshot_deletion_keys(snapshot_id,image_object_key,sheet_type,sheet_id,backup_request_id)
        SELECT id,image_object_key,
          CASE WHEN live_data_sheet_id IS NOT NULL THEN 'live' ELSE 'qianchuan' END,
          COALESCE(live_data_sheet_id,qianchuan_data_sheet_id),backup_request_id
        FROM marked ON CONFLICT(snapshot_id) DO NOTHING`, [id]);
    },

    async finishSnapshotDeletion(snapshotId) {
      // Scope was locked and authorized before the irreversible intent. A sheet
      // can be removed during R2 I/O (ON DELETE SET NULL); still finish that intent.
      const result = await pool.query('DELETE FROM snapshots WHERE id=$1 AND deletion_started_at IS NOT NULL RETURNING id', [snapshotId]);
      if (!result.rowCount && await this.getSnapshot(snapshotId)) throw new Error('Snapshot deletion intent changed');
    },

    async findBackupRequest(sheetType, sheetId, requestId) {
      const column = backupColumn(sheetType);
      // One MVCC snapshot: deletion cannot fall between a ledger read and a row
      // read and turn an already retired request into an apparently unused one.
      const row = (await pool.query(`SELECT EXISTS(SELECT 1 FROM snapshot_deletion_keys
          WHERE sheet_type=$3 AND sheet_id=$1 AND backup_request_id=$2) AS retired,
        (SELECT row_to_json(original) FROM (SELECT ${BACKUP_FIELDS} FROM snapshots
          WHERE ${column}=$1 AND backup_request_id=$2) original) AS snapshot`,
      [sheetId, requestId, sheetType])).rows[0];
      return row?.retired ? { backup_request_retired: true } : row?.snapshot || null;
    },

    async insertBackup(input) {
      const column = backupColumn(input.sheetType);
      await lockRequest(input.sheetType, input.sheetId, input.requestId);
      const existing = await this.findBackupRequest(input.sheetType, input.sheetId, input.requestId);
      // Do not attempt a conflicting INSERT while holding the request lock:
      // deletion may already hold that original row's lock and wait for us.
      if (existing) return existing;
      const result = await pool.query(`INSERT INTO snapshots
        (business_date, source_ip, image_object_key, original_filename, mime_type,
         image_width, image_height, file_size, status, ${column}, backup_request_id, content_sha256,
         captured_at, room_id, room_name, account_name, profile_type)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'stored',$9,$10,$11,NOW(),$12,$13,$14,$15)
        ON CONFLICT DO NOTHING RETURNING ${BACKUP_FIELDS}`,
      [input.businessDate, input.sourceIp, input.imageObjectKey, input.originalFilename,
        input.mimeType, input.imageWidth, input.imageHeight, input.fileSize, input.sheetId, input.requestId, input.contentSha256,
        input.roomId, input.roomName, input.accountName, input.profileType]);
      return result.rows[0] || this.findBackupRequest(input.sheetType, input.sheetId, input.requestId);
    },

    async listSheetBackups(sheetType, sheetId, { limit, beforeId }) {
      const column = backupColumn(sheetType);
      return (await pool.query(`SELECT ${BACKUP_FIELDS} FROM snapshots
        WHERE ${column} = $1 AND ($2::bigint IS NULL OR id < $2)
        ORDER BY id DESC LIMIT $3`, [sheetId, beforeId, limit])).rows;
    },

    async summarizeSheetBackups(sheetType, ids) {
      const column = backupColumn(sheetType);
      if (!ids.length) return [];
      return (await pool.query(`SELECT ${column} AS sheet_id, COUNT(*)::integer AS count
        FROM snapshots WHERE ${column} = ANY($1::bigint[]) GROUP BY ${column}`, [ids])).rows;
    },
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
