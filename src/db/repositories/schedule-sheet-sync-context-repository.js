function createScheduleSheetSyncContextRepository() {
  return {
    // One statement = one PostgreSQL snapshot, including account, periods, config and baseline.
    async readContext(client, scheduleId) {
      const result = await client.query(`SELECT
        jsonb_build_object('id',e.id,'accountId',e.account_id,'roomId',e.room_id,
          'scheduleDate',e.schedule_date::text,'startMinute',e.start_minute,'endMinute',e.end_minute,
          'hostName',e.host_name_snapshot,'revision',e.revision,'source',e.source,'cancelledAt',e.cancelled_at,
          'hasBroadcastEvidence',EXISTS(SELECT 1 FROM live_data_sheets s WHERE s.schedule_entry_id=e.id
            AND (s.status='completed' OR s.current_snapshot_id IS NOT NULL OR s.raw_metrics <> '{}'::jsonb))) AS entry,
        jsonb_build_object('id',a.id,'displayName',a.display_name,'revision',a.revision,
          'productPeriodRevision',a.product_period_revision) AS account,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('accountId',p.account_id,'productId',p.product_id,
          'startDate',p.start_date::text,'endDate',p.end_date::text) ORDER BY p.start_date)
          FROM account_product_periods p WHERE p.account_id=a.id),'[]'::jsonb) AS periods,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('roomId',t.room_id,'productId',t.product_id,
          'month',t.month,'spreadsheetToken',t.spreadsheet_token,'sheetId',t.sheet_id,
          'region',t.region,'revision',t.revision)) FROM schedule_sheet_sync_targets t
          WHERE t.room_id=e.room_id AND t.month=to_char(e.schedule_date,'YYYY-MM')),'[]'::jsonb) AS targets,
        (SELECT baseline_max_id FROM schedule_sheet_sync_activation WHERE singleton) AS "baselineMaxId"
        FROM schedule_entries e JOIN live_accounts a ON a.id=e.account_id
        WHERE e.id=$1 AND a.merged_into_account_id IS NULL AND a.status='confirmed'`, [scheduleId]);
      return result.rows[0] || null;
    },
    async listTargets(client) {
      return (await client.query(`SELECT room_id AS "roomId", product_id AS "productId", month,
        spreadsheet_token AS "spreadsheetToken", sheet_id AS "sheetId", region, revision
        FROM schedule_sheet_sync_targets ORDER BY month,product_id,room_id`)).rows;
    },
    async saveTarget(client, target, expectedRevision) {
      const args = [target.roomId,target.productId,target.month,target.spreadsheetToken,target.sheetId,target.region];
      if (expectedRevision === 0) return (await client.query(`INSERT INTO schedule_sheet_sync_targets
        (room_id,product_id,month,spreadsheet_token,sheet_id,region) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT DO NOTHING RETURNING revision`, args)).rows[0] || null;
      return (await client.query(`UPDATE schedule_sheet_sync_targets SET spreadsheet_token=$4,sheet_id=$5,
        region=$6,revision=revision+1,updated_at=NOW() WHERE room_id=$1 AND product_id=$2 AND month=$3 AND revision=$7
        RETURNING revision`, [...args,expectedRevision])).rows[0] || null;
    }
  };
}
module.exports = { createScheduleSheetSyncContextRepository };
