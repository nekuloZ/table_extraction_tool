const { withScheduleEligibility, assertNoNewProductConflicts, assertProductIdsExist } = require("./schedule-eligibility-repository");
const { normalizeCreateStreamerCommand, validateStreamerPeriods,
  normalizeStreamerTransitionCommand, planStreamerTransition,
  normalizeStreamerEndPreview, inspectStreamerEndEvidence, planStreamerUndoArchive,
  planStreamerHistoryCorrection, normalizeStreamerBasicUpdate,
  normalizeStreamerDetailId, inspectStreamerLifecycleHistory } = require("../../domain/streamer-lifecycle");
const { withTransaction } = require('./transaction');
const { isDeepStrictEqual } = require("node:util");

function streamerNameConflict({ name = "", ownerName = "" } = {}) {
  const error = new Error(
    ownerName
      ? `名称“${name}”已被主播“${ownerName}”或其历史别名占用`
      : `名称“${name}”已被其他主播档案或历史别名占用`
  );
  error.status = 409;
  error.expose = true;
  error.code = "STREAMER_NAME_CONFLICT";
  error.details = { name, ownerName };
  return error;
}

async function listFutureStreamerEntries(
  client,
  { streamerId, roomIds = null, futureFrom, lock = true, canonicalDates = false }
) {
  const result = await client.query(
    `
      SELECT id, ${canonicalDates ? "to_char(schedule_date,'YYYY-MM-DD') AS schedule_date" : "schedule_date"}, room_id
      FROM schedule_entries
      WHERE streamer_id = $1
        AND cancelled_at IS NULL
        AND (
          schedule_date + start_minute * INTERVAL '1 minute'
        ) AT TIME ZONE 'Asia/Shanghai' > $2::timestamptz
        AND ($3::smallint[] IS NULL OR room_id = ANY($3::smallint[]))
      ORDER BY schedule_date, room_id, start_minute, end_minute, id
      ${lock ? "FOR SHARE" : ""}
    `,
    [streamerId, futureFrom || new Date(), roomIds]
  );
  return result.rows;
}

function streamerProjection(alias = "streamer", canonicalDates = false) {
  const dateColumn = column => canonicalDates ? `to_char(${alias}.${column},'YYYY-MM-DD') AS ${column}` : `${alias}.${column}`;
  return `
    ${alias}.id, ${alias}.name, ${alias}.room_ids,
    COALESCE((
      SELECT jsonb_agg(room.name ORDER BY assignment.position)
      FROM unnest(${alias}.room_ids) WITH ORDINALITY AS assignment(room_id, position)
      JOIN schedule_rooms room ON room.slot_index = assignment.room_id
    ), '[]'::jsonb) AS room_names,
    ${alias}.cooperation_status, ${dateColumn('started_on')},
    ${dateColumn('trial_started_on')}, ${alias}.notes, ${alias}.is_active,
    ${alias}.revision,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', product.id, 'name', product.name) ORDER BY product.id)
      FROM schedule_streamer_products assignment
      JOIN operating_products product ON product.id = assignment.product_id
      WHERE assignment.streamer_id = ${alias}.id
    ), '[]'::jsonb) AS products,
    COALESCE((
      SELECT jsonb_agg(history.alias ORDER BY history.created_at, history.id)
      FROM schedule_streamer_aliases history
      WHERE history.streamer_id = ${alias}.id
    ), '[]'::jsonb) AS aliases
  `;
}

async function findAliasOwner(client, name) {
  const result = await client.query(
    `
      SELECT alias.streamer_id, streamer.name AS streamer_name
      FROM schedule_streamer_aliases alias
      JOIN schedule_streamers streamer ON streamer.id = alias.streamer_id
      WHERE LOWER(BTRIM(alias.alias)) = LOWER(BTRIM($1))
      LIMIT 1
      FOR UPDATE OF alias
    `,
    [name]
  );
  return result.rows[0] || null;
}

