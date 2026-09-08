const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

// Actual drawer DOM, CSS, render and event handlers; synthetic runtime only.
const source = fs.readFileSync(path.join(__dirname, '../extensions/qianchuan-material-capture/content-script.js'), 'utf8');
function extract(name) {
  const start = source.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name);
  const rest = source.slice(start + 1);
  const end = rest.search(/\n(?:async )?function /);
  return source.slice(start, end < 0 ? source.length : start + 1 + end);
}
const functions = ['ensureLiveDashboardDrawer', 'renderLiveDashboardBinding', 'unbindLiveDashboardSource', 'reconnectLiveDashboardBinding'].map(extract).join('\n');
const setup = `
var BROWSER_EXTENSION_VERSION = 'local-test';
var liveDashboardDrawer = null, liveDashboardSourceDraft = {};
var testSource = {id:'connection:42', connectionId:42, accountId:41, sourceType:'compass', accountName:'测试账号', bindingStatus:'bound', sessionContainerId:'original-session', sessionContainer:{label:'原账号会话'}};
var liveDashboardBindingState = {sources:[testSource],selectedSourceId:testSource.id,error:'',rebindRequiredSourceId:''};
var calls = [], failRequest = false, openedConfig = null;
function selectedLiveDashboardDataSource(){return liveDashboardBindingState.sources[0];}
function liveDashboardPageSourceType(){return 'qianchuan';}
function liveDashboardRebindConnectionId(){return null;}
function isCurrentLiveDashboardConnection(){return false;}
function isSelectedLiveDashboardPageConnected(){return false;}
function liveDashboardCurrentBrowserSessionMeta(){return '当前浏览器会话：识别异常';}
function liveDashboardSourceTypeLabel(){return '抖音罗盘';}
function liveDashboardSourceLabel(s){return s.accountName;}
function liveDashboardConnectionMeta(){return '平台 + 全局账号 · 连接 #42';}
function liveDashboardConnectionState(s){return {label:s.bindingStatus==='unbound'?'未绑定':'已绑定',tone:'bound'};}
function renderLiveDashboardConnectionList(){liveDashboardDrawer.refs.connectionList.textContent='抖音罗盘 · 测试账号';}
function renderLiveDashboardAutoUpload(){}
function renderLiveDashboardSchedule(){}
function renderLiveDashboardSourceConfig(){}
function scheduleLiveDashboardBindingWizardPoll(){}
function stopLiveDashboardBindingWizardPoll(){}
function setLiveDashboardAutoUploadRefresh(){}
function openLiveDashboardSourceConfig(input){openedConfig=input;}
async function loadLiveDashboardBinding(){renderLiveDashboardBinding();}
async function sendRuntimeMessage(input){
  calls.push(input);
  if(failRequest) throw new Error('连接归属已变化，请刷新后重试');
  const updated={...selectedLiveDashboardDataSource(),bindingStatus:'unbound',sessionContainerId:''};
  return {data:{source:updated,sources:[updated]}};
}
`;

(async () => {
  const browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless:true});
  try {
    for (const [name,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
      const page = await browser.newPage();
      page.on('pageerror', error => console.error('Page error:', error.message));
      await page.setViewport({width,height});
      await page.setContent('<html><body style="background:#f5f4ef"><h2>插件手动解绑 · 隔离验证</h2></body></html>');
      await page.addScriptTag({content:setup+'\n'+functions+'\nensureLiveDashboardDrawer();liveDashboardDrawer.setOpen(true);renderLiveDashboardBinding();'});
      const button = await page.evaluateHandle(() => liveDashboardDrawer.refs.drawerUnbind);
      // Wait for the real drawer slide-in transition, then check viewport containment.
      await page.waitForFunction(() => {
        const panel = document.getElementById('jarvis-live-dashboard-drawer').shadowRoot.querySelector('#liveDashboardDrawerPanel');
        return panel.getBoundingClientRect().right <= innerWidth && getComputedStyle(panel).transform === 'matrix(1, 0, 0, 1, 0, 0)';
      });
      const box = await button.asElement().boundingBox();
      assert.ok(box && box.width>0 && box.x>=0 && box.y>=0 && box.x+box.width<=width && box.y+box.height<=height, name+' unbind visible');
      await page.screenshot({path:path.join(__dirname,'../output/manual-unbind-'+name+'.png')});
      page.once('dialog', dialog=>dialog.dismiss());
      await button.asElement().click();
      assert.equal(await page.evaluate(()=>calls.length),0);
      await page.evaluate(()=>{liveDashboardBindingState.error='浏览器识别失败';renderLiveDashboardBinding();});
      assert.equal(await page.evaluate(()=>liveDashboardDrawer.refs.drawerUnbind.hidden),false);
      await page.evaluate(()=>{failRequest=true;});
      page.once('dialog', dialog=>dialog.accept());
      await button.asElement().click();
      await page.waitForFunction(()=>!liveDashboardDrawer.refs.drawerUnbind.disabled && liveDashboardDrawer.refs.sync.textContent.includes('归属已变化'));
      assert.equal(await page.evaluate(()=>selectedLiveDashboardDataSource().bindingStatus),'bound');
      await page.evaluate(()=>{failRequest=false;liveDashboardBindingState.error='';});
      page.once('dialog', dialog=>dialog.accept());
      await button.asElement().click();
      await page.waitForFunction(()=>selectedLiveDashboardDataSource().bindingStatus==='unbound');
      assert.equal(await page.evaluate(()=>liveDashboardDrawer.refs.drawerUnbind.hidden),true);
      assert.deepEqual(await page.evaluate(()=>calls[1]), {type:'BROWSER_SESSION_CONNECTION_UNBIND',payload:{sourceId:'connection:42'}});
      await page.evaluate(()=>reconnectLiveDashboardBinding());
      assert.deepEqual(await page.evaluate(()=>openedConfig),{rebindConnectionId:42});
      await page.screenshot({path:path.join(__dirname,'../output/manual-unbind-'+name+'-unbound.png')});
      await page.close();
      console.log(name+': visible outside original session, recognition error recovery, cancel, failure, success and explicit rebind passed');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
