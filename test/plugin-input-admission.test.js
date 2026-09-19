const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {createApp} = require('../src/app');
const factories = {
  live: require('../src/routes/live-data-sheets').createLiveDataSheetsRouter,
  qianchuan: require('../src/routes/qianchuan-data-sheets').createQianchuanDataSheetsRouter,
};
for (const type of ['live', 'qianchuan']) {
  test(type + ' input route fails closed without admission service, before any persistence', async () => {
    let calls=0;
    const router=factories[type]({config:{maxUploadBytes:10000,uploadRateLimit:100},
      service:{submitPluginInput:async()=>{calls++;return {pending:true,status:202};}}});
    const app=createApp({[type==='live'?'liveDataSheetRouter':'qianchuanDataSheetRouter']:router});
    await request(app).post('/api/'+type+'-data-sheets/input-submissions')
      .send({submissionKey:'unauthenticated',rawPayload:{fixture:true}}).expect(503);
    assert.equal(calls,0);
  });
}

const {createPluginInputAdmissionService}=require('../src/services/plugin-input-admission-service');
const {createBrowserSessionContainerService}=require('../src/services/browser-session-container-service');
const {hashBrowserSessionCredential}=require('../src/domain/browser-session-device');
const {createSheetInputVersioningService}=require('../src/services/sheet-input-versioning');
const {createSheetInputAdoptionService}=require('../src/services/sheet-input-adoption-service');
const registries={live:require('../src/domain/live-metric-registry').LIVE_METRIC_REGISTRY,
  qianchuan:require('../src/domain/qianchuan-metric-registry').QIANCHUAN_METRIC_REGISTRY};
function fixture(type) {
  let time=1000;
  const device={id:'fixture-device',status:'authorized',credential_hash:hashBrowserSessionCredential('fixture-proof')};
  const saved=[];
  const inputRepository={findExactRoot:async()=>null,listRootBySubmissionKey:async()=>[],
    createInput:async input=>{saved.push(input);return {id:saved.length,sheet_type:type,source_type:'plugin_auto',
      submission_key:input.submissionKey,review_reason_code:input.reviewReasonCode};}};
  const versions=createSheetInputVersioningService({repository:inputRepository,registries,
    tokenSecret:'fixture-input-secret',now:()=>time,tokenTtlMs:500});
  const sessions=createBrowserSessionContainerService({repository:{
    getDevice:async id=>id===device.id?device:null,touchDevice:async()=>{},
  }});
  const context={sourceType:type==='live'?'compass':'qianchuan',connectionId:9,accountId:7,
    containerId:'container',installationId:'installation',deviceCredential:'fixture-proof'};
  let validationCalls=0;
  const admission=createPluginInputAdmissionService({browserSessionContainerService:sessions});
  const adoption=createSheetInputAdoptionService({pool:{connect(){throw Error('unexpected transaction');}},sheetType:type,
    repository:{},inputService:versions,inputRepository,versionRepository:{},
    getSheet:async()=>({id:18,revision:2,status:'pending'}),canWriteSheet:()=>true,
    validatePluginSubmission:async({captureContext})=>{validationCalls++;assert.equal(captureContext.deviceCredential,'fixture-proof');},
  });
  const service={submitPluginInput:(input,admitted)=>adoption.submitPlugin(input,admitted)};
  const router=factories[type]({service,inputAdmission:admission,config:{maxUploadBytes:10000,uploadRateLimit:100}});
  const app=createApp({[type==='live'?'liveDataSheetRouter':'qianchuanDataSheetRouter']:router});
  const headers={'x-collector-device-id':device.id,'x-collector-device-credential':'fixture-proof'};
  const input={submissionKey:'fixture',inputSchemaVersion:registries[type].schemaVersion,basePatch:{},
    rawPayload:{capture:{captureContext:{...context}},secret:'must-not-save'},
    sourceMetadata:{pluginVersion:'fixture',executionContext:{captureContext:{...context}}},
    evidence:[{inlinePayload:true,contentSha256:'a'.repeat(64)}]};
  const issue=(sheetId=18)=>versions.issuePluginToken({sheetType:type,sheetId,revision:1,submissionKey:'fixture'});
  const post=(body=input,proof=headers)=>request(app).post('/api/'+type+'-data-sheets/input-submissions').set(proof).send(body);
  return {device,saved,input,context,headers,issue,post,admission,validationCalls:()=>validationCalls,
    expire:()=>{time=2000;}};
}
for(const type of ['live','qianchuan']) {
  test(type+' rejects absent/forged/pending/revoked proof before candidate creation',async()=>{
    const f=fixture(type);
    for(const proof of [{},{...f.headers,'x-collector-device-credential':'wrong'},
      {...f.headers,'x-collector-device-id':'foreign'}]) assert.ok((await f.post(f.input,proof)).status>=400);
    for(const status of ['pending','revoked']) {f.device.status=status;assert.ok((await f.post()).status>=400);}
    assert.equal(f.saved.length,0);
  });
  test(type+' admission only authenticates device without account, connection, target or token dependencies',async()=>{
    const f=fixture(type);
    for(const patch of [{connectionId:99},{accountId:99},{sourceType:'foreign'},{containerId:'foreign'},{}]) {
      const input=structuredClone(f.input);
      Object.assign(input.sourceMetadata.executionContext.captureContext,patch);
      input.operationToken=f.issue(99);
      const admitted=await f.admission.admit(type,input,f.headers);
      assert.equal(admitted.input.operationToken,input.operationToken);
      assert.equal(admitted.captureContext.deviceCredential,'fixture-proof');
    }
    assert.equal(f.saved.length,0);
  });
  test(type+' authorized input without context keeps an unresolved candidate, not automatic adoption',async()=>{
    const f=fixture(type);
    const input={...f.input,rawPayload:{fixture:true},sourceMetadata:{pluginVersion:'fixture'}};
    const res=await f.post(input).expect(202);
    assert.equal(res.body.data.code,'SHEET_INPUT_TARGET_UNRESOLVED');
    assert.equal(f.saved.length,1);assert.equal(f.saved[0].sheetId,null);
    assert.equal(f.validationCalls(),0);
  });
  test(type+' invalid/expired token preserves unassigned candidate only after admission; no credentials persisted',async()=>{
    const f=fixture(type);
    const expired=f.issue(); f.expire();
    for(const operationToken of [undefined,'malformed',expired]) {
      const r=await f.post({...f.input,operationToken,sheetId:99}).expect(202);
      assert.equal(r.body.data.code,'SHEET_INPUT_TARGET_UNRESOLVED');
    }
    assert.equal(f.saved.length,3);assert.equal(f.validationCalls(),0);
    assert.ok(f.saved.every(row=>row.sheetId===null));
    assert.doesNotMatch(JSON.stringify(f.saved),/fixture-proof|must-not-save|deviceCredential/);
  });
  test(type+' revision conflict keeps candidate and runtime source proof without persisting it',async()=>{
    const f=fixture(type);
    const r=await f.post({...f.input,operationToken:f.issue()}).expect(202);
    assert.equal(r.body.data.code,'SHEET_INPUT_REVISION_CONFLICT');
    assert.equal(f.validationCalls(),1);assert.equal(f.saved[0].sheetId,18);
    assert.doesNotMatch(JSON.stringify(f.saved),/fixture-proof|must-not-save|deviceCredential/);
  });
}
