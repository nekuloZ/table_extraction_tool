// Explicit opt-in only. No production database; two supplied images; no auto-deletion.
process.env.TZ = 'Asia/Shanghai';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { Readable } = require('node:stream');
const request = require('supertest');
const sharp = require('sharp');
const { Pool } = require('pg');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { seedHistoricalSnapshotsFixture } = require('./verify-wave-0-postgres-gate');
const { migrate } = require('../src/db/migrate');
const { createDatabase } = require('../src/db');
const { createR2Storage } = require('../src/storage/r2');
const { createTencentOcr } = require('../src/ocr/tencent');
const { createSnapshotService } = require('../src/services/snapshot-service');
const { createSheetInputVersioningService } = require('../src/services/sheet-input-versioning');
const { createLiveDataSheetService } = require('../src/services/live-data-sheet-service');
const { createQianchuanDataSheetService } = require('../src/services/qianchuan-data-sheet-service');
const { createLiveDataSheetsRouter } = require('../src/routes/live-data-sheets');
const { createQianchuanDataSheetsRouter } = require('../src/routes/qianchuan-data-sheets');
const { createSnapshotsRouter } = require('../src/routes/snapshots');
const { createApp } = require('../src/app');
const { LIVE_METRIC_REGISTRY } = require('../src/domain/live-metric-registry');
const { QIANCHUAN_METRIC_REGISTRY } = require('../src/domain/qianchuan-metric-registry');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const value = metric => metric && typeof metric === 'object' ? metric.value : metric;
const samples = [
  { domain: 'live', env: 'SHEET_LIVE_SAMPLE', registry: LIVE_METRIC_REGISTRY,
    expected: { liveRevenue: 6792, dealPeople: 20, dealItems: 24, qianchuanSpend: 1082.49,
      refundAmount: 276, exposureCount: 94800, cumulativeViewers: 16000, onlineViewers: 20 },
    approximate: ['exposureCount', 'cumulativeViewers'] },
  { domain: 'qianchuan', env: 'SHEET_QIANCHUAN_SAMPLE', registry: QIANCHUAN_METRIC_REGISTRY,
    expected: { qianchuanSpend: 1081.62, qianchuanGmv: 6922, qianchuanNetRevenue: 6646,
      qianchuanTotalPaidAmount: 6792, qianchuanNetPaidAmount: 6516,
      qianchuanTotalDealOrders: 24, qianchuanNetDealOrders: 22,
      qianchuanRefundOrders1h: 2, qianchuanRefundAmount1h: 276, qianchuanLiveRefundAmount: 276,
      qianchuanCouponAmount: 50, qianchuanPlatformSubsidy: 80, qianchuanPreSaleEstimate: 0,
      qianchuanExposureCount: 95005, qianchuanViewers: 16078, qianchuanOnlineViewers: 25,
      qianchuanAvgStayDuration: 55, qianchuanNewFans: 91, qianchuanComments: 213,
      qianchuanProductExposure: 89903, qianchuanProductClicks: 1416, qianchuanShares: 23, qianchuanTips: 0 }, approximate: [] },
];

function loadExternalConfig() {
  const keys = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET',
    'R2_ENCRYPTION_KEY', 'TENCENT_SECRET_ID', 'TENCENT_SECRET_KEY', 'TENCENT_REGION'];
  const code = `import json\nfrom pathlib import Path\nallowed = ${JSON.stringify(keys)}\nvalues = {}\nfor line in Path('/opt/table-extraction-shared/.env').read_text().splitlines():\n    s = line.strip()\n    if not s or s.startswith('#') or '=' not in s: continue\n    key, val = s.split('=', 1)\n    key = key.strip()\n    if key in allowed: values[key] = val.strip().strip(chr(34)).strip(chr(39))\nassert all(values.get(k) for k in allowed)\nprint(json.dumps(values))\n`;
  try {
    return JSON.parse(execFileSync(process.env.SHEET_GATE_SSH, ['-i', process.env.SHEET_GATE_SSH_KEY,
      '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
      'ubuntu@159.75.92.235', 'sudo -n python3 -'],
    { input: code, encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['pipe', 'pipe', 'pipe'] }));
  } catch { throw new Error('GATE_EXTERNAL_CONFIG_UNAVAILABLE'); }
}