async function findCurrentNameOwner(client, name, streamerId) {
  const result = await client.query(
    `
      SELECT id, name
      FROM schedule_streamers
      WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1))
        AND id <> $2
      LIMIT 1
      FOR UPDATE
    `,
    [name, streamerId]
  );
  return result.rows[0] || null;
}

async function assertIdentityNameAvailable(client, streamerId, name) {
  const currentOwner = await findCurrentNameOwner(client, name, streamerId);
  if (currentOwner) {
    throw streamerNameConflict({ name, ownerName: currentOwner.name });
  }
  const aliasOwner = await findAliasOwner(client, name);
  if (aliasOwner && Number(aliasOwner.streamer_id) !== Number(streamerId)) {
    throw streamerNameConflict({
      name,
      ownerName: aliasOwner.streamer_name,
    });
  }
  return aliasOwner;
}

async function addAlias(client, streamerId, name, source) {
  const owner = await assertIdentityNameAvailable(client, streamerId, name);
  if (owner) return;
  await client.query(
    `
      INSERT INTO schedule_streamer_aliases (streamer_id, alias, source)
      VALUES ($1, $2, $3)
    `,
    [streamerId, name, source]
  );
}

async function getStreamerWithHistory(client, id, { forUpdate = false, canonicalDates = false } = {}) {
  const result = await client.query(
    `
      SELECT ${streamerProjection('streamer',canonicalDates)}
      FROM schedule_streamers streamer
      WHERE streamer.id = $1
      LIMIT 1
      ${forUpdate ? "FOR UPDATE OF streamer" : ""}
    `,
    [id]
  );
  return result.rows[0] || null;
}

function lifecycleConflict(code, details = {}) {
  return Object.assign(new Error(code), {status:code==='STREAMER_NOT_FOUND'?404:409,code,expose:true,details});
}
async function readLifecycleReceipt(client, command) {
  const row = (await client.query(`SELECT request_payload,result FROM schedule_streamer_lifecycle_operations
    WHERE operation_id=$1`,[command.requestId])).rows[0];
  if (!row) return null;
  if (!isDeepStrictEqual(row.request_payload,command)) throw lifecycleConflict('STREAMER_REQUEST_CONFLICT');
  return {...row.result,operation:{...row.result.operation,replayed:true}};
}
async function readLifecycleState(client, id, {forUpdate=false}={}) {
  const streamer = await getStreamerWithHistory(client,id,{forUpdate,canonicalDates:true});
  if (!streamer) throw lifecycleConflict('STREAMER_NOT_FOUND');
  const columns = `id,streamer_id AS "streamerId",state,legacy_unverified AS "legacyUnverified",
    to_char(start_date,'YYYY-MM-DD') AS "startDate",to_char(end_date,'YYYY-MM-DD') AS "endDate"`;
  const cooperationPeriods = (await client.query(`SELECT ${columns},end_type AS "endType"
    FROM schedule_streamer_cooperation_periods WHERE streamer_id=$1 ORDER BY id`,[id])).rows
    .map(row=>({...row,id:Number(row.id),streamerId:Number(row.streamerId)}));
  const stagePeriods = (await client.query(`SELECT ${columns},cooperation_id AS "cooperationId",stage
    FROM schedule_streamer_stage_periods WHERE streamer_id=$1 ORDER BY id`,[id])).rows
    .map(row=>({...row,id:Number(row.id),streamerId:Number(row.streamerId),cooperationId:Number(row.cooperationId)}));
  return {streamer,cooperationPeriods,stagePeriods};
}
async function insertOpenCooperation(client, id, stage, startDate) {
  const cooperationId = Number((await client.query(`INSERT INTO schedule_streamer_cooperation_periods
    (streamer_id,start_date,state) VALUES ($1,$2,'open') RETURNING id`,[id,startDate])).rows[0].id);
  await client.query(`INSERT INTO schedule_streamer_stage_periods
    (streamer_id,cooperation_id,stage,start_date,state) VALUES ($1,$2,$3,$4,'open')`,[id,cooperationId,stage,startDate]);
  return cooperationId;
}
async function readStreamerActualDates(client,streamerId) {
  const records=(await client.query(`SELECT id AS "liveSheetId",
    to_char(business_date,'YYYY-MM-DD') AS "businessDate",
    CASE WHEN isfinite(business_date) AND start_minute >= 0 AND
      business_date + start_minute * INTERVAL '1 minute' >= TIMESTAMP '0001-01-01' AND
      business_date + start_minute * INTERVAL '1 minute' < TIMESTAMP '10000-01-01'
      THEN to_char(business_date + start_minute * INTERVAL '1 minute','YYYY-MM-DD') END AS "startDate",
    room_name AS "roomName", account_name AS "accountName", status AS "reviewStatus"
    FROM live_data_sheets WHERE actual_streamer_id=$1 AND
      (occurrence_state='recorded' OR (occurrence_state='waiting' AND has_actual_input=TRUE))
    ORDER BY id`,[streamerId])).rows.map(row=>({...row,liveSheetId:Number(row.liveSheetId)}));
  return records;
}
async function readStreamerEndEvidence(client,snapshot,command) {
  const records=await readStreamerActualDates(client,snapshot.streamer.id);
  return inspectStreamerEndEvidence(snapshot,command,records);
}
async function recordLifecycleOperation(client,command,before,after,affectedEntries=[],factIssues=[],actor=null) {
  const periods = validateStreamerPeriods({streamerId:Number(after.streamer.id),...after});
  const result={operation:{operationId:command.requestId,resultRevision:Number(after.streamer.revision),replayed:false},
    ...after,historyIssues:[...periods.historyIssues,...factIssues],affectedEntries};
  const saved=JSON.parse(JSON.stringify(result));
  await client.query(`INSERT INTO schedule_streamer_lifecycle_operations
    (operation_id,streamer_id,action,request_payload,before_revision,after_revision,before_state,after_state,result,reason,actor)
    VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11::jsonb)`,
  [command.requestId,after.streamer.id,command.action,JSON.stringify(command),Number(before?.streamer.revision||0),
    Number(after.streamer.revision),JSON.stringify(before),JSON.stringify(after),JSON.stringify(saved),command.reason||'',
    JSON.stringify(actor ? {type:'employee',id:actor.id,name:actor.name} : {})]);
  return saved;
}

