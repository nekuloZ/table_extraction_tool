const test=require('node:test');

const assert=require('node:assert/strict');
const model=require('../extensions/qianchuan-material-capture/live-dashboard-submission');
const {create}=require('../extensions/qianchuan-material-capture/live-dashboard-auto-submission-controller');
const RealDate=Date; let clock=RealDate.parse('2026-09-18T04:04:00Z');
global.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[clock]));} static now(){return clock;}};
function harness(profileId='qianchuan_dashboard', options={}){
 const executor={id:'probe',profileId,accountId:41,roomName:'room',accountName:'account'};
 const sheet={id:71,accountId:41,revision:3,businessDate:'2026-09-18',startMinute:660,endMinute:720,status:'pending'};
 const key=model.autoSubmissionKey({executorInstanceId:executor.id,targetSheetId:71});
 const local=options.local || {},requests=[]; let prepares=0,tokens=0,drop=options.drop !== false,value=100;
 const sheets=options.sheets || [sheet];
 const sourceType=profileId==='qianchuan_dashboard'?'qianchuan':'compass';
 const captureContext={installationId:'offline',connectionId:9,accountId:41,sourceType,deviceCredential:'offline-device-proof'};
 const deps={
 chrome:{storage:{local:{
 async get(keys){return structuredClone(Object.fromEntries(keys.map(k=>[k,local[k]])));},
 async set(data){
  if(options.persistFailure && Object.values(data.records?.records || {}).some(r=>r.uploadRequest && r.status==='submitting')) {
   options.persistFailure=false;throw new Error('storage unavailable');
  }
  Object.assign(local,structuredClone(data));
 }
 }}},
 LiveDashboardSubmission:model,autoFollowProfileIds:new Set([profileId]),
 autoUploadPoliciesKey:'policies',autoUploadSchemaVersion:1,autoUploadRecordsKey:'records',autoUploadRecordsSchemaVersion:2,
 submissionsKey:'submissions',submissionAttemptsKey:'attempts',finalizeLastRunKey:'final',
 getCaptureLabExecutors:async()=>[executor],listRecentDataSheetsForScope:async()=>({sheets}),
 getLiveDashboardBridgeStates:async()=>({}),captureExecutorQueueState:()=>({}),
 findLiveDashboardState:()=>({lastSeenAt:new Date().toISOString(),snapshot:{capturedAt:new Date().toISOString(),
 context:{liveRoomId:'fixture-live-room'},
 session:{liveStartTime:'2026/09/18 11:01:00',liveEndTime:'2026/09/18 12:00:00',status:'ended'},
 metrics:profileId==='qianchuan_dashboard'?{qianchuanSpend:{value}}:{liveRevenue:{value}},completeness:{readyForStructuredImport:true}}}),
 getLiveDashboardDataSources:async()=>[{sourceType,accountId:41}],liveDashboardSourceTypeForProfile:()=>sourceType,
 claimLiveDashboardConnection:async()=>({captureContext}),classifyBrowserSessionError:()=> 'unknown',
 browserExtensionVersion:()=> 'offline-probe',errorWithFailureNode:(e,failureNode)=>Object.assign(e,{failureNode}),
 resolveCaptureLabTab:async()=>({tab:{id:1},matchMode:'offline'}),persistCaptureRuntimeTarget:async()=>{},
 refreshCaptureTab:async tab=>{prepares++;return tab;},ensureContentScript:async()=>{},sendTabMessage:async()=>({ok:true}),
 registerBrowserSessionInstallation:async()=>({installationId:'offline'}),requestBrowserSessionJson:async()=>({}),
 requestJson:async(url,request={})=>{
 requests.push({url,body:structuredClone(request.body)});
 if(url === '/api/plugin-sheet-access/operation') {
  assert.equal(request.body.deviceCredential,'offline-device-proof');
  assert.equal(request.body.captureContext.deviceCredential,'offline-device-proof','operation validation retains runtime proof');
  const submissionKey='key-'+(++tokens);
  return { sheetId:request.body.sheetId, token:options.issueToken?.(submissionKey) || 'offline-'+tokens, submissionKey,inputSchemaVersion:'qianchuan-v1' };
 }
 if(url.includes('/input-submission-targets'))return {targets:sheets.map(s=>{
  const submissionKey='key-'+(++tokens);
  return {sheetId:s.id,token:options.issueToken?.(submissionKey) || 'offline-'+tokens,submissionKey,inputSchemaVersion:'qianchuan-v1'};
 })};
 if(url.endsWith('/plugin-targets/resolve'))return {rollout:{enabled:true},status:'auto_targeted',target:{
 sheetId:request.body.scheduledTarget?.sheetId || 71,revision:3,businessDate:sheet.businessDate,startMinute:660,endMinute:720,operationToken:options.issueToken?.(request.body.captureId) || 'offline',
 submissionKey:request.body.captureId,inputSchemaVersion:'live-v1',selectionToken:'offline'}};
 if(url.endsWith('/plugin-targets/smoke'))return {};
 if(url.endsWith('/input-submissions')){
 assert.deepEqual(request.headers,{'x-collector-device-id':'device-fixture','x-collector-device-credential':'offline-device-proof'}, 'initial and replay uploads require device proof, never employee cookies');
 assert.ok(!JSON.stringify(local.records).includes('offline-device-proof'),'device credentials must not persist with replay bodies');
 assert.ok(Object.values(local.records?.records || {}).some(r=>r.uploadRequest?.body?.submissionKey===request.body.submissionKey),'request must be persisted before HTTP upload');
 if(options.uploadError)throw Object.assign(new Error('upload rejected'),options.uploadError);
 const handled=options.uploadHandler ? await options.uploadHandler(request.body) : null;
 if(drop){drop=false;throw Object.assign(new Error('simulated response lost'),{status:503});}
 return handled || options.result || {sheet:{id:71,status:'needs_review'}};}
 throw new Error('unexpected request '+url);
 }};
 deps.pluginSheetAccess=require('../extensions/qianchuan-material-capture/plugin-sheet-access-client').create({
  resolveBrowserSessionWorkstation:async()=>({id:'device-fixture',credential:'offline-device-proof'}),
  requestJson:deps.requestJson,
 });
 const controller=create(deps);
 return {controller,local,requests,key,captureContext,sheet,sheets,setValue:v=>value=v,prepares:()=>prepares,
 seed:record=>{local.records={schemaVersion:2,records:{[key]:{...executor,executorInstanceId:executor.id,autoSubmissionKey:key,targetSheetId:71,...record}}};},
 plan:()=>model.planAutoUpload({executor,sheets:[sheet],records:local.records,attempts:local.attempts,now:new Date()})};
}

