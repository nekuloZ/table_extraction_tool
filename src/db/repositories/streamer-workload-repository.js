const {withTransaction} = require('./transaction');
const {normalizeStreamerDetailId} = require('../../domain/streamer-lifecycle');

// Minimal actual records, including boundary-spanning and undated evidence.
// No joins to versions, products, screenshots or schedules that multiply workload.
function createStreamerWorkloadRepository(pool) {
  return {
    async readStreamerWorkloadSources(id) {
      const streamerId=normalizeStreamerDetailId(id);
      return withTransaction(pool,async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const exists=await client.query('SELECT id FROM schedule_streamers WHERE id=$1',[streamerId]);
        if(!exists.rowCount) throw Object.assign(new Error('主播档案不存在'),{status:404,expose:true,code:'STREAMER_NOT_FOUND'});
        return (await client.query(`SELECT id AS "liveSheetId",actual_streamer_id AS "actualStreamerId",
          to_char(business_date,'YYYY-MM-DD') AS "businessDate",start_minute AS "startMinute",end_minute AS "endMinute",
          occurrence_state AS "occurrenceState",has_actual_input AS "hasActualInput",
          account_id AS "actualAccountId",account_name AS "actualAccountName",
          room_id AS "actualRoomId",room_name AS "actualRoomName",status AS "reviewStatus"
          FROM live_data_sheets WHERE actual_streamer_id=$1 AND
          (occurrence_state='recorded' OR (occurrence_state='waiting' AND has_actual_input=TRUE))
          ORDER BY id`,[streamerId])).rows;
      });
    },
  };
}
module.exports={createStreamerWorkloadRepository};