async function main() {
  const mode = process.env.SHEET_REAL_ACCEPTANCE || 'controlled';
  assert.ok(['controlled', 'external', 'replay'].includes(mode));
  const browserAcceptance = process.env.SHEET_BROWSER_ACCEPTANCE === '1';
  if (browserAcceptance) assert.equal(mode, 'replay', 'Browser gate must not read credentials or call external providers');
  const connectionString = assertGateConnectionString(process.env.POSTGRES_GATE_URL);
  const runId = randomUUID();
  const prefix = `acceptance/sheet-screenshot-backup/${runId}`;
  const output = path.resolve('artifacts', `real-samples-${mode}-${runId}`);
  fs.mkdirSync(output, { recursive: true });
  const report = { runId, mode, prefix, startedAt: new Date().toISOString(), productionDatabase: false,
    logicalUploads: 0, ocrCalls: 0, downloads: 0, objects: [], results: [] };
  const save = (name, data) => fs.writeFileSync(path.join(output, name), JSON.stringify(data, null, 2) + '\n');
  const checkpoint = () => save('report.json', report);
  console.log(JSON.stringify({ gate: 'sheet-real-samples', mode, output, prefix }));
  // Do not let upstream SDK errors print request credentials or signed addresses.
  console.error = error => console.log(JSON.stringify({ appError: String(error?.code || 'INTERNAL_ERROR'), status: error?.status || 500 }));
  const pool = new Pool({ connectionString, max: 8, statement_timeout: 10000 });
  let stage = 'preflight';
  try {
    for (const sample of samples) {
      assert.ok(process.env[sample.env], `Missing ${sample.env}`);
      sample.bytes = fs.readFileSync(process.env[sample.env]);
      sample.hash = sha256(sample.bytes);
      const meta = await sharp(sample.bytes).metadata();
      assert.equal(meta.format, 'png'); assert.ok(sample.bytes.length < 8 * 1024 * 1024);
      sample.dimensions = { width: meta.width, height: meta.height };
    }
    stage = 'isolated-fixtures';
    await seedHistoricalSnapshotsFixture(pool); await migrate(pool);
    await pool.query("INSERT INTO schedule_rooms(slot_index,name) VALUES(1,'G6 isolated sample') ON CONFLICT(slot_index) DO NOTHING");
    await pool.query(`INSERT INTO live_data_sheets(id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status,has_actual_input)
      VALUES(900001,'2026-09-20',1,'G6 isolated','G6 isolated','G6 test','explicit test owner',600,660,'needs_review',true)`);
    await pool.query(`INSERT INTO qianchuan_data_sheets(id,live_data_sheet_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status)
      VALUES(900001,900001,'2026-09-20',1,'G6 isolated','G6 isolated','G6 test','explicit test owner',600,660,'needs_review')`);
    await migrate(pool);
    stage = 'external-config';
    const env = mode === 'external' ? loadExternalConfig() : {};
    const objects = new Map();
    const storage = createR2Storage(mode === 'external' ? { prefix,
      endpoint: env.R2_ENDPOINT, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucket: env.R2_BUCKET, encryptionKey: env.R2_ENCRYPTION_KEY,
    } : { bucket: 'isolated-gate', encryptionKey: randomBytes(32).toString('base64'), prefix },
    mode === 'external' ? {} : { client: {
      async putObject(bucket, key, bytes) { objects.set(key, Buffer.from(bytes)); },
      async getObject(bucket, key) { assert.ok(objects.has(key)); return Readable.from([objects.get(key)]); },
    } });
    const boundedStorage = { ...storage,
      async uploadBuffer(input) {
        assert.ok(report.logicalUploads < 2, 'GATE_UPLOAD_BUDGET_EXCEEDED');
        report.logicalUploads++; checkpoint();
        const uploaded = await storage.uploadBuffer(input);
        report.objects.push(uploaded); checkpoint(); return uploaded;
      },
      async downloadBuffer(key) {
        assert.ok(String(key).startsWith(prefix + '/'), 'GATE_FOREIGN_OBJECT_REJECTED');
        report.downloads++; checkpoint(); return storage.downloadBuffer(key);
      },
    };
    const externalOcr = mode === 'external' ? createTencentOcr({ secretId: env.TENCENT_SECRET_ID,
      secretKey: env.TENCENT_SECRET_KEY, region: env.TENCENT_REGION, maxAttempts: 1 }) : null;
    const used = new Set();
    const ocr = { async recognize(bytes) {
      const hash = sha256(bytes), sample = samples.find(item => item.hash === hash);
      assert.ok(sample && !used.has(hash), 'GATE_OCR_SAMPLE_OR_BUDGET_REJECTED');
      used.add(hash); report.ocrCalls++; checkpoint();
      let response;
      if (mode === 'external') response = await externalOcr.recognize(bytes);
      else if (mode === 'replay') {
        const cached = JSON.parse(fs.readFileSync(path.join(process.env.SHEET_OCR_REPLAY_DIR, `${sample.domain}-ocr.json`), 'utf8'));
        assert.equal(cached.sha256, hash); response = cached.response;
      } else {
        const detect = (text, y) => ({ DetectedText: text, Confidence: 100,
          Polygon: [{ X: 100, Y: y }, { X: 270, Y: y }, { X: 270, Y: y + 20 }, { X: 100, Y: y + 20 }] });
        response = { requestId: 'controlled-not-real', raw: {}, detections: [
          detect(sample.domain === 'live' ? '成交件数' : '整体成交订单数', 20), detect('24', 55)] };
      }
      save(`${sample.domain}-ocr.json`, { sha256: hash, response }); return response;
    } };
    const db = createDatabase({ pool });
    const snapshots = createSnapshotService({ repository: db.repository, storage: boundedStorage, ocr });
    const versioning = createSheetInputVersioningService({ repository: db.sheetInputVersionRepository,
      registries: { live: LIVE_METRIC_REGISTRY, qianchuan: QIANCHUAN_METRIC_REGISTRY }, tokenSecret: randomBytes(32).toString('hex') });
    const shared = { pool, scheduleRepository: db.scheduleRepository, snapshotService: snapshots,
      versionRepository: db.sheetMetricVersionRepository, inputVersionRepository: db.sheetInputVersionRepository,
      ocrPreviewRepository: db.sheetOcrPreviewRepository, inputVersioningService: versioning, storage: boundedStorage };
    const qianchuan = createQianchuanDataSheetService({ ...shared, repository: db.qianchuanDataSheetRepository,
      liveDataSheetRepository: db.liveDataSheetRepository, dashboardCaptureRepository: db.qianchuanDashboardCaptureRepository });
    const live = createLiveDataSheetService({ ...shared, repository: db.liveDataSheetRepository,
      actualSegmentRepository: db.liveActualSegmentRepository, qianchuanDataSheetService: qianchuan });
    const config = { trustProxy: false, maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 100 };
    const browserGate = browserAcceptance
      ? require('./sheet-screenshot-browser-gate') : null;
    const app = createApp({ config, liveDataSheetRouter: createLiveDataSheetsRouter({ config, service: live }),
      qianchuanDataSheetRouter: createQianchuanDataSheetsRouter({ config, service: qianchuan }),
      ...(browserGate ? browserGate.pageDependencies({ db, live, qianchuan }) : {}),
      snapshotRouter: createSnapshotsRouter({ config, service: snapshots }) });
    if (browserGate) {
      stage = 'browser-through-actual-backend';
      await browserGate.run({ app, pool, samples, report, save, output });
      report.passed = true;
      return;
    }
    const sheet = async domain => (await pool.query(`SELECT * FROM ${domain}_data_sheets WHERE id=900001`)).rows[0];
    const status = (res, expected) => assert.equal(res.status, expected,
      `HTTP ${res.status}: ${res.body?.code || res.body?.data?.code || res.body?.error || 'unexpected'}`);
    for (const sample of samples) {
      const { domain } = sample, url = `/api/${domain}-data-sheets/900001`;
      const result = { domain, sha256: sample.hash, dimensions: sample.dimensions, approximateFields: sample.approximate };
      report.results.push(result); checkpoint(); stage = `${domain}:backup`;
      const before = await sheet(domain), requestId = randomUUID();
      const backup = await request(app).post(`${url}/screenshot-backups`).field('requestId', requestId)
        .attach('image', sample.bytes, { filename: `${domain}-real-sample.png`, contentType: 'image/png' });
      status(backup, 201); result.snapshotId = backup.body.data.snapshot.id;
      assert.deepEqual(await sheet(domain), before);
      assert.equal(report.ocrCalls, samples.indexOf(sample), 'backup called OCR');
      const receipt = await request(app).get(`${url}/screenshot-backups`).query({ requestId });
      status(receipt, 200); assert.equal(receipt.body.data.snapshot.id, result.snapshotId);
      status(await request(app).get(`${url}/screenshot-backups`), 200);
      const image = await request(app).get(`/api/snapshots/${result.snapshotId}/image`); status(image, 200);
      assert.equal(sha256(image.body), sample.hash); result.backupAndReadback = 'passed';
      const original = (await pool.query('SELECT * FROM snapshots WHERE id=$1', [result.snapshotId])).rows[0];
      assert.equal(original.status, 'stored'); stage = `${domain}:ocr-preview`;
      const preview = await request(app).post(`${url}/ocr-previews`).send({ snapshotId: result.snapshotId });
      status(preview, 201); save(`${domain}-preview.json`, preview.body.data);
      assert.deepEqual(await sheet(domain), before);
      assert.deepEqual((await pool.query('SELECT * FROM snapshots WHERE id=$1', [result.snapshotId])).rows[0], original);
      const patch = preview.body.data.basePatch;
      const expected = mode === 'controlled' ? (domain === 'live' ? { dealItems: 24 } : { qianchuanTotalDealOrders: 24 }) : sample.expected;
      result.fields = Object.entries(expected).map(([key, number]) => ({ key, expected: number,
        actual: value(patch[key]) ?? null, matched: value(patch[key]) === number }));
      result.qualityPassed = result.fields.every(field => field.matched); checkpoint();
      if (!result.qualityPassed) {
        result.candidateAndAdoption = 'blocked_by_real_ocr_mismatch'; checkpoint();
        console.log(JSON.stringify({ domain, mismatches: result.fields.filter(field => !field.matched) })); continue;
      }
      stage = `${domain}:candidate-and-explicit-adoption`;
      const selected = Object.fromEntries(Object.keys(expected).map(key => {
        assert.equal(sample.registry.fieldByKey[key]?.acceptsInput, true); return [key, patch[key]];
      }));
      const candidate = await request(app).post(`${url}/ocr-inputs`).send({ previewId: preview.body.data.id,
        expectedRevision: Number(before.revision), basePatch: selected, submissionKey: `g6:${runId}:${domain}` });
      status(candidate, 202);
      const afterCandidate = await sheet(domain);
      assert.equal(afterCandidate.current_version_id, before.current_version_id);
      assert.deepEqual(afterCandidate.final_metrics, before.final_metrics); assert.equal(afterCandidate.status, before.status);
      const inputVersionId = candidate.body.data.inputVersionId; assert.ok(inputVersionId);
      const adoption = await request(app).post(`${url}/input-candidates/${inputVersionId}/adopt`).send({ expectedRevision: Number(afterCandidate.revision) });
      status(adoption, 200); assert.equal(adoption.body.data.accepted, true);
      const after = await sheet(domain);
      const version = (await pool.query('SELECT * FROM sheet_metric_versions WHERE id=$1', [after.current_version_id])).rows[0];
      assert.equal(Number(version.input_version_id), Number(inputVersionId));
      // Adoption updates the immutable current version, not the legacy sheet metric cache.
      // Verify the actual page read model as well as SQL instead of assuming cache writes.
      const review = await request(app).get(`${url}/review`); status(review, 200);
      assert.equal(review.body.data.currentVersion.id, Number(after.current_version_id));
      for (const [key, expectedValue] of Object.entries(expected)) {
        assert.equal(value(version.base_metrics[key]), expectedValue, `SQL base ${domain}:${key}`);
        assert.equal(value(version.calculated_metrics[key]), expectedValue, `SQL calculated ${domain}:${key}`);
        assert.equal(value(review.body.data.sheet.calculatedMetrics[key]), expectedValue, `HTTP review ${domain}:${key}`);
      }
      if (domain === 'qianchuan' && mode !== 'controlled') {
        assert.equal(version.base_metrics.qianchuanAvgStayDuration.raw, '55秒');
      }
      assert.deepEqual((await pool.query('SELECT * FROM snapshots WHERE id=$1', [result.snapshotId])).rows[0], original);
      assert.equal((await pool.query('SELECT COUNT(*) FROM snapshots WHERE backup_request_id=$1', [requestId])).rows[0].count, '1');
      result.candidateAndAdoption = 'passed'; result.inputVersionId = Number(inputVersionId);
      result.metricVersionId = Number(after.current_version_id); result.finalStatus = after.status;
      save(`${domain}-final-sql.json`, { inputVersionId, version, sheet: after, review: review.body.data }); checkpoint();
      console.log(JSON.stringify({ domain, qualityPassed: true, candidateAndAdoption: 'passed' }));
    }
    assert.equal(report.logicalUploads, 2); assert.equal(report.ocrCalls, 2);
    report.passed = report.results.every(result => result.qualityPassed && result.candidateAndAdoption === 'passed');
    if (!report.passed) process.exitCode = 2;
  } catch (error) {
    report.passed = false; report.failure = { stage, code: String(error?.code || 'GATE_FAILED'),
      message: error?.code === 'ERR_ASSERTION' ? error.message : 'Gate stopped; upstream details omitted' }; process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString(); checkpoint(); await pool.end();
    console.log(JSON.stringify({ passed: report.passed, failure: report.failure, logicalUploads: report.logicalUploads,
      ocrCalls: report.ocrCalls, report: path.join(output, 'report.json'), realExternal: mode === 'external' }));
  }
}
main().catch(() => { process.stderr.write('Real-sample verifier preflight failed (details omitted).\n'); process.exitCode = 1; });
