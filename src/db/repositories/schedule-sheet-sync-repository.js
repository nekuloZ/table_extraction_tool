function createScheduleSheetSyncRepository() {
  const query = (client, sql, args = []) => {
    if (!client || typeof client.query !== "function" || typeof client.release !== "function") throw new Error("SYNC_TRANSACTION_CLIENT_REQUIRED");
    return client.query(sql, args);
  };
  return {
    async activate(client) {
      // Wait for existing schedule writers; block new inserts until baseline is committed.
      await query(client, "LOCK TABLE schedule_entries IN SHARE MODE");
      await query(client, `INSERT INTO schedule_sheet_sync_activation(singleton, baseline_max_id)
        SELECT TRUE, COALESCE(MAX(id),0) FROM schedule_entries ON CONFLICT(singleton) DO NOTHING`);
      return this.activation(client);
    },
    async activation(client) {
      return (await query(client, "SELECT * FROM schedule_sheet_sync_activation WHERE singleton=TRUE")).rows[0] || null;
    },
    async operation(client, operationId, lock = false) {
      return (await query(client, `SELECT * FROM schedule_sheet_sync_attempts WHERE operation_id=$1 ${lock ? "FOR UPDATE" : ""}`, [operationId])).rows[0] || null;
    },
    async lockOperation(client, operationId) {
      await query(client, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [operationId]);
    },
    async active(client, scheduleId, regionKey) {
      return (await query(client, `SELECT * FROM schedule_sheet_sync_attempts
        WHERE (schedule_id=$1 OR region_key=$2) AND state IN ('running','unknown')`, [scheduleId, regionKey])).rows;
    },
    async succeeded(client, scheduleId) {
      return (await query(client, "SELECT * FROM schedule_sheet_sync_attempts WHERE schedule_id=$1 AND state='succeeded' ORDER BY created_at DESC LIMIT 1", [scheduleId])).rows[0] || null;
    },
    async bindRow(client, operationId, row) {
      return (await query(client, `UPDATE schedule_sheet_sync_attempts SET receipt=$2::jsonb, updated_at=NOW()
        WHERE operation_id=$1 AND state='running' AND receipt IS NULL RETURNING *`,
        [operationId, JSON.stringify({ row, verification: "pending" })])).rows[0] || null;
    },
    async reserve(client, operationId, draft, regionKey) {
      return (await query(client, `INSERT INTO schedule_sheet_sync_attempts(operation_id,schedule_id,region_key,draft)
        VALUES($1,$2,$3,$4::jsonb) RETURNING *`, [operationId, draft.scheduleId, regionKey, JSON.stringify(draft)])).rows[0];
    },
    async finish(client, operationId, state, receipt) {
      return (await query(client, `UPDATE schedule_sheet_sync_attempts SET state=$2, receipt=$3::jsonb, updated_at=NOW()
        WHERE operation_id=$1 AND state IN ('running','unknown') RETURNING *`, [operationId, state, JSON.stringify(receipt)])).rows[0] || null;
    }
  };
}
module.exports = { createScheduleSheetSyncRepository };
