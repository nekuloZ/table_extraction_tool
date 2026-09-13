const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const puppeteer = require('puppeteer-core');
const ROOT=path.resolve(__dirname,'..');
const OUTPUT=path.join(ROOT,'output/playwright/sheet-timeline-real'+(process.env.TIMELINE_PRODUCTION==='1'?'-production':''));
const PROD='http://159.75.92.235:27890';
async function main(){
 let vite,browser;
 const requests=[],errors=[],checks=[],blocked=[];
 try{
  let base=PROD;
  if(process.env.TIMELINE_PRODUCTION!=='1'){
   process.env.VITE_DEMO_MODE='';process.env.VITE_API_BASE='';
   process.chdir(path.join(ROOT,'frontend/dashboard'));
   const {createServer}=await import(pathToFileURL(path.join(process.cwd(),'node_modules/vite/dist/node/index.js')));
   vite=await createServer({root:process.cwd(),configFile:path.join(process.cwd(),'vite.config.js'),server:{host:'127.0.0.1',port:0,open:false},plugins:[{
    name:'timeline-real-readonly',configureServer(server){server.middlewares.use(async(req,res,next)=>{
     if(!req.url.startsWith('/api/'))return next();
     if(req.method!=='GET'){blocked.push(req.method+' '+req.url);res.statusCode=405;return res.end('Read only');}
     // SSE is not part of this layout gate. No live transport or writes in preview.
     if(req.url.split('?')[0]==='/api/events'){res.statusCode=204;return res.end();}
     if(!/^\/api\/(live-data-sheets|qianchuan-data-sheets|schedules|data-sheet-pending-messages)(\/|\?|$)/.test(req.url)){blocked.push(req.url);res.statusCode=405;return res.end('Route outside timeline gate');}
     try{const r=await fetch(PROD+req.url,{signal:AbortSignal.timeout(20000)});requests.push({path:req.url,status:r.status});res.statusCode=r.status;res.setHeader('Content-Type',r.headers.get('content-type')||'application/json');res.end(Buffer.from(await r.arrayBuffer()));}
     catch(e){res.statusCode=503;res.end(JSON.stringify({error:e.message}));}
    });}
   }]});await vite.listen();base='http://127.0.0.1:'+vite.httpServer.address().port;
  }
  if(process.argv.includes('--serve')){console.log('PREVIEW '+base+'/live-data?date=2026-09-13');return;}
  fs.mkdirSync(OUTPUT,{recursive:true});
  browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push('HTTP '+r.status()+' '+r.url());});
  await page.setCacheEnabled(false);
  await page.setRequestInterception(true);
  page.on('request',r=>{if(!['GET','HEAD'].includes(r.method())){blocked.push(r.method()+' '+r.url());return r.abort();}return r.continue();});
  for(const route of ['live-data','qianchuan-data'])for(const width of [1440,390]){
   const raw=await (await fetch(PROD+'/api/'+(route==='live-data'?'live-data-sheets':'qianchuan-data-sheets')+'?date=2026-09-13')).json();
   const sheets=raw.data.sheets.filter(s=>route!=='live-data'||s.status!=='not_started');
   const early=sheets.find(s=>s.startMinute===180&&s.endMinute===420);
   assert.ok(early,'real early sample exists');
   const start=Date.now();await page.setViewport({width,height:1000});
   const response=await page.goto(base+'/'+route+'?date=2026-09-13',{waitUntil:'networkidle2'});
   assert.equal(response.status(),200);
   const section='section[aria-label="'+(route==='live-data'?'账号直播链':'账号千川链')+'"]';
   await page.waitForSelector(section+' button[title*="03:00–07:00"]');
   const button=await page.$(section+' button[title*="03:00–07:00"]');
   assert.equal(await button.evaluate(e=>getComputedStyle(e).position),'absolute');
   const scroll=await page.$(section+' div[tabindex="0"]');
   await scroll.evaluate(e=>{e.scrollLeft=0;});
   await button.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest'}));
   await page.screenshot({path:path.join(OUTPUT,route+'-'+width+'-timeline.png'),fullPage:false});
   const hit=await button.evaluate(e=>{const r=e.getBoundingClientRect(),s=e.closest('section').getBoundingClientRect();return {x:(Math.max(r.left,s.left+160)+Math.min(r.right,s.right-2))/2,y:(r.top+r.bottom)/2};});
   await page.mouse.click(hit.x,hit.y);
   await page.waitForFunction(id=>new URL(location.href).searchParams.get('liveSheetId')===String(id),{timeout:10000},route==='live-data'?early.id:early.liveDataSheetId);
   assert.ok(await button.evaluate(e=>e.getAttribute('aria-pressed')==='true'),'selected real early sample');
   await page.screenshot({path:path.join(OUTPUT,route+'-'+width+'-detail.png'),fullPage:false});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no document overflow');
   const late=sheets.find(s=>s.endMinute>=1440&&s.endMinute>s.startMinute);
   assert.ok(late,'real midnight sample exists');
   const lateButton=await page.$(section+' button[title*="'+late.hostName+'"][title*="次日"]');
   assert.ok(lateButton,'midnight card renders');
   await lateButton.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'end'}));
   assert.equal(await lateButton.evaluate(e=>getComputedStyle(e).position),'absolute');
   await page.screenshot({path:path.join(OUTPUT,route+'-'+width+'-midnight.png')});
   // Use the actual date input to switch the existing page, not a reload.
   await page.$eval('input[type="date"]',e=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(e,'2026-09-14');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
   await page.waitForFunction(()=>new URL(location.href).searchParams.get('date')==='2026-09-14');
   await page.waitForSelector(section+' button[title*="03:00–07:00"]');
   checks.push({route,width,date:'2026-09-13',early:{id:early.id,account:early.accountName,start:early.startMinute,end:early.endMinute},crossDay:late?{id:late.id,start:late.startMinute,end:late.endMinute}:null,loadMs:Date.now()-start});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  fs.writeFileSync(path.join(OUTPUT,'verification.json'),JSON.stringify({capturedAt:new Date().toISOString(),base,checks,requests,errors,blocked},null,2));
  console.log(JSON.stringify({passed:true,base,checks,requests:requests.length,output:OUTPUT}));
 }catch(e){console.error(JSON.stringify({errors,blocked,requests}));throw e;}
 finally{await browser?.close();if(!process.argv.includes('--serve'))await vite?.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