test.after(()=>{global.Date=RealDate;});

const {createSheetInputVersioningService}=require('../src/services/sheet-input-versioning');
const {createSheetInputAdoptionService}=require('../src/services/sheet-input-adoption-service');
const {LIVE_METRIC_REGISTRY}=require('../src/domain/live-metric-registry');
const {QIANCHUAN_METRIC_REGISTRY}=require('../src/domain/qianchuan-metric-registry');
// SQL is the only simulated server layer here; signing, validation, hashing,
// candidate deduplication and adoption refusal execute production services.
for(const sheetType of ['live','qianchuan']) for(const reason of ['revision','expired-token']){
 test(sheetType+': real input services retain one candidate across lost receipt ('+reason+')',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');
  const rows=[];
  const repository={
   async findExactRoot(q){return rows.find(r=>r.sheetType===q.sheetType && r.sourceType===q.sourceType && r.submissionKey===q.submissionKey && r.payloadHash===q.payloadHash) || null;},
   async listRootBySubmissionKey(q){return rows.filter(r=>r.sheetType===q.sheetType && r.sourceType===q.sourceType && r.submissionKey===q.submissionKey);},
   async createInput(s){const row={...s,id:rows.length+1,sheet_type:s.sheetType,source_type:s.sourceType,submission_key:s.submissionKey,review_reason_code:s.reviewReasonCode};
    rows.push(row);return row;}
  };
  const inputService=createSheetInputVersioningService({repository,registries:{live:LIVE_METRIC_REGISTRY,qianchuan:QIANCHUAN_METRIC_REGISTRY},tokenSecret:'offline-test-only'});
  const service=createSheetInputAdoptionService({
   pool:{connect(){throw Error('SQL connection must not be used in this isolated test');}},sheetType,repository:{},inputService,inputRepository:repository,versionRepository:{},
   getSheet:async()=>({id:71,revision:8,status:'pending'}),canWriteSheet:()=>true,
   validatePluginSubmission:async()=>{},calculate:()=>{throw Error('must not calculate on stale token');},
   runLifecycle:async()=>{throw Error('must not adopt on stale token');},
  });
  const receipts=[];
  const h=harness(sheetType==='live'?'compass_live_dashboard':'qianchuan_dashboard',{
   issueToken:submissionKey=>{
    const issuedAt=clock;
    if(reason==='expired-token')clock-=700000;
    try{return inputService.issuePluginToken({sheetType,sheetId:71,revision:3,submissionKey,inputSchemaVersion:sheetType+'-v1'});}
    finally{clock=issuedAt;}
   },
   uploadHandler:async body=>{const receipt=await service.submitPlugin(body);receipts.push(receipt);return receipt;},
  });
  await h.controller.executeLiveDashboardFinalizeRun();clock+=60000;
  const retried=await h.controller.executeLiveDashboardFinalizeRun();
  assert.deepEqual(uploads(h)[1],uploads(h)[0]);
  assert.equal(rows.length,1);assert.equal(receipts[0].idempotent,false);assert.equal(receipts[1].idempotent,true);
  assert.equal(receipts[1].pending,true);assert.equal(retried.results[0].status,'pending');
  assert.equal(receipts[1].code,reason==='revision'?'SHEET_INPUT_REVISION_CONFLICT':'SHEET_INPUT_TARGET_UNRESOLVED');
  clock+=60000;await h.controller.executeLiveDashboardFinalizeRun();assert.equal(uploads(h).length,2);
 });
}


