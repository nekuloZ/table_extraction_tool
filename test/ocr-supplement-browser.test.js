const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const puppeteer = require('puppeteer-core');

test('saved screenshot OCR executes actual React component, hook and HTTP transport', {timeout:120000}, async t => {
  const frontend=path.resolve(__dirname,'../frontend/dashboard');
  const esbuild=require(require.resolve('esbuild',{paths:[frontend]}));
  const bundle=await esbuild.build({stdin:{resolveDir:frontend,loader:'jsx',contents:`
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
    import {OcrSupplementFlow} from './src/sheets/OcrSupplementFlow';
    import {useSheetReview} from './src/sheets/useSheetReview';
    const root=createRoot(document.getElementById('root'));
    function Harness() {
      const [scope,setScope]=React.useState({apiBase:'/api/live-data-sheets',selectedSheet:{id:11,revision:3}});
      window.mount=next=>flushSync(()=>setScope(next));
      const flow=useSheetReview({...scope,refreshDay:async()=>{window.refreshes=(window.refreshes||0)+1}});
      window.flow=flow;
      return <OcrSupplementFlow scopeKey={scope.apiBase+'/'+scope.selectedSheet.id} savedSnapshot={{id:31}}
        disabled={flow.reviewLoading} fields={[{key:'a',label:'成交金额',acceptsInput:true},{key:'b',label:'退款金额',acceptsInput:true},{key:'roi',acceptsInput:false}]}
        metricValues={{a:{value:12},b:null}} onPrepareSaved={flow.prepareSavedOcr} onSubmit={flow.submitOcr} onRefresh={flow.refreshReview}/>;
    }
    window.unmount=()=>flushSync(()=>root.unmount());root.render(<Harness/>);
  `},bundle:true,write:false,outfile:'ocr.js',format:'iife',jsx:'automatic',alias:{'@':path.join(frontend,'src')},
    define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_API_BASE':'""','import.meta.env.VITE_DEMO_MODE':'false'}});
  const browser=await puppeteer.launch({executablePath:process.env.PROFILE_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
  const servers=[];
  const click=(page,text)=>page.evaluate(text=>{const el=[...document.querySelectorAll('button')].find(el=>el.textContent===text);if(!el)throw new Error(text+' missing');el.click()},text);
  async function fixture(options={}) {
    const rows=[], errors=[]; let created=false;
    const app=express();app.use(express.json());
    app.use(async(req,res)=>{
      if(!req.path.startsWith('/api/'))return res.type('html').send('<div id="root"></div>');
      if(req.path.endsWith('/image')) return res.type('png').send(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWv8AAAAASUVORK5CYII=','base64'));
      const row={path:req.path,method:req.method,body:req.body};rows.push(row);
      if(options.before) await options.before(row);
      if(req.path.endsWith('/ocr-previews'))return res.json({data:{id:71,snapshotId:31,basePatch:{a:{value:0,raw:'0'},foreign:999},sourceMetadata:{ocrRaw:'sample'}}});
      if(req.path.endsWith('/ocr-inputs')) {
        created=true;
        if(options.createFailure)return res.status(503).json({error:'write response unavailable'});
        return res.json({data:{inputVersionId:51}});
      }
      if(options.readFailure && created)return res.status(503).json({error:'review unavailable'});
      return res.json({data:{sheet:{id:Number(req.path.split('/')[3]),revision:3},source:req.path}});
    });
    const server=await new Promise(resolve=>{const server=app.listen(0,'127.0.0.1',()=>resolve(server))});servers.push(server);
    const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    for(const asset of bundle.outputFiles) if(asset.path.endsWith('.css'))await page.addStyleTag({content:asset.text});
    await page.addScriptTag({content:bundle.outputFiles.find(asset=>asset.path.endsWith('.js')).text});
    await page.waitForFunction(()=>window.flow?.review && !flow.reviewLoading);
    return {page,rows,errors};
  }
  const recognize=async(page,domain)=>{
    await page.evaluate(domain=>mount({apiBase:'/api/'+domain+'-data-sheets',selectedSheet:{id:11,revision:3}}),domain);
    await page.waitForFunction(()=>!flow.reviewLoading);
    await click(page,'识别这张截图');await page.waitForSelector('[data-ocr-field=a]');
  };
  try {
    for(const domain of ['live','qianchuan']) {
      await t.test(domain+': old compact form preserves zero, omits empty values, original ID, candidate only',async()=>{
        const {page,rows,errors}=await fixture();await recognize(page,domain);
        assert.deepEqual(rows.filter(row=>row.method==='POST'),[{path:'/api/'+domain+'-data-sheets/11/ocr-previews',method:'POST',body:{snapshotId:31}}]);
        assert.equal(await page.$$eval('input:checked',els=>els.length),0);
        assert.equal(await page.$$eval('[data-ocr-field]',els=>els.length),1);
        assert.equal(await page.$$eval('input[type=checkbox],.ocr-original,.ocr-values',els=>els.length),0);
        assert.equal(await page.$eval('[data-ocr-field=a] input',el=>el.value),'0');
        await page.focus('[data-ocr-field=a] input');await page.keyboard.down('Control');await page.keyboard.press('KeyA');await page.keyboard.up('Control');await page.keyboard.press('Backspace');
        await click(page,'确认保存修正');
        await page.waitForFunction(()=>document.body.textContent.includes('请至少填写一个有效字段'));
        assert.equal(rows.filter(row=>row.path.endsWith('/ocr-inputs')).length,0);
        await page.type('[data-ocr-field=a] input','0');
        await click(page,'确认保存修正');await page.waitForFunction(()=>document.body.textContent.includes('候选 #51 已创建'));
        assert.deepEqual(rows.filter(row=>row.path.endsWith('/ocr-inputs')).map(row=>row.body),[{previewId:71,basePatch:{a:{value:0,raw:'0'}},expectedRevision:3}]);
        assert.equal(rows.filter(row=>row.path.endsWith('/adopt')).length,0);
        assert.deepEqual(errors,[]);await page.close();
      });
      for(const failure of ['readFailure','createFailure'])await t.test(domain+': '+failure+' cannot repeat creation',async()=>{
        const {page,rows}=await fixture({[failure]:true});await recognize(page,domain);
        await click(page,'确认保存修正');
        await page.waitForFunction(()=>document.body.textContent.includes('候选 #51 已创建') || document.body.textContent.includes('提交结果待核对'));
        assert.equal(await page.$$eval('button',els=>els.filter(el=>el.textContent==='确认保存修正').length),0);
        await click(page,'刷新候选');await page.waitForFunction(()=>!flow.reviewLoading);
        assert.equal(rows.filter(row=>row.path.endsWith('/ocr-inputs')).length,1);
        assert.equal(await page.$eval('[data-ocr-field=a] input',el=>el.value),'0','failed read retains preview');
        await page.close();
      });
    }
    for(const destination of ['other-domain','return','unmount'])await t.test('late recognition retired on '+destination,async()=>{
      let release,reached;const gate=new Promise(r=>release=r),arrival=new Promise(r=>reached=r);
      const {page,rows,errors}=await fixture({before:row=>{if(row.path.endsWith('/ocr-previews')){reached();return gate}}});
      try {
        await click(page,'识别这张截图');await arrival;
        if(destination==='unmount')await page.evaluate(()=>unmount());
        else {
          await page.evaluate(()=>mount({apiBase:'/api/qianchuan-data-sheets',selectedSheet:{id:11,revision:3}}));
          if(destination==='return')await page.evaluate(()=>mount({apiBase:'/api/live-data-sheets',selectedSheet:{id:11,revision:3}}));
        }
        release();await page.waitForNetworkIdle();
        assert.equal(await page.$$eval('[data-ocr-field]',els=>els.length),0);
        assert.equal(rows.filter(row=>row.path.endsWith('/ocr-inputs')).length,0);
        assert.deepEqual(errors,[]);
      } finally {release();await page.close();}
    });
  } finally {await browser.close();for(const server of servers)await new Promise(resolve=>server.close(resolve));}
});
