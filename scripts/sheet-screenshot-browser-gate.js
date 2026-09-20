// Local acceptance composition only. Never mounted by the production server.
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { createHash } = require('node:crypto');
const { createScheduleService } = require('../src/services/schedule-service');
const { createSchedulesRouter } = require('../src/routes/schedules');
const { createSheetPendingMessageService } = require('../src/services/sheet-pending-message-service');
const { createSheetPendingMessagesRouter } = require('../src/routes/sheet-pending-messages');
const { createCollaborationEventHub } = require('../src/realtime/collaboration-events');
const { createCollaborationEventsRouter } = require('../src/routes/collaboration-events');

function pageDependencies({ db, live, qianchuan }) {
  return {
    scheduleRouter: createSchedulesRouter({ service: createScheduleService({ repository: db.scheduleRepository }) }),
    sheetPendingMessagesRouter: createSheetPendingMessagesRouter({ service: createSheetPendingMessageService({
      inputVersionRepository: db.sheetInputVersionRepository,
      liveDataSheetRepository: db.liveDataSheetRepository,
      qianchuanDataSheetRepository: db.qianchuanDataSheetRepository,
      liveDataSheetService: live, qianchuanDataSheetService: qianchuan,
    }) }),
    collaborationEventsRouter: createCollaborationEventsRouter({ eventHub: createCollaborationEventHub() }),
  };
}

async function run({ app, pool, samples, report, save, output }) {
  const host = express();
  const writes = [], reads = [], errors = [];
  const originalSnapshots = new Map();
  let checks = Promise.resolve(), finish;
  const sheet = async domain => (await pool.query(
    `SELECT * FROM ${domain}_data_sheets WHERE id=900001`)).rows[0];
  const timeout = setTimeout(() => finish(new Error('BROWSER_GATE_TIMEOUT')), 30 * 60 * 1000);
  const done = new Promise((resolve, reject) => { finish = error => error ? reject(error) : resolve(); });
  host.post('/__gate/finish', (req, res) => { res.json({ finishing: true }); finish(); });
  host.use(async (req, res, next) => {
    if (req.method === 'GET') {
      const requestPath = req.path;
      res.on('finish', () => {
        if (requestPath.startsWith('/api/')) {
          reads.push({ path: requestPath, status: res.statusCode });
          save('browser-http.json', { writes, reads, errors });
        }
      });
      return next();
    }
    const match = req.path.match(/^\/api\/(live|qianchuan)-data-sheets\/900001\/(screenshot-backups|ocr-previews|ocr-inputs|input-candidates\/\d+\/adopt)$/);
    if (req.method !== 'POST' || !match) return res.status(403).json({ error: 'GATE_WRITE_OUT_OF_SCOPE' });
    const [, domain, step] = match;
    try {
      const before = await sheet(domain);
      let body;
      const json = res.json;
      res.json = function(data) { body = data; return json.call(this, data); };
      res.on('finish', () => {
        checks = checks.then(async () => {
          const after = await sheet(domain);
          const item = { domain, step, status: res.statusCode, data: body?.data };
          writes.push(item);
          assert.equal(res.statusCode, step === 'ocr-inputs' ? 202 : step.endsWith('/adopt') ? 200 : 201);
          if (step === 'screenshot-backups' || step === 'ocr-previews') assert.deepEqual(after, before);
          if (step === 'screenshot-backups') {
            const snapshot = (await pool.query('SELECT * FROM snapshots WHERE id=$1', [body.data.snapshot.id])).rows[0];
            assert.equal(snapshot.status, 'stored');
            originalSnapshots.set(domain, snapshot);
            assert.equal(report.ocrCalls, writes.filter(w => w.step === 'ocr-previews').length);
          }
          if (step === 'ocr-inputs') {
            assert.equal(after.current_version_id, before.current_version_id);
            assert.deepEqual(after.final_metrics, before.final_metrics);
            assert.equal(after.status, before.status);
          }
          save('browser-http.json', { writes, reads, errors });
        }).catch(error => { errors.push(error.message); save('browser-http.json', { writes, reads, errors }); });
      });
      next();
    } catch (error) { next(error); }
  });
  host.use(app);
  const server = await new Promise(resolve => { const listener = host.listen(0, '127.0.0.1', () => resolve(listener)); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  save('browser-server.json', { baseUrl, output, fields: samples.map(s => ({ domain: s.domain, keys: Object.keys(s.expected) })) });
  console.log(JSON.stringify({ browserGateReady: true, baseUrl, output }));
  try {
    await done; await checks;
    assert.deepEqual(errors, []);
    assert.equal(writes.length, 8);
    assert.equal(report.logicalUploads, 2); assert.equal(report.ocrCalls, 2);
    assert.deepEqual(reads.filter(read => read.status >= 400), []);
    const metricValue = metric => metric && typeof metric === 'object' ? metric.value : metric;
    for (const sample of samples) {
      const { domain } = sample;
      const operations = writes.filter(w => w.domain === domain);
      assert.equal(operations.length, 4);
      assert.deepEqual(operations.slice(0, 3).map(w => w.step), ['screenshot-backups', 'ocr-previews', 'ocr-inputs']);
      assert.ok(operations[3].step.endsWith('/adopt'));
      const snapshot = originalSnapshots.get(domain);
      assert.ok(snapshot);
      assert.deepEqual((await pool.query('SELECT * FROM snapshots WHERE id=$1', [snapshot.id])).rows[0], snapshot);
      const image = await request(app).get(`/api/snapshots/${snapshot.id}/image`);
      assert.equal(image.status, 200);
      assert.equal(createHash('sha256').update(image.body).digest('hex'), sample.hash);
      const current = await sheet(domain);
      const version = (await pool.query('SELECT * FROM sheet_metric_versions WHERE id=$1', [current.current_version_id])).rows[0];
      assert.equal(Number(version.input_version_id), operations[2].data.inputVersionId);
      const review = await request(app).get(`/api/${domain}-data-sheets/900001/review`);
      assert.equal(review.status, 200);
      assert.equal(review.body.data.currentVersion.id, Number(current.current_version_id));
      for (const [key, expected] of Object.entries(sample.expected)) {
        assert.equal(metricValue(version.base_metrics[key]), expected, `SQL base ${domain}:${key}`);
        assert.equal(metricValue(version.calculated_metrics[key]), expected, `SQL calculated ${domain}:${key}`);
        assert.equal(metricValue(review.body.data.sheet.calculatedMetrics[key]), expected, `HTTP review ${domain}:${key}`);
      }
      if (domain === 'qianchuan') assert.equal(version.base_metrics.qianchuanAvgStayDuration.raw, '55秒');
      assert.notEqual(current.status, 'completed');
      // Reload reads the day summary; opening history performs its one lazy metadata read.
      // Do not require duplicate history requests merely to prove refresh persistence.
      assert.ok(reads.filter(r => r.path === `/api/${domain}-data-sheets`).length >= 2);
      assert.ok(reads.some(r => r.path === `/api/${domain}-data-sheets/900001/screenshot-backups`));
      assert.ok(reads.some(r => r.path === `/api/snapshots/${snapshot.id}/image`));
      save(`${domain}-browser-final-sql.json`, { sheet: current, version, review: review.body.data, snapshot });
      report.results.push({ domain, fields: Object.keys(sample.expected).length, browserWrites: 4,
        snapshotId: Number(snapshot.id), metricVersionId: Number(version.id), qualityPassed: true, candidateAndAdoption: 'passed' });
    }
  } finally {
    clearTimeout(timeout);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
module.exports = { pageDependencies, run };
