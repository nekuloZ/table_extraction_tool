const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

// Real React hook + API client. Only HTTP responses and the parent refresh callback
// are controlled; internal candidate/adoption steps are not replaced with stubs.
test('sheet review candidate workflow in real React', { timeout: 90000 }, async t => {
  const frontend = path.resolve(__dirname, '../frontend/dashboard');
  const esbuild = require(require.resolve('esbuild', { paths: [frontend] }));
  const bundle = await esbuild.build({
    stdin: { resolveDir: frontend, loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {flushSync} from 'react-dom';
      import {useSheetReview} from './src/sheets/useSheetReview.js';
      const root = createRoot(document.getElementById('root'));
      window.refreshCount = 0;
      const refreshDay = async () => { window.refreshCount++; if (window.failRefresh) throw new Error('refresh failed'); };
      function Harness(props) {
        const flow = useSheetReview({...props, refreshDay});
        window.flow = flow;
        const submit = kind => { window.outcome = null; window.pending = flow[kind](window.payload)
          .then(data => window.outcome = {data}, error => window.outcome = {error:error.message,code:error.code,status:error.status}); };
        return <><button id="ocr" onClick={() => submit('submitOcr')}>OCR</button>
          <button id="manual" onClick={() => submit('submitManual')}>Manual</button>
          <div id="selection">{props.apiBase}:{props.selectedSheet?.id}</div>
          <div id="review">{flow.review?.sheet?.id}</div>
          <div id="conflict">{flow.revisionConflict?.message}</div></>;
      }
      window.mount = props => flushSync(() => root.render(<Harness {...props}/>));
      window.unmount = () => flushSync(() => root.unmount());
    ` },
    alias: { '@': path.join(frontend, 'src') }, bundle: true, write: false, format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_API_BASE': '""' },
  });
  const executablePath = process.env.PROFILE_TEST_BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(fs.existsSync);
  assert.ok(executablePath, 'A browser is required');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-sandbox'] });
  async function fixture(apiBase, options = {}) {
    const page = await browser.newPage();
    const requests = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', async request => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return request.respond({ status: 200, contentType: 'text/html', body: '<div id="root"></div>' });
      const row = { method: request.method(), path: url.pathname, body: request.postData() ? JSON.parse(request.postData()) : null };
      requests.push(row);
      if (options.beforeRespond) await options.beforeRespond(row);
      let status = 200;
      let body = { data: { sheet: { id: Number(url.pathname.split('/')[3]), revision: 3 }, source: row.path } };
      if (/\/(ocr|manual)-inputs$/.test(row.path)) {
        body = { data: options.candidate || { inputVersionId: 51, sheet: { revision: 4 }, revision: 99 } };
        if (options.failure === 'candidate') { status = 409; body = { error: 'candidate conflict', code: 'SHEET_REVISION_CONFLICT' }; }
      } else if (row.path.endsWith('/adopt')) {
        body = { data: { adopted: true, inputVersionId: 51 } };
        if (options.failure === 'adopt') { status = 409; body = { error: 'adopt conflict', code: 'SHEET_REVISION_CONFLICT' }; }
      }
      if (options.reviewFailure?.(row) || (options.failure === 'review' && row.method === 'GET' && requests.some(item => item.path.endsWith('/adopt')))) {
        status = 503; body = { error: 'review unavailable' };
      }
      await request.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('https://sheet-review.invalid/');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(({ apiBase, failRefresh }) => {
      window.failRefresh = failRefresh;
      window.payload = { previewId: 'preview-1', basePatch: { metric: 0 }, reason: 'manual reason' };
      mount({ apiBase, selectedSheet: { id: 11, revision: 3 } });
    }, { apiBase, failRefresh: options.failure === 'refresh' });
    await page.waitForFunction(() => document.getElementById('review').textContent === '11');
    return { page, requests, errors };
  }
  async function submit(page, kind) {
    await page.click(`#${kind}`);
    await page.waitForFunction(() => window.outcome !== null);
    return page.evaluate(() => window.outcome);
  }
  const writes = requests => requests.filter(row => row.method === 'POST');
  try {
    for (const domain of ['live', 'qianchuan']) for (const kind of ['manual']) {
      const apiBase = `/api/${domain}-data-sheets`;
      await t.test(`${domain}/${kind}: payload, latest revision, adoption and refresh`, async () => {
        const { page, requests, errors } = await fixture(apiBase);
        try {
          assert.deepEqual(await submit(page, kind), { data: { adopted: true, inputVersionId: 51 } });
          assert.deepEqual(writes(requests), [
            { method: 'POST', path: `${apiBase}/11/${kind}-inputs`, body: kind === 'ocr'
              ? { previewId: 'preview-1', basePatch: { metric: 0 }, expectedRevision: 3 }
              : { basePatch: { metric: 0 }, reason: 'manual reason', expectedRevision: 3 } },
            { method: 'POST', path: `${apiBase}/11/input-candidates/51/adopt`, body: { expectedRevision: 4 } },
          ]);
          assert.equal(await page.evaluate(() => refreshCount), 1);
          assert.ok(requests.filter(row => row.method === 'GET').length >= 2);
          assert.deepEqual(errors, []);
        } finally { await page.close(); }
      });
      for (const failure of ['candidate', 'adopt', 'refresh', 'review']) await t.test(`${domain}/${kind}: ${failure} failure never replays writes`, async () => {
        const { page, requests } = await fixture(apiBase, { failure });
        try {
          const outcome = await submit(page, kind);
          assert.equal(outcome.error, { candidate: 'candidate conflict', adopt: 'adopt conflict', refresh: 'refresh failed', review: 'review unavailable' }[failure]);
          assert.equal(writes(requests).length, failure === 'candidate' ? 1 : 2);
          if (['candidate', 'adopt'].includes(failure)) {
            assert.equal(outcome.code, 'SHEET_REVISION_CONFLICT');
            await page.waitForFunction(() => document.getElementById('conflict').textContent.includes('conflict'));
          }
          assert.ok(requests.filter(row => row.method === 'GET').length >= 2);
        } finally { await page.close(); }
      });
    }
    for (const [candidate, revision] of [[{inputVersionId:51,revision:5},5], [{inputVersionId:51},3], [{inputVersionId:51,sheet:{revision:0}},3]]) {
      await t.test(`revision selection ${JSON.stringify(candidate)}`, async () => {
        const { page, requests } = await fixture('/api/live-data-sheets', { candidate });
        try { await submit(page, 'manual'); assert.equal(writes(requests)[1].body.expectedRevision, revision); }
        finally { await page.close(); }
      });
    }
    for (const inputVersionId of [undefined, 0, -1, 1.5, 'invalid']) await t.test(`invalid candidate ${inputVersionId} is not adopted`, async () => {
      const { page, requests } = await fixture('/api/qianchuan-data-sheets', { candidate: { inputVersionId } });
      try { await submit(page, 'manual'); assert.equal(writes(requests).length, 1); assert.equal(await page.evaluate(() => refreshCount), 0); }
      finally { await page.close(); }
    });
    await t.test('late candidate retains original write target after domain and sheet switch', async () => {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      let arrived;
      const reached = new Promise(resolve => { arrived = resolve; });
      const { page, requests } = await fixture('/api/live-data-sheets', { beforeRespond: row => {
        if (!row.path.endsWith('/manual-inputs')) return;
        arrived();
        return gate;
      } });
      try {
        await page.click('#manual'); await reached;
        await page.evaluate(() => mount({ apiBase: '/api/qianchuan-data-sheets', selectedSheet: { id: 22, revision: 8 } }));
        await page.waitForFunction(() => document.getElementById('review').textContent === '22');
        release();
        await page.waitForFunction(() => window.outcome !== null);
        assert.deepEqual(writes(requests).map(row => row.path), ['/api/live-data-sheets/11/manual-inputs', '/api/live-data-sheets/11/input-candidates/51/adopt']);
        assert.equal(await page.$eval('#review', el => el.textContent), '22', 'old mutation refresh must not overwrite new selection');
      } finally { release(); await page.close(); }
    });
    for (const stage of ['candidate', 'adopt']) for (const failure of [undefined, stage]) {
      for (const destination of ['same-domain', 'same-id-other-domain', 'return', 'unmount']) {
        await t.test(`late ${stage}/${failure || 'success'} after ${destination}`, async () => {
          let release, arrived;
          const gate = new Promise(resolve => { release = resolve; });
          const reached = new Promise(resolve => { arrived = resolve; });
          const { page, requests, errors } = await fixture('/api/live-data-sheets', { failure, beforeRespond: row => {
            if (!row.path.endsWith(stage === 'candidate' ? '/manual-inputs' : '/adopt')) return;
            arrived(); return gate;
          } });
          try {
            await page.click('#manual'); await reached;
            if (destination === 'unmount') await page.evaluate(() => unmount());
            else {
              const apiBase = destination === 'same-id-other-domain' ? '/api/qianchuan-data-sheets' : '/api/live-data-sheets';
              const id = destination === 'same-id-other-domain' ? 11 : 22;
              await page.evaluate(({ apiBase, id }) => mount({ apiBase, selectedSheet: { id, revision: 8 } }), { apiBase, id });
              await page.waitForFunction(source => flow.review?.source === source && !flow.reviewLoading, {}, `${apiBase}/${id}/review`);
              if (destination === 'return') {
                await page.evaluate(() => mount({ apiBase: '/api/live-data-sheets', selectedSheet: { id: 11, revision: 8 } }));
                await page.waitForFunction(() => flow.review?.sheet?.id === 11 && !flow.reviewLoading);
              }
            }
            const readCount = requests.filter(row => row.method === 'GET').length;
            const reviewBefore = await page.evaluate(() => flow.review);
            release(); await page.evaluate(() => pending);
            assert.equal(requests.filter(row => row.method === 'GET').length, readCount, 'retired mutation must not start a new read');
            assert.equal(await page.evaluate(() => refreshCount), 0);
            if (destination !== 'unmount') {
              assert.deepEqual(await page.evaluate(() => flow.review), reviewBefore);
              assert.deepEqual(await page.evaluate(() => [flow.reviewError, flow.revisionConflict, flow.reviewLoading]), [null, null, false]);
            }
            assert.equal(writes(requests).length, failure === 'candidate' ? 1 : 2);
            assert.ok(writes(requests).every(row => row.path.startsWith('/api/live-data-sheets/11/')));
            assert.equal(await page.evaluate(() => outcome.error || null), failure ? `${failure} conflict` : null);
            assert.deepEqual(errors, []);
          } finally { release(); await page.close(); }
        });
      }
    }
    for (const fail of [false, true]) await t.test(`in-flight review ${fail ? 'failure' : 'success'} cannot change next selection`, async () => {
      let release, arrived, delay = false;
      const gate = new Promise(resolve => { release = resolve; });
      const reached = new Promise(resolve => { arrived = resolve; });
      const options = { reviewFailure: row => fail && delay && row.path === '/api/live-data-sheets/11/review', beforeRespond: row => {
        if (!delay || row.path !== '/api/live-data-sheets/11/review') return;
        arrived(); return gate;
      } };
      const { page, requests } = await fixture('/api/live-data-sheets', options);
      try {
        delay = true;
        await page.evaluate(() => { window.readPending = flow.refreshReview().catch(error => error.message); });
        await reached;
        await page.evaluate(() => mount({ apiBase: '/api/live-data-sheets', selectedSheet: { id: 22, revision: 3 } }));
        await page.waitForFunction(() => flow.review?.sheet?.id === 22 && !flow.reviewLoading);
        release();
        const result = await page.evaluate(() => readPending);
        assert.equal(result, fail ? 'review unavailable' : null);
        assert.equal(await page.evaluate(() => flow.review?.sheet?.id), 22);
        assert.deepEqual(await page.evaluate(() => [flow.reviewError, flow.revisionConflict, flow.reviewLoading]), [null, null, false]);
      } finally { release(); await page.close(); }
    });
    await t.test('same selection revision change still refreshes the originating candidate', async () => {
      let release, arrived;
      const gate = new Promise(resolve => { release = resolve; });
      const reached = new Promise(resolve => { arrived = resolve; });
      const { page, requests } = await fixture('/api/live-data-sheets', { candidate: { inputVersionId: 51 }, beforeRespond: row => {
        if (!row.path.endsWith('/ocr-inputs')) return;
        arrived(); return gate;
      } });
      try {
        await page.click('#ocr'); await reached;
        await page.evaluate(() => mount({ apiBase: '/api/live-data-sheets', selectedSheet: { id: 11, revision: 8 } }));
        await page.waitForFunction(() => !flow.reviewLoading);
        release(); await page.evaluate(() => pending);
        assert.equal(await page.evaluate(() => refreshCount), 1);
        assert.equal(writes(requests).length, 1, 'OCR only creates a candidate');
        assert.equal(writes(requests)[0].body.expectedRevision, 3, 'revision belongs to original submission');
        assert.equal(await page.evaluate(() => flow.review.sheet.id), 11);
      } finally { release(); await page.close(); }
    });
    for (const domain of ['live', 'qianchuan']) {
      for (const failure of [undefined, 'candidate', 'refresh', 'read-after-create']) {
        await t.test(`${domain}/ocr: creates only once; ${failure || 'explicit adoption'} is separate`, async () => {
          let created = false;
          const { page, requests } = await fixture(`/api/${domain}-data-sheets`, { failure,
            beforeRespond: row => { if (row.path.endsWith('/ocr-inputs')) created = true; },
            reviewFailure: row => failure === 'read-after-create' && created && row.method === 'GET',
          });
          try {
            const result = await submit(page, 'ocr');
            assert.equal(writes(requests).length, 1);
            assert.deepEqual(writes(requests)[0].body, { previewId: 'preview-1', basePatch: { metric: 0 }, expectedRevision: 3 });
            if (failure === 'candidate') {
              assert.equal(result.code, 'SHEET_REVISION_CONFLICT');
            } else {
              assert.equal(result.data.inputVersionId, 51);
              assert.equal(result.data.candidateCreated, true);
              if (failure) assert.ok(result.data.refreshError, 'created candidate is not reported as a failed write');
              else {
                await page.evaluate(() => { mount({ apiBase: flow.review.source.split('/11/')[0], selectedSheet: { id: 11, revision: 8 } }); });
                await page.evaluate(() => flow.adoptCandidate(51));
                assert.equal(writes(requests).length, 2);
                assert.ok(writes(requests)[1].path.endsWith('/51/adopt'));
                assert.equal(writes(requests)[1].body.expectedRevision, 8, 'explicit adoption uses current selection revision');
              }
            }
          } finally { await page.close(); }
        });
      }
    }
    for (const destination of ['other', 'return', 'unmount']) await t.test(`late OCR candidate after ${destination} cannot refresh or adopt`, async () => {
      let release, arrived;
      const gate = new Promise(resolve => { release = resolve; });
      const reached = new Promise(resolve => { arrived = resolve; });
      const { page, requests } = await fixture('/api/live-data-sheets', { beforeRespond: row => {
        if (row.path.endsWith('/ocr-inputs')) { arrived(); return gate; }
      } });
      try {
        await page.click('#ocr'); await reached;
        if (destination === 'unmount') await page.evaluate(() => unmount());
        else {
          await page.evaluate(() => mount({ apiBase: '/api/qianchuan-data-sheets', selectedSheet: { id: 11, revision: 8 } }));
          await page.waitForFunction(() => flow.review?.source.includes('qianchuan'));
          if (destination === 'return') {
            await page.evaluate(() => mount({ apiBase: '/api/live-data-sheets', selectedSheet: { id: 11, revision: 8 } }));
            await page.waitForFunction(() => flow.review?.source.includes('live-data'));
          }
        }
        const reads = requests.filter(r => r.method === 'GET').length;
        release(); await page.evaluate(() => pending);
        assert.equal(writes(requests).length, 1);
        assert.equal(requests.filter(r => r.method === 'GET').length, reads);
        assert.equal(await page.evaluate(() => refreshCount), 0);
      } finally { release(); await page.close(); }
    });
    await t.test('newer read of the same selection wins over an older failure', async () => {
      let release, arrived, count = 0, started = false;
      const gate = new Promise(resolve => { release = resolve; });
      const reached = new Promise(resolve => { arrived = resolve; });
      const { page } = await fixture('/api/live-data-sheets', {
        reviewFailure: row => row.delayed === true,
        beforeRespond: row => {
          if (!started || row.method !== 'GET' || ++count !== 1) return;
          row.delayed = true;
          arrived(); return gate;
        },
      });
      try {
        started = true;
        await page.evaluate(() => { window.oldRead = flow.refreshReview().catch(error => error.message); });
        await reached;
        await page.evaluate(() => flow.refreshReview());
        release(); assert.equal(await page.evaluate(() => oldRead), 'review unavailable');
        assert.equal(await page.evaluate(() => flow.review.sheet.id), 11);
        assert.deepEqual(await page.evaluate(() => [flow.reviewError, flow.reviewLoading]), [null, false]);
      } finally { release(); await page.close(); }
    });
  } finally { await browser.close(); }
});