function createScheduleStreamerRepository(pool) {
  return {
    async getStreamerLifecycleDetail(id) {
      const streamerId=normalizeStreamerDetailId(id);
      return withTransaction(pool,async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const snapshot=await readLifecycleState(client,streamerId);
        const records=await readStreamerActualDates(client,streamerId);
        // Do not expose stored request payloads, result snapshots or provider identifiers.
        const lifecycleOperations=(await client.query(`SELECT operation_id AS "operationId",action,
          before_revision AS "beforeRevision",after_revision AS "afterRevision",reason,created_at AS "createdAt",
          jsonb_build_object('type',actor->>'type','id',actor->>'id','name',actor->>'name') AS actor
          FROM schedule_streamer_lifecycle_operations WHERE streamer_id=$1
          ORDER BY after_revision DESC,created_at DESC,operation_id`,[streamerId])).rows;
        return {...snapshot,historyIssues:inspectStreamerLifecycleHistory(snapshot,records),lifecycleOperations};
      });
    },

    // Atomic create shared by the explicit command and compatibility entry point.
    async createStreamerWithLifecycle(input, {actor=null}={}) {
      const command = normalizeCreateStreamerCommand(input);
      return withScheduleEligibility(pool, "exclusive", async client => {
        const previous = await readLifecycleReceipt(client,command);
        if (previous) return previous;
        await assertProductIdsExist(client,command.productIds);
        await assertIdentityNameAvailable(client,0,command.name);
        const row = (await client.query(`INSERT INTO schedule_streamers
          (name,room_ids,room_names,cooperation_status,started_on,trial_started_on,notes,is_active)
          VALUES ($1,'{}'::smallint[],'[]'::jsonb,$2,$3,$4,$5,TRUE)
          RETURNING id`,
        [command.name,command.stage,command.startDate,command.stage==='trialing' ? command.startDate : null,command.notes])).rows[0];
        const id = Number(row.id);
        await addAlias(client,id,command.name,"created");
        await client.query(`INSERT INTO schedule_streamer_products(streamer_id,product_id)
          SELECT $1,unnest($2::bigint[])`,[id,command.productIds]);
        await insertOpenCooperation(client,id,command.stage,command.startDate);
        return recordLifecycleOperation(client,command,null,await readLifecycleState(client,id),[],[],actor);
      });
    },

    // Preview holds no eligibility/row lock and is never a commit authorization.
    async previewStreamerEnd(id,input,{futureFrom}={}) {
      const command=normalizeStreamerEndPreview(id,input);
      return withTransaction(pool,async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const snapshot=await readLifecycleState(client,command.streamerId);
        planStreamerTransition(snapshot,command);
        const evidence=await readStreamerEndEvidence(client,snapshot,command);
        return {cooperationId:command.cooperationId,endDate:command.endDate,
          revision:Number(snapshot.streamer.revision),...evidence,
          affectedEntries:await listFutureStreamerEntries(client,{streamerId:command.streamerId,futureFrom,lock:false,canonicalDates:true})};
      });
    },

    // One transaction path for explicit and compatibility lifecycle commands.
    async transitionStreamerLifecycle(id, input, {futureFrom,actor=null}={}) {
      const command=normalizeStreamerTransitionCommand(id,input);
      return withScheduleEligibility(pool,'exclusive',async client=>{
        const replay=await readLifecycleReceipt(client,command);
        if (replay) return replay;
        const before=await readLifecycleState(client,command.streamerId,{forUpdate:true});
        if (Number(before.streamer.revision)!==command.expectedRevision) throw lifecycleConflict('REVISION_CONFLICT');
        if (command.action==='correct_history') {
          const correction=planStreamerHistoryCorrection(before,command);
          const target=correction.after.cooperationPeriods.find(row=>row.id===command.cooperationId);
          const evidence=correction.checkEnd
            ? await readStreamerEndEvidence(client,correction.after,{cooperationId:target.id,endDate:target.endDate})
            : {conflicts:[],historyIssues:[]};
          if (evidence.conflicts.length) throw lifecycleConflict('STREAMER_END_DATE_CONFLICT',evidence);
          // Adjacent boundaries move together. Only these existing deferrable
          // exclusions are deferred; restore immediate validation before receipt.
          await client.query('SET CONSTRAINTS streamer_cooperation_dates_excl, streamer_stage_dates_excl DEFERRED');
          if (correction.cooperation) {
            const row=correction.cooperation;
            await client.query(`UPDATE schedule_streamer_cooperation_periods
              SET start_date=$1,end_date=$2,state=$3,legacy_unverified=$4,end_type=$5,updated_at=NOW()
              WHERE id=$6 AND streamer_id=$7`,
            [row.startDate,row.endDate,row.state,row.legacyUnverified===true,row.endType,row.id,command.streamerId]);
          }
          // Close old open stages first for the immediate one-open unique index;
          // rows in each group use stable IDs and all changes remain one transaction.
          for (const row of correction.stages.slice().sort((a,b)=>(a.state==='open')-(b.state==='open') || a.id-b.id)) {
            await client.query(`UPDATE schedule_streamer_stage_periods
              SET start_date=$1,end_date=$2,state=$3,legacy_unverified=$4,stage=$5,updated_at=NOW()
              WHERE id=$6 AND cooperation_id=$7 AND streamer_id=$8`,
            [row.startDate,row.endDate,row.state,row.legacyUnverified===true,row.stage,row.id,command.cooperationId,command.streamerId]);
          }
          await client.query('SET CONSTRAINTS streamer_cooperation_dates_excl, streamer_stage_dates_excl IMMEDIATE');
          const projection=correction.projection;
          const updated=projection
            ? await client.query(`UPDATE schedule_streamers SET is_active=$1,cooperation_status=$2,
                started_on=$3,trial_started_on=$4,revision=revision+1,updated_at=NOW()
                WHERE id=$5 AND revision=$6 RETURNING id`,
              [projection.isActive,projection.cooperationStatus,projection.startedOn,projection.trialStartedOn,
                command.streamerId,command.expectedRevision])
            : await client.query(`UPDATE schedule_streamers SET revision=revision+1,updated_at=NOW()
                WHERE id=$1 AND revision=$2 RETURNING id`,[command.streamerId,command.expectedRevision]);
          if (!updated.rowCount) throw lifecycleConflict('REVISION_CONFLICT');
          const affectedEntries=projection && projection.isActive!==before.streamer.is_active
            ? await listFutureStreamerEntries(client,{streamerId:command.streamerId,futureFrom,canonicalDates:true}):[];
          return recordLifecycleOperation(client,command,before,await readLifecycleState(client,command.streamerId),
            affectedEntries,evidence.historyIssues,actor);
        }
        if (command.action==='undo_archive') {
          const row=(await client.query(`SELECT operation_id,streamer_id,action,request_payload,
            before_revision,after_revision,before_state,after_state FROM schedule_streamer_lifecycle_operations
            WHERE streamer_id=$1 ORDER BY after_revision DESC LIMIT 1 FOR UPDATE`,[command.streamerId])).rows[0];
          const operation=row?{operationId:row.operation_id,streamerId:Number(row.streamer_id),action:row.action,
            requestPayload:row.request_payload,beforeRevision:Number(row.before_revision),afterRevision:Number(row.after_revision),
            before:row.before_state,after:row.after_state}:null;
          const undo=planStreamerUndoArchive(before,command,operation);
          // Only the end fields affected by this archive are restored, never an old profile.
          await client.query(`UPDATE schedule_streamer_cooperation_periods
            SET state=$1,end_date=$2,end_type=$3,updated_at=NOW() WHERE id=$4 AND streamer_id=$5`,
          [undo.cooperationState,undo.cooperationEndDate,undo.endType,undo.cooperationId,command.streamerId]);
          await client.query(`UPDATE schedule_streamer_stage_periods
            SET state=$1,end_date=$2,updated_at=NOW() WHERE id=$3 AND streamer_id=$4`,
          [undo.stageState,undo.stageEndDate,undo.stagePeriodId,command.streamerId]);
          const updated=await client.query(`UPDATE schedule_streamers SET is_active=TRUE,cooperation_status=$1,
            revision=revision+1,updated_at=NOW() WHERE id=$2 AND revision=$3 RETURNING id`,
          [undo.cooperationStatus,command.streamerId,command.expectedRevision]);
          if (!updated.rowCount) throw lifecycleConflict('REVISION_CONFLICT');
          const affectedEntries=await listFutureStreamerEntries(client,{streamerId:command.streamerId,futureFrom,canonicalDates:true});
          return recordLifecycleOperation(client,command,before,await readLifecycleState(client,command.streamerId),affectedEntries,[],actor);
        }
        const change=planStreamerTransition(before,command);
        if (command.action==='end_cooperation') {
          // Re-read committed actual facts in this transaction. Later imports remain
          // allowed and require D21 read-time review; no collection eligibility lock.
          const evidence=await readStreamerEndEvidence(client,before,command);
          if (evidence.conflicts.length) throw lifecycleConflict('STREAMER_END_DATE_CONFLICT',evidence);
          await client.query(`UPDATE schedule_streamer_stage_periods SET state='closed',end_date=$1,updated_at=NOW()
            WHERE id=$2 AND streamer_id=$3`,[change.endDate,change.previousStageId,command.streamerId]);
          await client.query(`UPDATE schedule_streamer_cooperation_periods
            SET state='closed',end_date=$1,end_type=$2,updated_at=NOW() WHERE id=$3 AND streamer_id=$4`,
          [change.endDate,change.endType,change.cooperationId,command.streamerId]);
          const updated=await client.query(`UPDATE schedule_streamers SET is_active=FALSE,
            cooperation_status=$1,revision=revision+1,updated_at=NOW()
            WHERE id=$2 AND revision=$3 RETURNING id`,
          [change.endType==='trial_abandoned'?'trial_abandoned':change.stage,command.streamerId,command.expectedRevision]);
          if (!updated.rowCount) throw lifecycleConflict('REVISION_CONFLICT');
          const affectedEntries=await listFutureStreamerEntries(client,{streamerId:command.streamerId,futureFrom,canonicalDates:true});
          return recordLifecycleOperation(client,command,before,await readLifecycleState(client,command.streamerId),affectedEntries,evidence.historyIssues,actor);
        }
        let cooperationId=change.cooperationId;
        if (command.action==='change_stage') {
          await client.query(`UPDATE schedule_streamer_stage_periods SET state='closed',end_date=$1,updated_at=NOW()
            WHERE id=$2 AND streamer_id=$3`,[change.previousEndDate,change.previousStageId,command.streamerId]);
          await client.query(`INSERT INTO schedule_streamer_stage_periods
            (streamer_id,cooperation_id,stage,start_date,state) VALUES ($1,$2,$3,$4,'open')`,
          [command.streamerId,cooperationId,change.stage,change.startDate]);
        } else {
          await assertProductIdsExist(client,change.productIds);
          await assertNoNewProductConflicts(client,{streamerId:command.streamerId,productIds:change.productIds,futureFrom});
          cooperationId=await insertOpenCooperation(client,command.streamerId,change.stage,change.startDate);
          await client.query('DELETE FROM schedule_streamer_products WHERE streamer_id=$1',[command.streamerId]);
          await client.query(`INSERT INTO schedule_streamer_products(streamer_id,product_id)
            SELECT $1,unnest($2::bigint[])`,[command.streamerId,change.productIds]);
        }
        const updated=await client.query(`UPDATE schedule_streamers SET cooperation_status=$1,is_active=TRUE,
          started_on=$2,trial_started_on=(SELECT MIN(start_date) FROM schedule_streamer_stage_periods
            WHERE cooperation_id=$3 AND stage='trialing'),revision=revision+1,updated_at=NOW()
          WHERE id=$4 AND revision=$5 RETURNING id`,
        [change.stage,change.cooperationStartDate||change.startDate,cooperationId,command.streamerId,command.expectedRevision]);
        if (!updated.rowCount) throw lifecycleConflict('REVISION_CONFLICT');
        const affectedEntries=command.action==='resume_cooperation'
          ? await listFutureStreamerEntries(client,{streamerId:command.streamerId,futureFrom,canonicalDates:true}) : [];
        return recordLifecycleOperation(client,command,before,await readLifecycleState(client,command.streamerId),affectedEntries,[],actor);
      });
    },

    async listStreamers() {
      const result = await pool.query(`
        SELECT ${streamerProjection()}
        FROM schedule_streamers streamer
        ORDER BY streamer.is_active DESC, streamer.cooperation_status,
          streamer.name, streamer.id
      `);
      return result.rows;
    },

    async getStreamer(id) {
      return getStreamerWithHistory(pool, id);
    },

    async findStreamerByName(name) {
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE LOWER(BTRIM(streamer.name)) = LOWER(BTRIM($1))
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async findStreamersByNames(names) {
      if (!names.length) return [];
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE LOWER(BTRIM(streamer.name)) = ANY($1::text[])
             OR EXISTS (
               SELECT 1
               FROM schedule_streamer_aliases alias
               WHERE alias.streamer_id = streamer.id
                 AND LOWER(BTRIM(alias.alias)) = ANY($1::text[])
             )
        `,
        [names.map((name) => String(name).trim().toLowerCase())]
      );
      return result.rows;
    },

    async findStreamersByIds(ids) {
      const normalizedIds = [
        ...new Set(ids.map(Number).filter(Number.isSafeInteger)),
      ];
      if (!normalizedIds.length) return [];
      const result = await pool.query(
        `
          SELECT ${streamerProjection()}
          FROM schedule_streamers streamer
          WHERE streamer.id = ANY($1::bigint[])
        `,
        [normalizedIds]
      );
      return result.rows;
    },

    async listStreamerIdentityIssues() {
      const result = await pool.query(`
        SELECT
          issue.id, issue.schedule_entry_id, issue.host_name_snapshot,
          issue.candidate_streamer_ids, issue.reason, issue.created_at,
          entry.schedule_date, room.name AS room_name,
          entry.start_minute, entry.end_minute
        FROM schedule_streamer_identity_issues issue
        JOIN schedule_entries entry ON entry.id = issue.schedule_entry_id
        JOIN schedule_rooms room ON room.slot_index = entry.room_id
        WHERE issue.status = 'pending'
          AND entry.cancelled_at IS NULL
        ORDER BY entry.schedule_date, entry.id, issue.id
      `);
      return result.rows;
    },

    async createStreamer(input, options = {}) {
      return this.createStreamerWithLifecycle(input, options);
    },

    async updateStreamer(id, input, expectedRevision, { futureFrom } = {}) {
      return withScheduleEligibility(pool, "exclusive", async (client) => {
        const current = await getStreamerWithHistory(client, id, { forUpdate: true, canonicalDates: true });
        if (!current) return null;
        if (Number(current.revision) !== Number(expectedRevision)) return null;
        const streamer = normalizeStreamerBasicUpdate(input, current);
        if (streamer.productIds !== undefined) {
          await assertProductIdsExist(client, streamer.productIds);
          await assertNoNewProductConflicts(client, {streamerId: id, productIds: streamer.productIds, futureFrom});
        }
        if (streamer.name !== current.name) {
          await assertIdentityNameAvailable(client, id, streamer.name);
          await addAlias(client, id, current.name, "renamed");
        }
        const updated = await client.query(
          `
            UPDATE schedule_streamers
            SET
              name = $1,
              notes = $2,
              updated_at = NOW(),
              revision = revision + 1
            WHERE id = $3 AND revision = $4
            RETURNING id
          `,
          [
            streamer.name,
            streamer.notes || "",
            id,
            expectedRevision,
          ]
        );
        if (!updated.rows[0]) return null;
        if (streamer.productIds !== undefined) {
          await client.query("DELETE FROM schedule_streamer_products WHERE streamer_id = $1", [id]);
          await client.query(`INSERT INTO schedule_streamer_products(streamer_id, product_id)
            SELECT $1, unnest($2::bigint[])`, [id, streamer.productIds]);
        }
        return getStreamerWithHistory(client, id);
      });
    },

    // Compatibility endpoints never write a projection independently of periods.
    async archiveStreamer(id, input, options = {}) {
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          (input.action !== undefined && input.action !== 'end_cooperation')) {
        throw Object.assign(new Error('请刷新页面并明确结束合作信息'), {
          status:400, expose:true, code:'STREAMER_LIFECYCLE_ACTION_REQUIRED',
        });
      }
      return this.transitionStreamerLifecycle(id, {...input, action:'end_cooperation'}, options);
    },

    async previewArchiveStreamer(id, input, options = {}) {
      return this.previewStreamerEnd(id, input, options);
    },

    async restoreStreamer(id, input, options = {}) {
      if (!input || !['resume_cooperation','undo_archive'].includes(input.action)) {
        throw Object.assign(new Error('请选择再次合作或撤销误归档，并刷新后提交完整信息'), {
          status:400, expose:true, code:'STREAMER_LIFECYCLE_ACTION_REQUIRED',
        });
      }
      return this.transitionStreamerLifecycle(id, input, options);
    },

    async isStreamerUsed(id) {
      const result = await pool.query(
        `
          SELECT 1
      FROM schedule_entries
      WHERE streamer_id = $1
        AND cancelled_at IS NULL
        LIMIT 1
        `,
        [id]
      );
      return Boolean(result.rows[0]);
    },

    async deleteStreamer(id, expectedRevision) {
      return withScheduleEligibility(pool, "exclusive", async (client) => {
      const result = await client.query(
        `
          DELETE FROM schedule_streamers
          WHERE id = $1 AND revision = $2
          RETURNING id
        `,
        [id, expectedRevision]
      );
      return result.rows[0] || null;
      });
    },
  };
}

module.exports = {
  createScheduleStreamerRepository,
  streamerNameConflict,
};
