// Local acceptance only: fresh throwaway PG, synthetic identities, real compiled
// pages/services/CSRF. Never import from server.js or load production configuration.
const assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const express=require('express');
const {Pool}=require('pg');
const {runLocalPostgresGate,assertGateConnectionString}=require('./postgres-gate-harness');
const {seedHistoricalSnapshotsFixture}=require('./verify-wave-0-postgres-gate');
const {migrate}=require('../src/db/migrate');
const {createApp}=require('../src/app');
const {createScheduleRepository}=require('../src/db/repositories/schedule-repository');
const {createScheduleService}=require('../src/services/schedule-service');
const {createSchedulesRouter}=require('../src/routes/schedules');
const {createAccountProductPeriodService}=require('../src/services/account-product-period-service');
const {createAccountProductPeriodRepository}=require('../src/db/repositories/account-product-period-repository');
const {createEmployeeAccess}=require('../src/middleware/employee-access');
const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');

async function preview() {
  const pool=new Pool({connectionString:assertGateConnectionString(process.env.POSTGRES_GATE_URL),max:5,
    statement_timeout:15000,connectionTimeoutMillis:5000});
  let server,timer;
  try {
    assert.equal((await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rowCount,0,
      'Preview requires a fresh isolated database; existing databases are never reset');
    await seedHistoricalSnapshotsFixture(pool);await migrate(pool);
    await pool.query("INSERT INTO operating_products(id,name) VALUES(901,'水泵（验收）'),(902,'吹风机（验收）')");
    const repo=createScheduleRepository(pool),service=createScheduleService({repository:repo});
    const create=(name,stage,productIds)=>repo.createStreamerWithLifecycle({name,stage,productIds,
      startDate:'2026-09-01',notes:'本地合成验收资料，不是真实员工',requestId:randomUUID()});
    const trial=await create('验收·试播主播','trialing',[901]);
    const part=await create('验收·兼职主播','part_time',[901,902]);
    const archived=await create('验收·已归档主播','part_time',[902]);
    await repo.transitionStreamerLifecycle(archived.streamer.id,{action:'end_cooperation',expectedRevision:1,
      requestId:randomUUID(),reason:'本地验收已结束合作',cooperationId:archived.cooperationPeriods[0].id,
      endDate:'2026-09-20',endType:'cooperation_ended'});
    const legacy=(await pool.query(`INSERT INTO schedule_streamers(name,room_ids,room_names,cooperation_status)
      SELECT '验收·旧资料待核实',ARRAY[1]::smallint[],jsonb_build_array(name),'trialing'
      FROM schedule_rooms WHERE slot_index=1 RETURNING id`)).rows[0];
    await migrate(pool);
    await pool.query('INSERT INTO schedule_streamer_products(streamer_id,product_id) VALUES($1,901)',[legacy.id]);
    const fact=async(date,start,end)=>{
      const context={room_id:1,room_name:'验收直播间',host_name:part.streamer.name,account_name:'验收账号',
        operator_name:'',start_minute:start,end_minute:end,schedule_notes:''};
      await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,host_name,
        account_name,start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
        VALUES($1,1,'验收直播间','验收直播间',$2,'验收账号',$3,$4,'recorded',TRUE,$5,'pending',$6::jsonb)`,
        [date,part.streamer.name,start,end,part.streamer.id,JSON.stringify(context)]);
    };
    await fact('2026-09-20',540,600);await fact('2026-09-20',720,810);await fact('2026-09-21',1380,1500);
    const token=randomBytes(32).toString('base64url'),expiresAt=Date.now()+2*60*60*1000;
    const unsupported=async()=>{throw Object.assign(new Error('本地验收不连接飞书或外部服务'),{status:501,expose:true});};
    const auth={startAuthorization:unsupported,finishAuthorization:unsupported,logout:async()=>{},
      async readSession(value){
        if(value!==token || Date.now()>=expiresAt)throw Object.assign(new Error('本地验收会话失效'),{status:401,code:'EMPLOYEE_SESSION_INVALID'});
        return {user:{id:'1001',name:'本地验收·合成身份'},expiresAt,validUntil:Math.min(expiresAt,Date.now()+240000)};
      }};
    const wrapper=express();let origin;
    wrapper.use((req,res,next)=>{
      if(req.get('Host')!==new URL(origin).host)return res.status(403).send('Local preview host only');
      next();
    });
    wrapper.get('/__preview/start',(req,res)=>{
      res.cookie('wb_employee_session',token,{httpOnly:true,sameSite:'strict',path:'/',expires:new Date(expiresAt)});
      res.set('Cache-Control','no-store').redirect('/streamers?scope=all');
    });
    // Unknown modules are never proxied to a running local/production application.
    wrapper.use('/api',(req,res,next)=>{
      if(/^\/(auth|schedules|events)(\/|$)/.test(req.path))return next();
      res.status(501).json({error:'本机验收只装配主播管理、生命周期与工作量；其他模块请在后续完整发布验收核对。'});
    });
    server=await new Promise(resolve=>{const s=wrapper.listen(0,'127.0.0.1',()=>resolve(s));});
    origin='http://127.0.0.1:'+server.address().port;
    const events=express.Router();events.get('/',(req,res)=>{res.type('text/event-stream');res.write(': local preview\n\n');req.on('close',()=>res.end());});
    wrapper.use(createApp({scheduleRouter:createSchedulesRouter({service,accountProductPeriodService:
      createAccountProductPeriodService({pool,repository:createAccountProductPeriodRepository(pool)})}),
      employeeAccess:createEmployeeAccess({service:auth,publicBaseUrl:origin,allowHttp:true}),
      employeeAuthRouter:createEmployeeAuthRouter({service:auth,publicBaseUrl:origin,allowHttp:true}),collaborationEventsRouter:events}));
    const headers={Cookie:'wb_employee_session='+token};
    assert.equal((await fetch(origin+'/api/schedules/streamers')).status,401);
    const me=await (await fetch(origin+'/api/auth/me',{headers})).json();
    assert.equal((await fetch(origin+'/api/schedules/streamers',{method:'POST',headers:{...headers,
      'Content-Type':'application/json','X-CSRF-Token':me.data.csrfToken,Origin:'https://wrong.example'},body:'{}'})).status,403);
    const result=await fetch(origin+'/api/schedules/streamers',{method:'POST',headers:{...headers,
      'Content-Type':'application/json','X-CSRF-Token':me.data.csrfToken,Origin:origin},
      body:JSON.stringify({name:'验收·新建成功样本',stage:'trialing',startDate:'2026-09-22',productIds:[902],requestId:randomUUID()})});
    assert.equal(result.status,201);
    const workload=await (await fetch(origin+'/api/schedules/streamers/'+part.streamer.id+'/workload?startDate=2026-09-01&endDate=2026-09-24',{headers})).json();
    assert.equal(workload.data.summary.broadcastDays,2);assert.equal(workload.data.summary.verifiedDurationMinutes,270);
    assert.equal(workload.data.summary.actualSheetCount,3);
    console.log('LOCAL PREVIEW READY '+origin+'/__preview/start');
    console.log('SYNTHETIC ONLY: trial='+trial.streamer.id+' partTime='+part.streamer.id+' archived='+archived.streamer.id+' legacy='+legacy.id);
    console.log('Checks passed: no-session401, wrong-Origin403, real-create201, 2 days / 270 minutes / 3 actual sheets.');
    console.log('Expires automatically in 2 hours; no production database or external provider connected.');
    await new Promise(resolve=>{
      timer=setTimeout(resolve,2*60*60*1000);
      process.once('SIGINT',resolve);process.once('SIGTERM',resolve);
    });
  } finally {
    clearTimeout(timer);server?.closeAllConnections();
    if(server)await new Promise(resolve=>server.close(resolve));
    await pool.end();
  }
}
if(require.main===module) {
  const run=process.env.POSTGRES_GATE_URL?preview():runLocalPostgresGate({verifyScript:'scripts/preview-streamer-lifecycle.js'});
  run.catch(error=>{console.error(error.stack||error.message);process.exitCode=1;});
}
