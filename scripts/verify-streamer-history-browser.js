const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const {randomUUID} = require('node:crypto');

// One actual management-page journey for controlled fixtures and the real PostgreSQL gate.
async function verifyHistoryBrowser({app, createAppForOrigin, prepare, read, mutate, token = 'h'.repeat(43), outputPrefix = 'history-ui'}) {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', {paths: [frontend]}));
  const bundle = await esbuild.build({stdin: {resolveDir: frontend, loader: 'jsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {BrowserRouter} from 'react-router-dom'; import {StreamersView} from './src/views/StreamersView';
    createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><StreamersView/></BrowserRouter></React.StrictMode>);
  `}, bundle: true, write: false, outfile: 'history-gate.js', format: 'iife', jsx: 'automatic',
    alias: {'@': path.join(frontend, 'src')}, define: {'process.env.NODE_ENV': '"development"', 'import.meta.env.VITE_API_BASE': '""', 'import.meta.env.VITE_DEMO_MODE': 'false'}});
  const css = fs.readdirSync(path.join(frontend, 'dist/assets')).filter(file => file.endsWith('.css'))
    .map(file => fs.readFileSync(path.join(frontend, 'dist/assets', file), 'utf8')).join('\n');
  const wrapper = express(), posts = [];
  let lose = false, failRead = false;
  wrapper.get('/test.js', (req,res) => res.type('js').send(bundle.outputFiles.find(file => file.path.endsWith('.js')).text));
  wrapper.get('/test.css', (req,res) => res.type('css').send(css));
  wrapper.get('/streamers', (req,res) => res.send('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="workbench-employee-auth" content="enabled"><link rel="stylesheet" href="/test.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>'));
  wrapper.get('/api/events', (req,res) => {res.set('Content-Type','text/event-stream');res.write(': ready\n\n');req.on('close',()=>res.end());});
  wrapper.use((req,res,next) => {
    if (failRead && /^\/api\/schedules\/streamers\/\d+$/.test(req.path) && req.method === 'GET') {
      failRead = false; return res.status(503).json({error: 'Gate最新历程读取失败'});
    }
    if (req.method === 'POST' && req.path.endsWith('/lifecycle')) {
      const json = res.json.bind(res);
      res.json = body => {
        posts.push({body: structuredClone(req.body), status: res.statusCode});
        // Response loss is after the actual service/SQL commits, never a mocked internal success.
        if (lose && res.statusCode === 200) {lose = false; res.status(503); return json({error: 'Gate更正提交后响应丢失'});}
        return json(body);
      };
    }
    next();
  });
  const server = await new Promise(resolve => {const s=wrapper.listen(0,'127.0.0.1',()=>resolve(s));});
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    // Build the real auth layer with this listening origin; never forge browser headers.
    wrapper.use(createAppForOrigin ? await createAppForOrigin(baseUrl) : app);
    browser = await puppeteer.launch({executablePath: process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless:true,args:['--no-sandbox','--disable-gpu']});
    for (const width of [1440,390,320]) {
      const archived = width !== 1440;
      const id = await prepare(archived), before = await read(id);
      const parent = before.cooperationPeriods[0], [first,second] = before.stagePeriods;
      posts.length=0;lose=false;failRead=false;
      const page = await browser.newPage(), errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('dialog',dialog=>dialog.type()==='beforeunload'?dialog.accept():dialog.dismiss());
      await page.setViewport({width,height:1000,deviceScaleFactor:width===320?2:1});
      await page.setCookie({url:baseUrl,name:'wb_employee_session',value:token});
      try {
        await page.goto(baseUrl+'/streamers?scope=all&edit=1&selected='+id);
        await visible(page,'更正合作历史');await click(page,'更正合作历史');
        await page.waitForSelector('[aria-label="要更正的合作段"]');
        assert.equal(await page.$eval('[aria-label="要更正的合作段"]',el=>el.value),'','target is explicit');
        await value(page,'要更正的合作段',String(parent.id));
        await page.waitForSelector('[aria-label="合作段 开始日"]');
        await value(page,'阶段 #'+first.id+' 结束日','2026-09-09');
        await value(page,'生命周期操作原因','核对试播与兼职分界');
        await acknowledge(page);await click(page,'确认历史更正');
        await page.waitForFunction(()=>!!document.querySelector('[data-lifecycle-editor] [role="alert"]'));
        assert.equal(posts.length,1);assert.equal(posts[0].status,409,'single-sided gap is rejected by actual domain');
        assert.equal((await read(id)).streamer.revision,before.streamer.revision);
        assert.equal(await page.$eval('[aria-label="阶段 #'+second.id+' 开始日"]',el=>el.value),'2026-09-11','adjacent boundary not guessed');
        await value(page,'阶段 #'+second.id+' 开始日','2026-09-10');
        assert.equal(await disabled(page,'确认历史更正'),true,'change invalidates acknowledgment');
        await mutate(id);
        await acknowledge(page);await click(page,'确认历史更正');
        await page.waitForFunction(()=>!!document.querySelector('[data-lifecycle-editor] [role="alert"]'));
        assert.equal(posts.at(-1).status,409);
        assert.equal(posts.at(-1).body.expectedRevision,before.streamer.revision);
        const newRevision=(await read(id)).streamer.revision;
        failRead=true;await click(page,'读取最新并逐项核对');await visible(page,'Gate最新历程读取失败');
        assert.equal(await page.$eval('[aria-label="阶段 #'+first.id+' 结束日"]',el=>el.value),'2026-09-09');
        await click(page,'读取最新并逐项核对');await visible(page,'最新版本 '+newRevision+' · 逐项核对');
        assert.equal(await disabled(page,'采用核对结果'),true);
        await ariaClick(page,'stage:'+first.id+':endDate 保留我的修改');
        await ariaClick(page,'stage:'+second.id+':startDate 保留我的修改');
        await click(page,'采用核对结果');await visible(page,'草稿基准版本 '+newRevision);
        assert.equal(await page.$eval('[aria-label="阶段 #'+first.id+' 合作阶段"]',el=>el.value),'full_time','unmodified concurrent stage retained');
        await acknowledge(page);
        await page.$eval('[data-history-diff]',el=>el.scrollIntoView({block:'center'}));
        if(width===320)await page.evaluate(()=>document.documentElement.classList.add('dark'));
        await page.screenshot({path:path.resolve('.runtime/'+outputPrefix+'-'+width+'.png'),fullPage:true});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no viewport overflow');
        assert.equal(await page.$eval('[data-history-correction]',el=>el.scrollWidth<=el.clientWidth+1),true,'history controls fit their container');
        lose=true;await click(page,'确认历史更正');await visible(page,'Gate更正提交后响应丢失');
        const saved=await read(id), original=posts.at(-1).body, count=posts.length;
        assert.equal(saved.streamer.revision,newRevision+1);
        assert.equal(saved.streamer.isActive,!archived);
        assert.equal(saved.stagePeriods[0].endDate,'2026-09-09');assert.equal(saved.stagePeriods[1].startDate,'2026-09-10');
        assert.equal(saved.stagePeriods[0].stage,'full_time');
        assert.equal(original.cooperationChanges,undefined);
        assert.deepEqual(original.stageChanges.map(row=>row.stagePeriodId),[first.id,second.id].sort((a,b)=>a-b));
        await page.reload();await visible(page,'核对原生命周期请求');
        assert.equal(posts.length,count,'restore never auto-posts');
        assert.equal(await page.$('[aria-label="合作段 开始日"]'),null,'pending UI shows immutable patch, not fabricated baseline');
        await visible(page,'恢复后不推测原值');
        await click(page,'核对原生命周期请求');
        await page.waitForFunction(()=>!document.querySelector('[data-lifecycle-editor]'));
        assert.deepEqual(posts.at(-1).body,original);
        assert.deepEqual(await read(id),saved,'replay cannot write a second history operation');
        await click(page,'更正合作历史');await page.waitForSelector('[aria-label="要更正的合作段"]');
        await value(page,'要更正的合作段',String(parent.id));await visible(page,'草稿基准版本 '+saved.streamer.revision);
        assert.equal(await page.$eval('[aria-label="阶段 #'+first.id+' 结束日"]',el=>el.value),'2026-09-09');
        assert.deepEqual(errors,[]);
      } finally {await page.close();}
    }
  } finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
}

async function verifyStreamerHistoryBrowser(pool,scenario) {
  const {createApp}=require('../src/app');
  const {createSchedulesRouter}=require('../src/routes/schedules');
  const {createScheduleService}=require('../src/services/schedule-service');
  const {createScheduleRepository}=require('../src/db/repositories/schedule-repository');
  const {createEmployeeAccess}=require('../src/middleware/employee-access');
  const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');
  const {createAccountProductPeriodService}=require('../src/services/account-product-period-service');
  const {createAccountProductPeriodRepository}=require('../src/db/repositories/account-product-period-repository');
  const repo=createScheduleRepository(pool),service=createScheduleService({repository:repo}),token='h'.repeat(43);
  const unused=async()=>{throw new Error('External identity provider is outside this gate');};
  const auth={startAuthorization:unused,finishAuthorization:unused,logout:unused,
    async readSession(){return {user:{id:'1001',name:'Gate人事'},expiresAt:Date.now()+600000,validUntil:Date.now()+240000};}};
  const createAppForOrigin=async publicBaseUrl=>{
    const app=createApp({scheduleRouter:createSchedulesRouter({service,accountProductPeriodService:
      createAccountProductPeriodService({pool,repository:createAccountProductPeriodRepository(pool)})}),
      employeeAccess:createEmployeeAccess({publicBaseUrl,allowHttp:true,service:auth}),
      employeeAuthRouter:createEmployeeAuthRouter({publicBaseUrl,allowHttp:true,service:auth})});
    const request=require('supertest'),cookie='wb_employee_session='+token;
    const products=await request(app).get('/api/schedules/operating-products').set('Cookie',cookie).expect(200);
    assert.ok(Array.isArray(products.body.data) && products.body.data.some(row=>Number(row.id)===901));
    const me=await request(app).get('/api/auth/me').set('Cookie',cookie).expect(200);
    const rejected=await request(app).post('/api/schedules/streamers/1/lifecycle')
      .set('Cookie',cookie).set('X-CSRF-Token',me.body.data.csrfToken).set('Origin','https://wrong-origin.example')
      .send({}).expect(403);
    assert.equal(rejected.body.code,'EMPLOYEE_CSRF_REJECTED','wrong Origin remains rejected with a valid CSRF token');
    return app;
  };
  const read=id=>service.getStreamerLifecycleDetail(id);
  const run=(id,revision,input)=>repo.transitionStreamerLifecycle(id,{expectedRevision:revision,requestId:randomUUID(),reason:'Gate初始化',...input});
  await scenario('T4 history UI real React -> HTTP -> PG: active/archive, gap, revision review and lost receipt replay',async()=>{
    await verifyHistoryBrowser({createAppForOrigin,read,token,outputPrefix:'history-pg',prepare:async archived=>{
      let saved=await repo.createStreamerWithLifecycle({name:'Gate历史页面'+randomUUID().slice(0,8),stage:'trialing',
        startDate:'2026-09-01',productIds:[901],requestId:randomUUID()});
      const id=saved.streamer.id,cooperationId=saved.cooperationPeriods[0].id;
      saved=await run(id,1,{action:'change_stage',cooperationId,stage:'part_time',effectiveDate:'2026-09-11'});
      if(archived)await run(id,2,{action:'end_cooperation',cooperationId,endDate:'2026-09-20',endType:'cooperation_ended'});
      return id;
    },mutate:async id=>{
      const detail=await read(id);
      await run(id,detail.streamer.revision,{action:'correct_history',cooperationId:detail.cooperationPeriods[0].id,
        stageChanges:[{stagePeriodId:detail.stagePeriods[0].id,changes:{stage:'full_time'}}]});
    }});
    const audits=(await pool.query("SELECT actor,request_payload FROM schedule_streamer_lifecycle_operations WHERE reason='核对试播与兼职分界'")).rows;
    assert.equal(audits.length,3);assert.ok(audits.every(row=>row.actor.id==='1001' && row.request_payload.action==='correct_history'));
  });
}

async function click(page,label){await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(el=>el.textContent.trim()===label&&!el.disabled),{},label);
  assert.equal(await page.evaluate(label=>{const el=[...document.querySelectorAll('button')].find(el=>el.textContent.trim()===label&&!el.disabled);if(!el)return false;el.click();return true;},label),true);}
async function visible(page,text){await page.waitForFunction(text=>document.body.textContent.includes(text),{timeout:15000},text);}
async function value(page,label,value){await page.evaluate(({label,value})=>{const el=document.querySelector('[aria-label="'+label+'"]');
  const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));},{label,value});}
async function disabled(page,label){return page.evaluate(label=>[...document.querySelectorAll('button')].find(el=>el.textContent.trim()===label)?.disabled,label);}
async function ariaClick(page,label){await page.$eval('[aria-label="'+label+'"]',el=>el.click());}
async function acknowledge(page){await page.waitForFunction(()=>!document.querySelector('[aria-label="已核对历史更正前后值"]')?.disabled);
  await page.$eval('[aria-label="已核对历史更正前后值"]',el=>{if(!el.checked)el.click();});}
module.exports={verifyHistoryBrowser,verifyStreamerHistoryBrowser};