const uploads=h=>h.requests.filter(r=>r.url.endsWith('/input-submissions'));
for(const profile of ['qianchuan_dashboard','compass_live_dashboard']){
 test(profile+': active lease does not start another upload',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  h.seed({phase:'submitting',updatedAt:new Date().toISOString(),leaseExpiresAt:'2026-09-18T04:04:00Z'});
  await h.controller.executeLiveDashboardFinalizeRun();assert.equal(h.prepares(),0);assert.equal(uploads(h).length,0);
 });
 test(profile+': legacy submitting without evidence becomes attention, not success',async()=>{
  clock=RealDate.parse('2026-09-18T04:04:00Z');const h=harness(profile);
  h.seed({phase:'submitting',updatedAt:'2026-09-18T04:01:00Z',leaseExpiresAt:'2026-09-18T04:03:00Z'});
  const run=await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(run.status,'attention');assert.equal(h.local.records.records[h.key].retryBlocked,true);
  assert.equal(h.prepares(),0);assert.equal(uploads(h).length,0);
  const status=await h.controller.getLiveDashboardSubmissionStatus({executorInstanceId:'probe'});assert.equal(status.status,'attention');
 });
 test(profile+': persisted request survives controller restart',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const first=harness(profile);
  await first.controller.executeLiveDashboardFinalizeRun();
  clock+=60000;const second=harness(profile,{local:first.local,drop:false});
  await second.controller.executeLiveDashboardFinalizeRun();
  assert.deepEqual(uploads(second)[0],uploads(first)[0]);assert.equal(second.prepares(),0);
 });
 test(profile+': manual retry beyond automatic window replays original request',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();clock+=600000;
  await h.controller.retryLiveDashboardAutoUpload({executorInstanceId:'probe'});
  assert.deepEqual(uploads(h)[1],uploads(h)[0]);assert.equal(h.prepares(),1);
 });
 for(const field of ['accountId','connectionId','installationId'])test(profile+': '+field+' change blocks replay',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();h.captureContext[field]=field==='installationId'?'other':99;clock+=60000;
  const run=await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(run.status,'attention');assert.equal(uploads(h).length,1);assert.equal(h.prepares(),1);
  assert.equal(h.local.records.records[h.key].retryBlocked,true);
 });
 for(const result of [{pending:true,code:'SHEET_INPUT_REVISION_CONFLICT'},{protected:true,sheet:{id:71,status:'completed'}}]) {
 test(profile+': '+(result.pending?'pending':'protected')+' stops repeat attempts',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile,{drop:false,result});
  const first=await h.controller.executeLiveDashboardFinalizeRun();clock+=60000;
  await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(uploads(h).length,1);assert.equal(h.prepares(),1);
  assert.equal(first.results[0].status,result.pending?'pending':'protected');
  assert.equal(first.status,result.pending?'attention':'succeeded');
  assert.equal(h.local.records.records[h.key].uploadRequest,null,'release scoped upload token after receipt');
 });
 }
 test(profile+': 403 failure stops retries without refreshing credentials',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile,{uploadError:{status:403,code:'TOKEN_EXPIRED'}});
  await h.controller.executeLiveDashboardFinalizeRun();clock+=60000;await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(uploads(h).length,1);assert.equal(h.local.records.records[h.key].retryBlocked,true);
 });
 test(profile+': persist failure never sends the upload',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile,{persistFailure:true});
  const run=await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(run.status,'attention');assert.equal(uploads(h).length,0);assert.equal(h.local.records.records[h.key].retryBlocked,true);
 });
 test(profile+': waiting for first snapshot can prepare a new one',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile,{drop:false});
  h.seed({phase:'waiting_snapshot',updatedAt:'2026-09-18T04:00:00Z'});
  await h.controller.executeLiveDashboardFinalizeRun();assert.equal(uploads(h).length,1);assert.equal(h.prepares(),1);
 });
 test(profile+': pending old sheet does not prevent later eligible sheet',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile,{drop:false,result:{pending:true}});
  await h.controller.executeLiveDashboardFinalizeRun();
  h.sheets.push({...h.sheet,id:72,startMinute:700,endMinute:721});clock+=60000;
  await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(uploads(h).length,2);
  assert.equal(h.local.records.records['auto:probe:sheet:72'].status,'pending');
  assert.equal(h.local.records.records[h.key].status,'pending');
 });
 for(const field of ['sheetId','route','profileId'])test(profile+': altered stored '+field+' is refused',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();clock+=60000;
  h.local.records.records[h.key].uploadRequest[field]=field==='sheetId'?999:'other';
  const run=await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(run.status,'attention');assert.equal(uploads(h).length,1);assert.equal(h.local.records.records[h.key].retryBlocked,true);
 });
}


