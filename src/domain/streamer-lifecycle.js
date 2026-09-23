// Pure validation only. Commands must validate a complete snapshot under the
// existing streamer row lock; this module never reads schedules or mutates input.
const STAGES = Object.freeze(["trialing", "full_time", "part_time"]);
const {isDeepStrictEqual}=require('node:util');
function fail(code, details = {}) {
  throw Object.assign(new Error(code), {code, status: code === "STREAMER_INPUT_INVALID" ? 400 : 409,
    expose: true, details});
}
function positiveId(value, field) {
  if ((typeof value !== "number" && (typeof value !== "string" || !/^[0-9]+$/.test(value))) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < 1) fail("STREAMER_INPUT_INVALID", {field});
  return Number(value);
}
function lifecycleDate(value, field = "date") {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ||
      value.startsWith("0000")) fail("STREAMER_INPUT_INVALID", {field});
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) {
    fail("STREAMER_INPUT_INVALID", {field});
  }
  return value;
}
function period(row, streamerId, isStage) {
  if (!row || typeof row !== "object") fail("STREAMER_INPUT_INVALID", {field:"period"});
  const id = positiveId(row.id, "period.id");
  if (positiveId(row.streamerId, "streamerId") !== streamerId) {
    fail("STREAMER_PERIOD_CONFLICT", {periodId:id, reason:"foreign_streamer"});
  }
  if (!["open","closed"].includes(row.state) ||
      (row.legacyUnverified !== undefined && typeof row.legacyUnverified !== "boolean")) {
    fail("STREAMER_INPUT_INVALID", {periodId:id, field:"state"});
  }
  const legacyUnverified = row.legacyUnverified === true;
  const startDate = row.startDate == null ? null : lifecycleDate(row.startDate, "startDate");
  const endDate = row.endDate == null ? null : lifecycleDate(row.endDate, "endDate");
  if ((startDate && endDate && endDate < startDate) || (row.state === "open" && endDate !== null)) {
    fail("STREAMER_PERIOD_CONFLICT", {periodId:id, reason:"invalid_range"});
  }
  if (!legacyUnverified && (!startDate || (row.state === "closed" && !endDate))) {
    fail("STREAMER_HISTORY_INCOMPLETE", {periodId:id, reason:"missing_dates"});
  }
  const normalized = {id, streamerId, state:row.state, legacyUnverified, startDate, endDate};
  if (isStage) {
    normalized.cooperationId = positiveId(row.cooperationId, "cooperationId");
    normalized.stage = row.stage ?? null;
    if (normalized.stage === null && legacyUnverified) return normalized;
    if (!STAGES.includes(normalized.stage)) fail("STREAMER_INPUT_INVALID", {periodId:id, field:"stage"});
  }
  return normalized;
}
function knownRange(row) {
  return row.startDate !== null && (row.state === "open" || row.endDate !== null);
}
function validateGroup(rows) {
  if (new Set(rows.map(row => row.id)).size !== rows.length) fail("STREAMER_INPUT_INVALID", {field:"duplicate_period_id"});
  if (rows.filter(row => row.state === "open").length > 1) {
    fail("STREAMER_PERIOD_CONFLICT", {reason:"multiple_open_periods"});
  }
  const known = rows.filter(knownRange).sort((a,b) => a.startDate.localeCompare(b.startDate));
  for (let index = 1; index < known.length; index++) {
    if (known[index-1].endDate === null || known[index-1].endDate >= known[index].startDate) {
      fail("STREAMER_PERIOD_CONFLICT", {reason:"overlap", periodIds:[known[index-1].id,known[index].id]});
    }
  }
}
function validateStreamerPeriods({streamerId, cooperationPeriods, stagePeriods} = {}) {
  const id = positiveId(streamerId, "streamerId");
  if (!Array.isArray(cooperationPeriods) || !Array.isArray(stagePeriods)) fail("STREAMER_INPUT_INVALID", {field:"periods"});
  const cooperation = cooperationPeriods.map(row => period(row,id,false));
  const stages = stagePeriods.map(row => period(row,id,true));
  validateGroup(cooperation);
  if (new Set(stages.map(row => row.id)).size !== stages.length) fail("STREAMER_INPUT_INVALID", {field:"duplicate_stage_id"});
  const parents = new Map(cooperation.map(row => [row.id,row]));
  const grouped = new Map(cooperation.map(row => [row.id,[]]));
  for (const stage of stages) {
    const parent = parents.get(stage.cooperationId);
    if (!parent) fail("STREAMER_PERIOD_CONFLICT", {periodId:stage.id, reason:"foreign_cooperation"});
    if ((parent.state === "closed" && stage.state === "open") ||
        (parent.startDate && stage.startDate && stage.startDate < parent.startDate) ||
        (parent.endDate && stage.endDate && stage.endDate > parent.endDate)) {
      fail("STREAMER_PERIOD_CONFLICT", {periodId:stage.id, reason:"outside_cooperation"});
    }
    if (!stage.legacyUnverified && !knownRange(parent)) {
      fail("STREAMER_HISTORY_INCOMPLETE", {periodId:parent.id, reason:"unknown_parent_bounds"});
    }
    grouped.get(parent.id).push(stage);
  }
  for (const parent of cooperation) {
    const children = grouped.get(parent.id);
    validateGroup(children);
    if (!children.length || (parent.state === "open" && !children.some(row => row.state === "open"))) {
      fail("STREAMER_HISTORY_INCOMPLETE", {periodId:parent.id, reason:"missing_current_stage"});
    }
  }
  return {cooperationPeriods:cooperation, stagePeriods:stages,
    historyIssues:[...cooperation.map(row => ({...row,kind:"cooperation"})),...stages.map(row => ({...row,kind:"stage"}))]
      .filter(row => row.legacyUnverified).map(row => ({kind:row.kind,periodId:row.id,code:"STREAMER_HISTORY_INCOMPLETE"}))};
}
function requestId(value) {
  if (typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    fail("STREAMER_INPUT_INVALID", {field:"requestId"});
  }
  return value.toLowerCase();
}
function productIds(value) {
  if (!Array.isArray(value) || !value.length) fail("STREAMER_INPUT_INVALID", {field:"productIds"});
  const ids = value.map(item => positiveId(item,"productIds")).sort((a,b)=>a-b);
  if (new Set(ids).size !== ids.length) fail("STREAMER_INPUT_INVALID", {field:"productIds"});
  return ids;
}
function normalizeCreateStreamerCommand(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("STREAMER_INPUT_INVALID", {field:"request"});
  const allowed = ["name", "stage", "startDate", "productIds", "notes", "requestId"];
  if (Object.keys(input).some(key => !allowed.includes(key))) fail("STREAMER_INPUT_INVALID", {field:"request"});
  const operationId = requestId(input.requestId);
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 40) {
    fail("STREAMER_INPUT_INVALID", {field:"name"});
  }
  if (!STAGES.includes(input.stage)) fail("STREAMER_INPUT_INVALID", {field:"stage"});
  if (input.notes !== undefined && (typeof input.notes !== "string" || input.notes.trim().length > 200)) {
    fail("STREAMER_INPUT_INVALID", {field:"notes"});
  }
  return {requestId:operationId, action:"create", name:input.name.trim(), stage:input.stage,
    startDate:lifecycleDate(input.startDate,"startDate"), productIds:productIds(input.productIds), notes:(input.notes || "").trim()};
}
// Basic edits may carry same-valued legacy projections, but never write them.
// Call again against the locked profile before SQL, not only the service read.
function normalizeStreamerBasicUpdate(input, current) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('STREAMER_INPUT_INVALID',{field:'request'});
  const allowed=['name','notes','productIds','expectedRevision','revision',
    'cooperationStatus','startedOn','trialStartedOn','isActive','roomIds','room_ids','roomNames'];
  if(Object.keys(input).some(key=>!allowed.includes(key))) fail('STREAMER_INPUT_INVALID',{field:'request'});
  if(typeof input.name!=='string' || !input.name.trim() || input.name.trim().length>40) fail('STREAMER_INPUT_INVALID',{field:'name'});
  if(input.notes!==undefined && (typeof input.notes!=='string' || input.notes.trim().length>200)) fail('STREAMER_INPUT_INVALID',{field:'notes'});
  const has=key=>Object.prototype.hasOwnProperty.call(input,key);
  const stage=value=>({trial_converted_full_time:'full_time',trial_converted_part_time:'part_time',trial_abandoned:'trialing'}[value] || value);
  const rawStage=current.cooperation_status ?? current.cooperationStatus;
  const active=rawStage==='trial_abandoned'?false:(current.is_active ?? current.isActive);
  const unchanged=(field,same)=>{
    if(!same)throw Object.assign(new Error('请通过生命周期操作修改阶段、日期或归档状态'),
      {status:400,code:'STREAMER_LIFECYCLE_ACTION_REQUIRED',expose:true,details:{field}});
  };
  if(has('cooperationStatus')) {
    if(typeof input.cooperationStatus!=='string' || !STAGES.includes(stage(input.cooperationStatus))) fail('STREAMER_INPUT_INVALID',{field:'cooperationStatus'});
    unchanged('cooperationStatus',stage(input.cooperationStatus)===stage(rawStage) &&
      (input.cooperationStatus!=='trial_abandoned' || active===false));
  }
  if(has('isActive')) {
    if(typeof input.isActive!=='boolean') fail('STREAMER_INPUT_INVALID',{field:'isActive'});
    unchanged('isActive',input.isActive===active);
  }
  const date=(value,field)=>{
    if(value===null || value===undefined || value==='')return null;
    // pg's DATE parser returns local midnight for internal legacy callers.
    if(value instanceof Date && Number.isFinite(value.getTime())) {
      value=[value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-');
    }
    return lifecycleDate(value,field);
  };
  for(const [field,column] of [['startedOn','started_on'],['trialStartedOn','trial_started_on']]) {
    if(has(field)) unchanged(field,date(input[field],field)===date(current[column] ?? current[field],field));
  }
  return {name:input.name.trim(),notes:input.notes===undefined?String(current.notes || ''):input.notes.trim(),
    ...(has('productIds')?{productIds:productIds(input.productIds)}:{})};
}
function normalizeStreamerTransitionCommand(streamerId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('STREAMER_INPUT_INVALID',{field:'request'});
  const fields = {change_stage:['cooperationId','stage','effectiveDate'],
    resume_cooperation:['stage','startDate','productIds'],
    end_cooperation:['cooperationId','endDate','endType'],undo_archive:['targetOperationId'],
    correct_history:['cooperationId','cooperationChanges','stageChanges']};
  const specific = Object.hasOwn(fields,input.action) ? fields[input.action] : null;
  if (!specific) fail('STREAMER_INPUT_INVALID',{field:'action'});
  const allowed = ['action','expectedRevision','requestId','reason',...specific];
  if (Object.keys(input).some(key=>!allowed.includes(key))) fail('STREAMER_INPUT_INVALID',{field:'request'});
  if (['change_stage','resume_cooperation'].includes(input.action) && !STAGES.includes(input.stage)) fail('STREAMER_INPUT_INVALID',{field:'stage'});
  if (typeof input.reason !== 'string' || !input.reason.trim()) fail('STREAMER_INPUT_INVALID',{field:'reason'});
  const normalized = {streamerId:positiveId(streamerId,'streamerId'),action:input.action,
    expectedRevision:positiveId(input.expectedRevision,'expectedRevision'),requestId:requestId(input.requestId),
    reason:input.reason.trim()};
  if (input.action === 'undo_archive') return {...normalized,targetOperationId:requestId(input.targetOperationId)};
  if (input.action === 'correct_history') return {...normalized,...normalizeHistoryChanges(input)};
  if (input.action === 'end_cooperation') {
    if (!['trial_abandoned','cooperation_ended'].includes(input.endType)) fail('STREAMER_INPUT_INVALID',{field:'endType'});
    return {...normalized,cooperationId:positiveId(input.cooperationId,'cooperationId'),
      endDate:lifecycleDate(input.endDate,'endDate'),endType:input.endType};
  }
  normalized.stage = input.stage;
  return input.action === 'change_stage'
    ? {...normalized,cooperationId:positiveId(input.cooperationId,'cooperationId'),effectiveDate:lifecycleDate(input.effectiveDate,'effectiveDate')}
    : {...normalized,startDate:lifecycleDate(input.startDate,'startDate'),productIds:productIds(input.productIds)};
}
// Return only the intended changes; never copy a whole old profile over later edits.
function planStreamerTransition(snapshot, command) {
  if (!snapshot?.streamer || Number(snapshot.streamer.id) !== command.streamerId) {
    fail('STREAMER_PERIOD_CONFLICT',{reason:'foreign_streamer'});
  }
  const periods = validateStreamerPeriods({streamerId:command.streamerId,
    cooperationPeriods:snapshot.cooperationPeriods,stagePeriods:snapshot.stagePeriods});
  if (!periods.cooperationPeriods.length) fail('STREAMER_HISTORY_INCOMPLETE',{reason:'missing_cooperation'});
  const active = snapshot.streamer.is_active === true && snapshot.streamer.cooperation_status !== 'trial_abandoned';
  if (command.action === 'change_stage' || command.action === 'end_cooperation') {
    const parent = periods.cooperationPeriods.find(row=>row.id===command.cooperationId);
    if (!active || !parent || parent.state !== 'open') fail('STREAMER_PERIOD_CONFLICT',{reason:'not_current_cooperation'});
    const current = periods.stagePeriods.find(row=>row.cooperationId===parent.id && row.state==='open');
    if (parent.legacyUnverified || current.legacyUnverified || !current.startDate) {
      fail('STREAMER_HISTORY_INCOMPLETE',{reason:'unverified_current_period',periodId:parent.id});
    }
    if (command.action === 'end_cooperation') {
      if (command.endDate < current.startDate) fail('STREAMER_PERIOD_CONFLICT',{reason:'end_before_current_stage',periodId:current.id});
      if (command.endType === 'trial_abandoned' && current.stage !== 'trialing') {
        fail('STREAMER_PERIOD_CONFLICT',{reason:'not_trial_stage',periodId:current.id});
      }
      return {cooperationId:parent.id,previousStageId:current.id,endDate:command.endDate,
        endType:command.endType,stage:current.stage};
    }
    if (current.stage === command.stage) fail('STREAMER_PERIOD_CONFLICT',{reason:'unchanged_stage'});
    if (command.effectiveDate <= current.startDate) fail('STREAMER_PERIOD_CONFLICT',{reason:'stage_boundary',periodId:current.id});
    const previous = new Date(command.effectiveDate+'T00:00:00Z');
    previous.setUTCDate(previous.getUTCDate()-1);
    return {cooperationId:parent.id,previousStageId:current.id,previousEndDate:previous.toISOString().slice(0,10),
      startDate:command.effectiveDate,cooperationStartDate:parent.startDate,stage:command.stage};
  }
  if (command.action !== 'resume_cooperation') fail('STREAMER_INPUT_INVALID',{field:'action'});
  if (active || periods.cooperationPeriods.some(row=>row.state==='open')) {
    fail('STREAMER_PERIOD_CONFLICT',{reason:'cooperation_still_open'});
  }
  for (const row of periods.cooperationPeriods) {
    if ((row.endDate && row.endDate >= command.startDate) || (row.startDate && row.startDate >= command.startDate)) {
      fail('STREAMER_PERIOD_CONFLICT',{reason:'overlap',periodId:row.id});
    }
  }
  return {startDate:command.startDate,stage:command.stage,productIds:command.productIds};
}
// The latest committed lifecycle operation is supplied under the existing lock.
// Compare lifecycle evidence only; current basic profile fields are not restored.
function planStreamerUndoArchive(snapshot,command,operation) {
  const reject=reason=>fail('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED',{reason});
  if (!operation || operation.operationId!==command.targetOperationId || operation.action!=='end_cooperation' ||
      Number(operation.streamerId)!==command.streamerId) reject('not_latest_end');
  if (Number(snapshot?.streamer?.id)!==command.streamerId || snapshot.streamer.is_active!==false) reject('not_archived');
  const before=operation.before,after=operation.after;
  if (!before?.streamer || !after?.streamer || Number(before.streamer.id)!==command.streamerId ||
      Number(after.streamer.id)!==command.streamerId || before.streamer.is_active!==true || after.streamer.is_active!==false ||
      !Number.isSafeInteger(operation.afterRevision) || operation.afterRevision<2 ||
      operation.beforeRevision!==operation.afterRevision-1 || Number(before.streamer.revision)!==operation.beforeRevision ||
      Number(after.streamer.revision)!==operation.afterRevision || Number(snapshot.streamer.revision)<operation.afterRevision) {
    reject('missing_end_evidence');
  }
  const signature=value=>{
    const result=validateStreamerPeriods({streamerId:command.streamerId,...value});
    return {cooperation:result.cooperationPeriods.map(row=>({...row,
      endType:value.cooperationPeriods.find(original=>Number(original.id)===row.id).endType??null})).sort((a,b)=>a.id-b.id),
      stages:result.stagePeriods.sort((a,b)=>a.id-b.id)};
  };
  let original,current,archived,change;
  try {
    original=signature(before);current=signature(snapshot);archived=signature(after);
    const {streamerId,...request}=operation.requestPayload||{};
    if (Number(streamerId)!==command.streamerId || request.action!=='end_cooperation' ||
        request.requestId!==operation.operationId || request.expectedRevision!==operation.beforeRevision) reject('missing_end_evidence');
    change=planStreamerTransition(before,normalizeStreamerTransitionCommand(command.streamerId,request));
  } catch(error) {
    if (error.code==='STREAMER_UNDO_ARCHIVE_NOT_ALLOWED') throw error;
    reject('invalid_period_evidence');
  }
  const expected={cooperation:original.cooperation.map(row=>row.id===change.cooperationId
    ? {...row,state:'closed',endDate:change.endDate,endType:change.endType}:row),
    stages:original.stages.map(row=>row.id===change.previousStageId?{...row,state:'closed',endDate:change.endDate}:row)};
  if (!isDeepStrictEqual(expected,archived) || !isDeepStrictEqual(current,archived)) reject('periods_changed');
  const expectedStatus=change.endType==='trial_abandoned'?'trial_abandoned':change.stage;
  if (before.streamer.cooperation_status!==change.stage || after.streamer.cooperation_status!==expectedStatus ||
      ['started_on','trial_started_on'].some(field=>!Object.hasOwn(before.streamer,field) ||
        !Object.hasOwn(after.streamer,field) || before.streamer[field]!==after.streamer[field]) ||
      ['is_active','cooperation_status','started_on','trial_started_on'].some(field=>snapshot.streamer[field]!==after.streamer[field])) {
    reject('projection_changed');
  }
  const parent=original.cooperation.find(row=>row.id===change.cooperationId);
  const stage=original.stages.find(row=>row.id===change.previousStageId);
  if (!Object.hasOwn(before.cooperationPeriods.find(row=>Number(row.id)===parent.id),'endType')) reject('missing_end_evidence');
  return {cooperationId:parent.id,stagePeriodId:stage.id,cooperationState:parent.state,
    cooperationEndDate:parent.endDate,endType:parent.endType,stageState:stage.state,stageEndDate:stage.endDate,
    cooperationStatus:before.streamer.cooperation_status};
}
// Explicit field patches only. No identities, basic profile or inferred dates.
function normalizeHistoryChanges(input) {
  const patch=(value,isStage)=>{
    if (!value || typeof value!=='object' || Array.isArray(value) || !Object.keys(value).length) {
      fail('STREAMER_INPUT_INVALID',{field:'changes'});
    }
    const allowed=['startDate','endDate','state','legacyUnverified',isStage?'stage':'endType'];
    const result={};
    for (const key of Object.keys(value).sort()) {
      if (!allowed.includes(key)) fail('STREAMER_INPUT_INVALID',{field:key});
      const v=value[key];
      if (key==='startDate') result[key]=lifecycleDate(v,key);
      else if (key==='endDate') result[key]=v===null?null:lifecycleDate(v,key);
      else {
        const choices={state:['open','closed'],legacyUnverified:[false],stage:STAGES,
          endType:[null,'trial_abandoned','cooperation_ended']};
        if (!choices[key].includes(v)) fail('STREAMER_INPUT_INVALID',{field:key});
        result[key]=v;
      }
    }
    return result;
  };
  const cooperationChanges=input.cooperationChanges===undefined?{}:patch(input.cooperationChanges,false);
  if (input.stageChanges!==undefined && !Array.isArray(input.stageChanges)) fail('STREAMER_INPUT_INVALID',{field:'stageChanges'});
  const stageChanges=(input.stageChanges||[]).map(row=>{
    if (!row || typeof row!=='object' || Array.isArray(row) ||
        Object.keys(row).some(key=>!['stagePeriodId','changes'].includes(key))) fail('STREAMER_INPUT_INVALID',{field:'stageChanges'});
    return {stagePeriodId:positiveId(row.stagePeriodId,'stagePeriodId'),changes:patch(row.changes,true)};
  }).sort((a,b)=>a.stagePeriodId-b.stagePeriodId);
  if ((!Object.keys(cooperationChanges).length && !stageChanges.length) ||
      new Set(stageChanges.map(row=>row.stagePeriodId)).size!==stageChanges.length) {
    fail('STREAMER_INPUT_INVALID',{field:'changes'});
  }
  return {cooperationId:positiveId(input.cooperationId,'cooperationId'),cooperationChanges,stageChanges};
}
function planStreamerHistoryCorrection(snapshot,command) {
  if (Number(snapshot?.streamer?.id)!==command.streamerId) fail('STREAMER_PERIOD_CONFLICT',{reason:'foreign_streamer'});
  validateStreamerPeriods({streamerId:command.streamerId,...snapshot});
  const target=snapshot.cooperationPeriods.find(row=>row.id===command.cooperationId);
  if (!target) fail('STREAMER_PERIOD_CONFLICT',{reason:'foreign_cooperation'});
  const cooperation={...target,...command.cooperationChanges};
  const patches=new Map(command.stageChanges.map(row=>[row.stagePeriodId,row.changes]));
  for (const id of patches.keys()) {
    if (!snapshot.stagePeriods.some(row=>row.id===id && row.cooperationId===target.id)) {
      fail('STREAMER_PERIOD_CONFLICT',{reason:'foreign_stage',periodId:id});
    }
  }
  const after={...snapshot,cooperationPeriods:snapshot.cooperationPeriods.map(row=>row.id===target.id?cooperation:row),
    stagePeriods:snapshot.stagePeriods.map(row=>patches.has(row.id)?{...row,...patches.get(row.id)}:row)};
  validateStreamerPeriods({streamerId:command.streamerId,...after});
  const children=after.stagePeriods.filter(row=>row.cooperationId===target.id);
  const changedStages=children.filter(row=>!isDeepStrictEqual(row,snapshot.stagePeriods.find(old=>old.id===row.id)))
    .sort((a,b)=>a.id-b.id);
  const changedCooperation=!isDeepStrictEqual(target,cooperation);
  if (!changedCooperation && !changedStages.length) fail('STREAMER_INPUT_INVALID',{field:'changes',reason:'unchanged_history'});
  // Creation/resume append under the same profile lock. Stable creation IDs identify
  // the current/latest episode; editing dates must not silently switch that identity.
  const latestId=Math.max(...snapshot.cooperationPeriods.map(row=>row.id));
  for (const row of after.cooperationPeriods) {
    if ((row.id>target.id && row.startDate && (cooperation.endDate||cooperation.startDate)>=row.startDate) ||
        (row.id<target.id && row.endDate && cooperation.startDate && row.endDate>=cooperation.startDate)) {
      fail('STREAMER_PERIOD_CONFLICT',{reason:'cooperation_order',periodId:row.id});
    }
  }
  if (cooperation.state==='open' && target.id!==latestId) fail('STREAMER_PERIOD_CONFLICT',{reason:'not_latest_cooperation'});
  if (cooperation.state!==target.state && (cooperation.legacyUnverified || children.some(row=>row.legacyUnverified))) {
    fail('STREAMER_HISTORY_INCOMPLETE',{reason:'unverified_state_change'});
  }
  if ((cooperation.state==='open' && cooperation.endType!=null) ||
      (!cooperation.legacyUnverified && cooperation.state==='closed' &&
        !['trial_abandoned','cooperation_ended'].includes(cooperation.endType))) {
    fail('STREAMER_PERIOD_CONFLICT',{reason:'invalid_end_type'});
  }
  const ordered=children.slice().sort((a,b)=>(a.startDate||'').localeCompare(b.startDate||'') || a.id-b.id);
  if (!cooperation.legacyUnverified && children.every(row=>!row.legacyUnverified)) {
    if (ordered[0].startDate!==cooperation.startDate || ordered.at(-1).endDate!==cooperation.endDate ||
        ordered.at(-1).state!==cooperation.state) fail('STREAMER_PERIOD_CONFLICT',{reason:'stage_coverage'});
    for (let i=1;i<ordered.length;i++) {
      const date=new Date(ordered[i-1].endDate+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+1);
      if (date.toISOString().slice(0,10)!==ordered[i].startDate) fail('STREAMER_PERIOD_CONFLICT',{reason:'stage_gap'});
    }
  }
  const last=children.find(row=>row.state==='open')||ordered.at(-1);
  if (cooperation.endType==='trial_abandoned' && last.stage && last.stage!=='trialing') {
    fail('STREAMER_PERIOD_CONFLICT',{reason:'not_trial_stage'});
  }
  let projection=null;
  if (target.id===latestId) {
    // Keep explicitly unknown legacy fields pending; do not infer dates from sheets.
    const trials=children.filter(row=>row.stage==='trialing' && row.startDate).map(row=>row.startDate).sort();
    projection={isActive:cooperation.state==='open',
      cooperationStatus:cooperation.endType==='trial_abandoned'?'trial_abandoned':
        (last.state==='open' || children.every(row=>!row.legacyUnverified)?last.stage:null)||snapshot.streamer.cooperation_status,
      startedOn:cooperation.startDate||snapshot.streamer.started_on,
      trialStartedOn:children.some(row=>row.legacyUnverified)?snapshot.streamer.trial_started_on:trials[0]||null};
  }
  return {after,cooperation:changedCooperation?cooperation:null,stages:changedStages,projection,
    checkEnd:cooperation.state==='closed' && cooperation.endDate!==null &&
      (target.endDate!==cooperation.endDate || target.state!==cooperation.state ||
        target.legacyUnverified!==cooperation.legacyUnverified)};
}
function normalizeStreamerEndPreview(streamerId,input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key=>!['cooperationId','endDate'].includes(key))) {
    fail('STREAMER_INPUT_INVALID',{field:'request'});
  }
  return {streamerId:positiveId(streamerId,'streamerId'),cooperationId:positiveId(input.cooperationId,'cooperationId'),
    endDate:lifecycleDate(input.endDate,'endDate'),action:'end_cooperation',endType:'cooperation_ended'};
}
// Records are minimal actual-sheet evidence from the repository, never schedules.
// Unknown dates/assignments stay visible; they are not asserted to be conflicts or zeros.
function inspectStreamerEndEvidence(snapshot,{cooperationId,endDate},records) {
  lifecycleDate(endDate,'endDate');
  const periods=validateStreamerPeriods({streamerId:Number(snapshot.streamer.id),...snapshot}).cooperationPeriods;
  const target=periods.find(row=>row.id===cooperationId);
  if (!target) fail('STREAMER_PERIOD_CONFLICT',{reason:'foreign_cooperation'});
  const conflicts=[],historyIssues=[],seen=new Set();
  for (const record of records) {
    if (seen.has(record.liveSheetId)) continue;
    seen.add(record.liveSheetId);
    if (!record.startDate) {
      historyIssues.push({liveSheetId:record.liveSheetId,code:'STREAMER_HISTORY_INCOMPLETE',reason:'missing_actual_start'});
      continue;
    }
    lifecycleDate(record.startDate,'actualStartDate');
    if (record.startDate <= endDate) continue;
    // An explicitly verified later cooperation owns its own facts.
    const later=periods.filter(row=>row.id!==target.id && row.startDate && row.startDate>endDate);
    if (later.some(row=>!row.legacyUnverified && row.startDate<=record.startDate &&
        (row.state==='open' || (row.endDate && row.endDate>=record.startDate)))) continue;
    const uncertain=target.legacyUnverified || (target.state==='closed' && periods.some(row=>row.id!==target.id && row.legacyUnverified &&
      (!row.startDate || row.startDate<=record.startDate) && (!row.endDate || row.endDate>=record.startDate)));
    if (uncertain) historyIssues.push({liveSheetId:record.liveSheetId,code:'STREAMER_HISTORY_INCOMPLETE',reason:'unverified_cooperation_assignment'});
    else conflicts.push({...record,cooperationId:target.id,endDate});
  }
  return {conflicts,historyIssues};
}
function normalizeStreamerDetailId(value) {
  return positiveId(value, 'streamerId');
}

