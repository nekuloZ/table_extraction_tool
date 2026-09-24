const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const puppeteer = require('puppeteer-core');

test('both sheet details connect history to the original review entry', () => {
  for (const domain of ['live-data', 'qianchuan-data']) {
    const source = fs.readFileSync(path.join(__dirname, '../frontend/dashboard/src', domain, 'components/SheetDetail.jsx'), 'utf8');
    assert.match(source, /ocrEntryRef=\{ocrEntryRef\}/);
    assert.match(source, /ocrEntryRef\.current\?\.openSaved\(snapshot\)/);
  }
  const backup = fs.readFileSync(path.join(__dirname, '../frontend/dashboard/src/sheets/ScreenshotBackupPanel.jsx'), 'utf8');
  assert.doesNotMatch(backup, /import.*OcrSupplementFlow|setOcrSnapshot/);
});

test('history and upload share one real OCR workspace', {timeout:120000}, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', {paths:[frontend]}));
  const bundle = await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
    import {ScreenshotBackupPanel} from './src/sheets/ScreenshotBackupPanel';
    import {FallbackCorrectionPanel} from './src/sheets/FallbackCorrectionPanel';
    import {useSheetReview} from './src/sheets/useSheetReview';
    const root=createRoot(document.getElementById('root'));
    function Harness() {
      const [scope,setScope]=React.useState({domain:'live',id:11});
      window.mount=next=>flushSync(()=>setScope(next));
      const apiBase='/api/'+scope.domain+'-data-sheets';
      const sheet={id:scope.id,revision:3,businessDate:'2026-09-21',accountName:'测试账号',hostName:'测试主播'};
      const flow=useSheetReview({apiBase,selectedSheet:sheet,refreshDay:async()=>{}});
      window.flow=flow;
      const ocrEntryRef=React.useRef(null);
      const queue={items:[],summaryFor:()=>({state:'known',count:2}),enqueue:()=>[],refresh:async()=>{}};
      return <main><section id="source">
        <FallbackCorrectionPanel key={apiBase+'/'+scope.id} variant="source" sheetId={scope.id} ocrEntryRef={ocrEntryRef}
          disabled={flow.reviewLoading} fields={[{key:'a',label:'成交金额',acceptsInput:true}]}
          onPrepareOcr={flow.prepareOcr} onPrepareSavedOcr={flow.prepareSavedOcr}
          onSubmitOcr={flow.submitOcr} onRefreshOcr={flow.refreshReview} metricValues={{a:12}} />
        </section><ScreenshotBackupPanel key={apiBase+'/'+scope.id} apiBase={apiBase} sheet={sheet} queue={queue}
          ocr={{disabled:flow.reviewLoading,onSelect:snapshot=>ocrEntryRef.current?.openSaved(snapshot),
            onPrepareSaved:flow.prepareSavedOcr,fields:[{key:'a',label:'成交金额',acceptsInput:true}]}}/></main>;
    }
    root.render(<React.StrictMode><Harness/></React.StrictMode>);
  `},bundle:true,write:false,outfile:'entry.js',format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
  define:{'process.env.NODE_ENV':'"development"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'}});
  const rows=[]; let hold=null, fail=false, writeFail=false;
  const app=express(); app.use(express.json()); app.use(multer().single('image'));
  app.use(async(req,res)=>{
    if(!req.path.startsWith('/api/'))return res.type('html').send('<div id="root"></div>');
    if(req.path.endsWith('/image'))return res.type('png').send(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII=','base64'));
    rows.push({path:req.path,method:req.method,body:req.body,file:Boolean(req.file)});
    if(req.path.endsWith('/screenshot-backups'))return res.json({data:{snapshots:[31,32].map(id=>({id,originalFilename:'原图'+id+'.png',status:'stored'})),nextBeforeId:null}});
    if(req.path.endsWith('/ocr-previews')){
      const id=req.body.snapshotId || 33;
      if(hold)await hold;
      if(fail)return res.status(503).json({error:'OCR unavailable'});
      return res.json({data:{id:70+id,snapshotId:id,basePatch:{a:{value:id}}}});
    }
    if(req.path.endsWith('/ocr-inputs')){
      if(writeFail)return res.status(503).json({error:'write response unknown'});
      return res.json({data:{inputVersionId:51}});
    }
    return res.json({data:{sheet:{id:Number(req.path.split('/')[3]),revision:3}}});
  });
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
  const click=(page,text)=>page.evaluate(text=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text);if(!b)throw new Error(text+' missing');b.click()},text);
  const posts=()=>rows.filter(r=>r.method==='POST');
  const open=async(domain='live')=>{
    const page=await browser.newPage(); page.setDefaultTimeout(7000);
    await page.goto('http://127.0.0.1:'+server.address().port);
    for(const asset of bundle.outputFiles)if(asset.path.endsWith('.css'))await page.addStyleTag({content:asset.text});
    await page.addScriptTag({content:bundle.outputFiles.find(a=>a.path.endsWith('.js')).text});
    await page.waitForFunction(()=>window.flow?.review && !flow.reviewLoading);
    if(domain!=='live'){await page.evaluate(domain=>mount({domain,id:11}),domain);await page.waitForFunction(()=>flow.review && !flow.reviewLoading);}
    await click(page,'查看历史截图');await page.waitForSelector('[data-backup-history] li');
    return page;
  };
  const historyClick=(page,index=0)=>page.$$eval('[data-backup-history] li', (els,index)=>[...els[index].querySelectorAll('button')].find(b=>b.textContent.includes('OCR 补数据')).click(),index);
  try {
    for(const domain of ['live','qianchuan'])await t.test(domain+': one click, one preview, same original workspace, candidate only',async()=>{
      rows.length=0;const page=await open(domain);
      await historyClick(page);
      await page.waitForSelector('#source [data-ocr-field=a]');
      assert.equal(await page.$$eval('[data-ocr-supplement]',els=>els.length),1);
      assert.equal(await page.$$eval('[data-backup-history] [data-ocr-supplement]',els=>els.length),0);
      assert.deepEqual(posts().map(r=>({path:r.path,body:r.body,file:r.file})),[{path:'/api/'+domain+'-data-sheets/11/ocr-previews',body:{snapshotId:31},file:false}]);
      await historyClick(page);await page.waitForNetworkIdle();assert.equal(posts().length,1,'same selected image does not re-recognize');
      assert.equal(await page.$$eval('[data-ocr-supplement] input[type=checkbox],.ocr-original,.ocr-values',els=>els.length),0);
      await click(page,'确认保存修正');
      await page.waitForFunction(()=>document.body.textContent.includes('候选 #51 已创建'));
      assert.equal(posts().filter(r=>r.path.endsWith('/adopt')).length,0);
      await page.close();
    });
    await t.test('replacement cancel preserves draft; accept replaces in the same workspace',async()=>{
      rows.length=0;const page=await open();await historyClick(page);await page.waitForSelector('[data-ocr-field=a]');
      await page.focus('[data-ocr-field=a] input');await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');await page.keyboard.type('45');
      page.once('dialog',dialog=>dialog.dismiss());await historyClick(page,1);
      assert.equal(posts().length,1);assert.equal(await page.$eval('[data-ocr-field=a] input',el=>el.value),'45');
      page.once('dialog',dialog=>dialog.accept());await historyClick(page,1);
      await page.waitForFunction(()=>document.querySelector('[data-ocr-field=a] input[inputmode]')?.value==='32');
      assert.equal(posts().length,2);assert.equal(await page.$$eval('input:checked',els=>els.length),0);
      await page.close();
    });
    await t.test('busy selection cannot replace; late result cannot cross sheet',async()=>{
      rows.length=0;let release;hold=new Promise(resolve=>release=resolve);const page=await open();
      try {
        await historyClick(page);await page.waitForFunction(()=>document.body.textContent.includes('正在识别'));
        await historyClick(page,1);assert.equal(posts().length,1);
        await page.evaluate(()=>mount({domain:'qianchuan',id:12}));
        release();hold=null;await page.waitForNetworkIdle();
        assert.equal(await page.$$eval('[data-ocr-field]',els=>els.length),0);
      }finally{release();hold=null;await page.close();}
    });
    await t.test('failure offers retry without another upload',async()=>{
      rows.length=0;fail=true;const page=await open();
      try{
        await historyClick(page);await page.waitForFunction(()=>document.body.textContent.includes('OCR unavailable'));
        fail=false;await click(page,'识别这张截图');await page.waitForSelector('[data-ocr-field=a]');
        assert.equal(posts().length,2);assert.ok(posts().every(r=>!r.file&&r.body.snapshotId===31));
      }finally{fail=false;await page.close();}
    });
    await t.test('upload entry remains usable; unknown submission cannot be replaced or replayed',async()=>{
      rows.length=0;const page=await open();
      await page.evaluate(()=>[...document.querySelectorAll('#source button')].find(b=>b.textContent.startsWith('OCR 辅助')).click());
      await page.waitForSelector('input[aria-label="选择 OCR 截图"]');
      await page.evaluate(()=>{
        const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII='),c=>c.charCodeAt(0));
        const data=new DataTransfer();data.items.add(new File([png],'上传原图.png',{type:'image/png'}));
        const input=document.querySelector('input[aria-label="选择 OCR 截图"]');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await page.waitForSelector('[data-ocr-field=a]');
      assert.equal(posts()[0].file,true);
      writeFail=true;await click(page,'确认保存修正');
      await page.waitForFunction(()=>document.body.textContent.includes('提交结果待核对'));
      await historyClick(page);assert.equal(posts().length,2);
      assert.equal(await page.$$eval('[data-ocr-supplement]',els=>els.length),1);
      await click(page,'刷新候选');await page.waitForFunction(()=>!flow.reviewLoading);
      assert.equal(await page.$$eval('button',els=>els.filter(el=>el.textContent==='确认保存修正').length),0,'read success never unlocks replay of the uncertain preview');
      page.once('dialog',dialog=>dialog.accept());await historyClick(page);
      await page.waitForFunction(()=>document.querySelector('[data-ocr-field=a] input[inputmode]')?.value==='31');
      assert.equal(posts().filter(r=>r.path.endsWith('/ocr-inputs')).length,1);
      assert.equal(posts().filter(r=>r.path.endsWith('/ocr-previews')).length,2);
      writeFail=false;await page.close();
    });
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
