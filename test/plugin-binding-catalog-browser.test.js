const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const request = require('supertest');
const {createCatalogPlugin} = require('../scripts/verify-plugin-binding-catalog');
const {createApp} = require('../src/app');
const {createBrowserSessionContainersRouter} = require('../src/routes/browser-session-containers');
const {createBrowserSessionContainerService} = require('../src/services/browser-session-container-service');
const {hashBrowserSessionCredential} = require('../src/domain/browser-session-device');
const extension = path.resolve(__dirname, '../extensions/qianchuan-material-capture');
const scripts = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8')).content_scripts.at(-1).js;
const version = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8')).version;

// Platform DOM, Chrome transport and account storage are fixtures. Actual content script,
// background dispatcher, Native client, HTTP route and authentication service run unchanged.
for (const [sourceType, url] of [
  ['compass', 'https://compass.jinritemai.com/screen/live/talent'],
  ['qianchuan', 'https://qianchuan.jinritemai.com/board-next'],
]) {
  test(sourceType + ' first binding uses authenticated catalog; employee delete unavailable, unbind retained', async () => {
    const device = {id:'catalog-device', status:'authorized', credential_hash:hashBrowserSessionCredential('catalog-proof')};
    const service = createBrowserSessionContainerService({repository:{
      getDevice:async id=>id===device.id?device:null, touchDevice:async()=>{},
      listBindingCatalog:async()=>[{account_id:7,display_name:'水泵小号',room_id:1,room_name:'水泵一组'}],
    }});
    const app = createApp({browserSessionContainerRouter:createBrowserSessionContainersRouter({service})});
    const plugin = createCatalogPlugin(async (route, options) => {
      assert.equal(route, '/api/browser-sessions/binding-catalog');
      const response = await request(app).post(route).send(JSON.parse(options.body));
      return {status:response.status,body:response.body};
    });
    const browser = await puppeteer.launch({
      executablePath:process.env.PROFILE_TEST_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless:true, args:['--no-sandbox'],
    });
    try {
      for (const width of [1280,390]) {
        device.status='authorized';
        let sources=[];
        const page = await browser.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.setViewport({width,height:900});
        await page.setRequestInterception(true);
        page.on('request',req=>req.respond({status:200,contentType:'text/html',body:'<!doctype html><html><head><title>平台测试页</title></head><body></body></html>'}));
        await page.exposeFunction('fixtureMessage', async message=>{
          if(message.type==='EXECUTOR_STATUS') return plugin.dispatch(message);
          if(message.type==='LIVE_DASHBOARD_SOURCES_GET') return {ok:true,data:sources};
          if(message.type==='LIVE_DASHBOARD_SCHEDULES_GET') return {ok:true,data:[]};
          if(message.type==='BROWSER_SESSION_LAUNCHER_STATUS') return {ok:true,data:{available:true,context:{},containers:[]}};
          return {ok:true,data:{}};
        });
        await page.goto(url);
        await page.evaluate(version=>{
          const local={};
          const listeners=new Set();
          window.fixtureDispatch=message=>new Promise(resolve=>{
            for(const listener of listeners) listener(message,{},resolve);
          });
          window.chrome={runtime:{
            id:'binding-catalog-fixture',getManifest:()=>({version}),
            onMessage:{addListener:listener=>listeners.add(listener),removeListener:listener=>listeners.delete(listener)},
            sendMessage(message,callback){window.fixtureMessage(message).then(callback);}
          },storage:{local:{
            get:async()=>({...local}),set:async data=>Object.assign(local,data),
            remove:async key=>{delete local[key];}
          }}};
        },version);
        for(const file of scripts) await page.addScriptTag({path:path.join(extension,file)});
        await page.waitForFunction(()=>document.querySelector('#jarvis-live-dashboard-drawer')?.shadowRoot);
        const opened=await page.evaluate(()=>window.fixtureDispatch({type:'LIVE_DASHBOARD_DRAWER_OPEN'}));
        assert.equal(opened.ok,true);
        await page.evaluate(()=>{
          const root=document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot;
          root.querySelector('#liveDashboardDrawerAddSource').click();
          const select=root.querySelector('#liveDashboardSourceAccount');
          select.value='7'; select.dispatchEvent(new Event('change',{bubbles:true}));
        });
        const selected=await page.evaluate(()=>{
          const root=document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot;
          const select=root.querySelector('#liveDashboardSourceAccount');
          return {value:select.value,text:select.selectedOptions[0]?.textContent,
            room:root.querySelector('#liveDashboardSourceAccountScopeName').textContent,
            panelWidth:root.querySelector('#liveDashboardDrawerPanel').getBoundingClientRect().width};
        });
        assert.equal(selected.value,'7'); assert.equal(selected.text,'水泵小号');
        assert.equal(selected.room,'水泵一组');
        assert.ok(selected.panelWidth<=width+1, JSON.stringify({ panelWidth: selected.panelWidth, width }));
        // Existing bound connection supplied as a UI fixture; no binding/deletion writes.
        sources=[{
          id:'connection:7',connectionId:7,sourceType,accountId:7,
          accountName:'水泵小号',roomName:'水泵一组',bindingStatus:'bound',
          sessionContainerId:'fixture-session',sessionContainer:{label:'测试会话'},
        }];
        assert.equal((await page.evaluate(()=>window.fixtureDispatch({type:'LIVE_DASHBOARD_DRAWER_OPEN'}))).ok,true);
        await page.evaluate(()=>document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot.querySelector('#liveDashboardDrawerEditSource').click());
        const controls=await page.evaluate(()=>{
          const root=document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot;
          const del=root.querySelector('#liveDashboardSourceDelete');
          const unbind=root.querySelector('#liveDashboardSourceUnbind');
          return {deleteDisabled:del.disabled,deleteHidden:del.hidden,deleteText:del.textContent,unbindHidden:unbind.hidden};
        });
        assert.equal(controls.deleteDisabled,true); assert.equal(controls.deleteHidden,false);
        assert.match(controls.deleteText,/工作台/); assert.equal(controls.unbindHidden,false);
        await page.waitForFunction(()=>{
          const panel=document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot.querySelector('#liveDashboardDrawerPanel');
          const bounds=panel.getBoundingClientRect();
          return bounds.left>=0 && bounds.right<=innerWidth+1;
        });
        if(process.env.BINDING_CATALOG_SCREENSHOTS) {
          fs.mkdirSync(process.env.BINDING_CATALOG_SCREENSHOTS,{recursive:true});
          await page.screenshot({path:path.join(process.env.BINDING_CATALOG_SCREENSHOTS,sourceType+'-'+width+'.png')});
        }
        device.status='revoked';
        await page.evaluate(()=>window.fixtureDispatch({type:'LIVE_DASHBOARD_DRAWER_OPEN'}));
        const failure=await page.evaluate(()=>document.querySelector('#jarvis-live-dashboard-drawer').shadowRoot.querySelector('#liveDashboardDrawerSync').textContent);
        assert.match(failure,/授权|撤销|重新/);
        assert.deepEqual(errors,[]);
        await page.close();
      }
      assert.ok(plugin.calls.length>=4);
      assert.ok(plugin.calls.every(call=>call.path==='/api/browser-sessions/binding-catalog'&&call.method==='POST'));
    } finally {await browser.close();}
  });
}