for(const profile of ['qianchuan_dashboard','compass_live_dashboard']){
 test(profile+': expired submitting lease resumes the frozen request',async()=>{
  clock=RealDate.parse('2026-09-18T04:01:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();
  Object.assign(h.local.records.records[h.key],{phase:'submitting',status:'submitting',leaseExpiresAt:'2026-09-18T04:03:00Z'});
  clock+=180000;
  assert.equal((await h.controller.getLiveDashboardSubmissionStatus({executorInstanceId:'probe'})).status,'retrying');
  const result=await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(h.requests.filter(r=>r.url.endsWith('/input-submissions')).length,2);
  assert.equal(h.local.records.records[h.key].phase,'submitted');
  assert.equal(result.results[0].status,'submitted');
 });
 test(profile+': nextAttemptAt is enforced before preparing another page',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(h.plan().current.nextAttemptAt,'2026-09-18T04:03:00.000Z');
  await h.controller.executeLiveDashboardFinalizeRun();
  assert.equal(h.requests.filter(r=>r.url.endsWith('/input-submissions')).length,1);
  assert.equal(h.prepares(),1);
 });
 test(profile+': retry sends exact original body without recapture or new credentials',async()=>{
  clock=RealDate.parse('2026-09-18T04:02:00Z');const h=harness(profile);
  await h.controller.executeLiveDashboardFinalizeRun();
  h.setValue(200);clock+=60000;await h.controller.executeLiveDashboardFinalizeRun();
  const posts=h.requests.filter(r=>r.url.endsWith('/input-submissions'));
  assert.equal(posts.length,2);assert.deepEqual(posts[1],posts[0]);
  assert.equal(h.prepares(),1);
  assert.equal(h.local.records.records[h.key].snapshotCapturedAt,'2026-09-18T04:02:00.000Z');
 });
}
