// Only slim metadata; every query rechecks current device + connection ownership.
function createPluginSheetAccessRepository(pool) {
  const authorized = `
    FROM browser_session_connections c
    JOIN browser_session_devices d ON d.id = c.owner_device_id
    WHERE d.id = $1 AND d.status = 'authorized' AND d.credential_hash = $2
      AND c.lifecycle_state = 'active' AND c.account_id IS NOT NULL
      AND c.rebound_at IS NOT NULL AND c.container_id IS NOT NULL
  `;
  const params = scope => [scope.deviceId, scope.credentialHash, scope.connectionId,
    scope.accountId, scope.sourceType, scope.containerId];
  const currentConnection = `EXISTS (SELECT 1 ${authorized}
    AND c.connection_id = $3 AND c.account_id = $4
    AND c.source_type = $5 AND c.container_id = $6 AND c.account_id = l.account_id)`;
  return {
    async connections({ deviceId, credentialHash }) {
      return (await pool.query(`SELECT c.connection_id, c.account_id, c.source_type, c.container_id,
          c.room_name, c.account_name
        ${authorized} AND c.source_type IN ('compass', 'qianchuan')`,
        [deviceId, credentialHash])).rows;
    },
    async sheets(scope, { dates = null, sheetId = null, scheduleEntryId = null } = {}) {
      const qianchuan = scope.sourceType === 'qianchuan';
      const s = qianchuan ? 'q' : 'l';
      const result = await pool.query(`
        SELECT ${s}.id, ${s}.business_date::text, ${s}.revision, ${s}.status,
          ${s}.start_minute, ${s}.end_minute, ${s}.room_name, ${s}.account_name,
          ${s}.host_name, l.account_id, l.schedule_entry_id, l.segment_no,
          l.status AS live_source_status, l.occurrence_state AS live_source_occurrence_state,
          l.schedule_entry_id AS live_source_schedule_entry_id,
          l.has_actual_input AS live_source_has_actual_input,
          ${qianchuan ? 'q.live_data_sheet_id' : 'l.occurrence_state'}
        FROM live_data_sheets l
        ${qianchuan ? 'JOIN qianchuan_data_sheets q ON q.live_data_sheet_id = l.id' : ''}
        WHERE ${currentConnection}
          AND ($7::date[] IS NULL OR ${s}.business_date = ANY($7::date[]))
          AND ($8::bigint IS NULL OR ${s}.id = $8)
          AND ($9::bigint IS NULL OR l.schedule_entry_id = $9)
        ORDER BY ${s}.business_date, ${s}.start_minute, ${s}.id
      `, [...params(scope), dates, sheetId, scheduleEntryId]);
      return result.rows;
    },
    async schedules({ deviceId, credentialHash }, dates) {
      // Schedules have no stable account column. Never authorize by display name.
      return (await pool.query(`
        SELECT s.id, s.schedule_date::text, s.room_name, s.account_name,
          s.host_names, s.start_minute, s.end_minute
        FROM schedule_entries s
        WHERE s.schedule_date = ANY($3::date[])
          AND EXISTS (SELECT 1 FROM live_data_sheets l
            WHERE l.schedule_entry_id = s.id AND EXISTS (SELECT 1 ${authorized}
              AND c.source_type IN ('compass', 'qianchuan') AND c.account_id = l.account_id))
        ORDER BY s.schedule_date, s.start_minute, s.id
      `, [deviceId, credentialHash, dates])).rows;
    },
  };
}
module.exports = { createPluginSheetAccessRepository };
