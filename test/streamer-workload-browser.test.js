const test=require('node:test');
const express=require('express');
const {createSchedulesRouter}=require('../src/routes/schedules');
const {createScheduleService}=require('../src/services/schedule-service');
const {verifyWorkloadBrowser}=require('../scripts/verify-streamer-workload-browser');

test('workload actual component regression: desktop/mobile totals, stale pages, source links and return scope',{timeout:90000},async()=>{
  const rows=[];
  const add=(id,date,start,end)=>rows.push({liveSheetId:id,actualStreamerId:7,businessDate:date,startMinute:start,endMinute:end,
    actualRoomId:1,actualRoomName:'Gate房间',actualAccountName:'Gate账号',actualAccountId:1,
    occurrenceState:'recorded',hasActualInput:true,reviewStatus:'pending'});
  for(let i=0;i<53;i++)add(i+1,'2026-09-22',600+i*5,605+i*5);
  add(54,'2026-09-21',1380,1450);add(55,'2026-09-22',0,20);add(56,'2026-09-23',0,120);
  const repository={
    async readStreamerWorkloadSources(id){if(id!==7)throw new Error('Unexpected host');return rows;},
    async getStreamerLifecycleDetail(){return {streamer:{id:7,name:'Gate工作量',revision:1,is_active:true,cooperation_status:'part_time',products:[{id:901,name:'水泵'}]},
      cooperationPeriods:[{id:10,streamerId:7,startDate:'2026-09-01',endDate:null,state:'open'}],
      stagePeriods:[{id:11,cooperationId:10,streamerId:7,startDate:'2026-09-01',endDate:null,state:'open',stage:'part_time'}],
      historyIssues:[],lifecycleOperations:[]};},
  };
  const service=createScheduleService({repository}),app=express();
  app.get('/api/auth/me',(req,res)=>res.json({data:{user:{id:'1001',name:'Gate人事'},expiresAt:Date.now()+600000,csrfToken:'c'.repeat(43)}}));
  app.use('/api/schedules',createSchedulesRouter({service}));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,code:err.code}));
  let counter=0;
  await verifyWorkloadBrowser({app,id:7,token:'w'.repeat(43),outputPrefix:'t5-regression',
    readExpected:()=>service.getStreamerWorkload(7,{startDate:'2026-09-22',endDate:'2026-09-23'}),
    mutate:async()=>{const start=120+counter++*30;add(57+counter,'2026-09-23',start,start+30);}});
});