// Read-time D21 review never changes human history or blocks later source uploads.
function inspectStreamerLifecycleHistory(snapshot, records) {
  let periods;
  try {
    periods = validateStreamerPeriods({streamerId:Number(snapshot.streamer.id), ...snapshot});
  } catch (error) {
    if (!['STREAMER_HISTORY_INCOMPLETE','STREAMER_PERIOD_CONFLICT','STREAMER_INPUT_INVALID'].includes(error.code)) throw error;
    return [{code:error.code, ...error.details}];
  }
  const issues = [...periods.historyIssues];
  if (!periods.cooperationPeriods.length) issues.push({code:'STREAMER_HISTORY_INCOMPLETE',reason:'missing_cooperation_history'});
  for (const record of records) {
    if (!record.startDate) issues.push({liveSheetId:record.liveSheetId,code:'STREAMER_HISTORY_INCOMPLETE',reason:'missing_actual_start'});
  }
  for (const period of periods.cooperationPeriods) {
    if (period.state !== 'closed' || !period.endDate) continue;
    const evidence = inspectStreamerEndEvidence(snapshot, {cooperationId:period.id,endDate:period.endDate}, records);
    issues.push(...evidence.historyIssues, ...evidence.conflicts.map(row => ({...row,code:'STREAMER_END_DATE_CONFLICT'})));
  }
  return [...new Map(issues.map(issue => [JSON.stringify(issue), issue])).values()];
}

module.exports = {STAGES, lifecycleDate, validateStreamerPeriods, normalizeCreateStreamerCommand, normalizeStreamerBasicUpdate,
  normalizeStreamerDetailId, inspectStreamerLifecycleHistory,
  normalizeStreamerTransitionCommand, planStreamerTransition,normalizeStreamerEndPreview,inspectStreamerEndEvidence,
  planStreamerUndoArchive,planStreamerHistoryCorrection};
