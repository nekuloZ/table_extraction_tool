const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {verifyHistoryBrowser}=require('../scripts/verify-streamer-history-browser');
const {normalizeStreamerTransitionCommand,planStreamerHistoryCorrection}=require('../src/domain/streamer-lifecycle');

test('history correction in actual management drawer, desktop/mobile and recovery', {timeout:120000}, async()=>{
  let state,receipts=new Map();
  const csrf='c'.repeat(43),app=express();app.use(express.json());
  app.get('/api/auth/me',(req,res)=>res.json({data:{user:{id:'1001',name:'测试人事'},expiresAt:Date.now()+600000,csrfToken:csrf}}));
  app.get('/api/schedules/operating-products',(req,res)=>res.json({data:[{id:1,name:'水泵'}]}));
  app.get('/api/schedules/streamers',(req,res)=>res.json({data:[state.streamer]}));
  app.get('/api/schedules/streamers/7',(req,res)=>res.json({data:state}));
  app.post('/api/schedules/streamers/7/lifecycle',(req,res)=>{
    assert.equal(req.get('X-CSRF-Token'),csrf);
    const old=receipts.get(req.body.requestId);
    if(old){assert.deepEqual(old.body,req.body);return res.json({data:{...old.receipt,operation:{...old.receipt.operation,replayed:true}}});}
    try {
      const command=normalizeStreamerTransitionCommand(7,req.body);
      if(command.expectedRevision!==state.streamer.revision)return res.status(409).json({error:'版本冲突',code:'REVISION_CONFLICT'});
      const plan=planStreamerHistoryCorrection({...state,streamer:{...state.streamer,is_active:state.streamer.isActive,cooperation_status:state.streamer.cooperationStatus}},command);
      state={...state,cooperationPeriods:plan.after.cooperationPeriods,stagePeriods:plan.after.stagePeriods,
        streamer:{...state.streamer,revision:state.streamer.revision+1}};
      const receipt={streamer:{id:7,revision:state.streamer.revision},operation:{operationId:command.requestId,resultRevision:state.streamer.revision,replayed:false}};
      receipts.set(command.requestId,{body:structuredClone(req.body),receipt});
      res.json({data:receipt});
    } catch(error){res.status(error.status||409).json({error:error.message,code:error.code});}
  });
  app.get('/api/{*path}',(req,res)=>res.json({data:[]}));
  await verifyHistoryBrowser({app,read:async()=>structuredClone(state),prepare:async archived=>{
    receipts=new Map();
    state={streamer:{id:7,name:'历史更正测试主播',revision:3,isActive:!archived,cooperationStatus:'part_time',productIds:[1],notes:''},
      currentCooperationId:archived?null:10,historyIssues:[],lifecycleOperations:[],
      cooperationPeriods:[{id:10,streamerId:7,startDate:'2026-09-01',endDate:archived?'2026-09-20':null,state:archived?'closed':'open',endType:archived?'cooperation_ended':null,legacyUnverified:false}],
      stagePeriods:[{id:20,streamerId:7,cooperationId:10,startDate:'2026-09-01',endDate:'2026-09-10',state:'closed',stage:'trialing',legacyUnverified:false},
        {id:21,streamerId:7,cooperationId:10,startDate:'2026-09-11',endDate:archived?'2026-09-20':null,state:archived?'closed':'open',stage:'part_time',legacyUnverified:false}]};
    return 7;
  },mutate:async()=>{
    state.streamer.revision++;state.stagePeriods[0].stage='full_time';
  }});
});
