const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { Readable } = require('node:stream');
const express = require('express');
const request = require('supertest');
const sharp = require('sharp');
const { Pool } = require('pg');
const { migrate } = require('../src/db/migrate');
const { assertGateConnectionString } = require('../scripts/postgres-gate-harness');
const { seedHistoricalSnapshotsFixture } = require('../scripts/verify-wave-0-postgres-gate');
const { createSnapshotRepository } = require('../src/db/repositories/snapshot-repository');
const { createSheetOcrPreviewRepository } = require('../src/db/repositories/sheet-ocr-preview-repository');
const { createLiveDataSheetRepository } = require('../src/db/repositories/live-data-sheet-repository');
const { createQianchuanDataSheetRepository } = require('../src/db/repositories/qianchuan-data-sheet-repository');
const { createSnapshotService } = require('../src/services/snapshot-service');
const { createLiveDataSheetService } = require('../src/services/live-data-sheet-service');
const { createQianchuanDataSheetService } = require('../src/services/qianchuan-data-sheet-service');
const { createLiveDataSheetsRouter } = require('../src/routes/live-data-sheets');
const { createQianchuanDataSheetsRouter } = require('../src/routes/qianchuan-data-sheets');
const { createSnapshotsRouter } = require('../src/routes/snapshots');
const { createR2Storage } = require('../src/storage/r2');
const { createApp } = require('../src/app');
const { createSheetInputVersionRepository } = require('../src/db/repositories/sheet-input-version-repository');
const { createSheetInputVersioningService } = require('../src/services/sheet-input-versioning');
const { LIVE_METRIC_REGISTRY } = require('../src/domain/live-metric-registry');
const { QIANCHUAN_METRIC_REGISTRY } = require('../src/domain/qianchuan-metric-registry');
const { createLiveActualSegmentRepository } = require('../src/db/repositories/live-actual-segment-repository');

test('screenshot backup: actual routes/services/repositories, encryption and PostgreSQL boundaries', {
  skip: !process.env.POSTGRES_GATE_URL, timeout: 90000,
}, async t => {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 8, statement_timeout: 10000 });
  t.after(() => pool.end());
  await seedHistoricalSnapshotsFixture(pool);
  await migrate(pool);
  const legacy = (await pool.query('SELECT * FROM snapshots ORDER BY id')).rows;
  await migrate(pool);
  assert.deepEqual((await pool.query('SELECT * FROM snapshots ORDER BY id')).rows, legacy);
  await pool.query("INSERT INTO schedule_rooms (slot_index,name) VALUES (1,'backup gate') ON CONFLICT (slot_index) DO NOTHING");
  const roomId = 1; // schedule_rooms primary key is slot_index, not id.
  for (const id of [900001, 900002, 900003, 900004]) {
    await pool.query(`INSERT INTO live_data_sheets (id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status,has_actual_input)
      VALUES ($1,'2026-09-20',$2,'test room','test room','test host','test account',600,660,'completed',true)`, [id, roomId]);
  }
  await pool.query(`INSERT INTO qianchuan_data_sheets (id,live_data_sheet_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status)
    VALUES (900001,900001,'2026-09-20',$1,'test room','test room','test host','test account',600,660,'completed')`, [roomId]);
  // Settle legacy normalization on these SQL fixtures before measuring OCR-only changes.
  await migrate(pool);
  const state = async () => ({ live: (await pool.query('SELECT * FROM live_data_sheets ORDER BY id')).rows,
    qianchuan: (await pool.query('SELECT * FROM qianchuan_data_sheets ORDER BY id')).rows,
    inputs: (await pool.query('SELECT COUNT(*) FROM sheet_input_versions')).rows });
  const before = await state();
  // Only the external object store transport is controlled. Real AES-GCM code runs.
  const objects = new Map();
  let uploadHook = null, deleteHook = null;
  const storage = createR2Storage({ bucket: 'gate', encryptionKey: randomBytes(32).toString('base64') }, { client: {
    async putObject(bucket, key, bytes) { if (uploadHook) await uploadHook(); objects.set(key, Buffer.from(bytes)); },
    async getObject(bucket, key) { assert.ok(objects.has(key)); return Readable.from([objects.get(key)]); },
    async removeObject(bucket, key) { if (deleteHook) await deleteHook(); objects.delete(key); },
  } });
  let ocrCalls = 0;
  const makeSnapshots = repository => createSnapshotService({ repository, storage,
    ocr: { recognize() { ocrCalls++; throw new Error('backup must never recognize'); } } });
  const repo = createSnapshotRepository(pool);
  const snapshots = makeSnapshots(repo);
  const liveRepo = createLiveDataSheetRepository(pool);
  const qianRepo = createQianchuanDataSheetRepository(pool);
  const live = createLiveDataSheetService({ pool, repository: liveRepo, snapshotService: snapshots });
  const qianchuan = createQianchuanDataSheetService({ pool, repository: qianRepo, liveDataSheetRepository: liveRepo, snapshotService: snapshots });
  const config = { trustProxy: false, maxUploadBytes: 1024 * 1024, uploadRateLimit: 500 };
  const routes = { config, liveDataSheetRouter: createLiveDataSheetsRouter({ config, service: live }),
    qianchuanDataSheetRouter: createQianchuanDataSheetsRouter({ config, service: qianchuan }),
    snapshotRouter: createSnapshotsRouter({ config, service: snapshots }) };
  const app = createApp(routes);
  const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: 'white' } }).png().toBuffer();
  const other = await sharp({ create: { width: 800, height: 600, channels: 3, background: 'black' } }).png().toBuffer();
  const path = (domain = 'live', id = 900001) => `/api/${domain}-data-sheets/${id}/screenshot-backups`;
  const post = (domain, requestId, bytes = png, id = 900001) => request(app).post(path(domain, id))
    .field('requestId', requestId).attach('image', bytes, { filename: 'backup.png', contentType: 'image/png' });
  const input = (requestId, id = 900001, domain = 'live') => ({ sheetType: domain, sheetId: id, requestId,
    file: { buffer: png, mimetype: 'image/png', originalname: 'backup.png' } });
  let firstId;
  await t.test('concurrent same request deduplicates; receipt, protected image and domains stay separate', async () => {
    const key = randomUUID();
    const results = await Promise.all([post('live', key), post('live', key)]);
    results.forEach(r => assert.equal(r.status, 201, JSON.stringify(r.body)));
    firstId = results[0].body.data.snapshot.id;
    assert.equal(firstId, results[1].body.data.snapshot.id);
    assert.equal(results[0].body.data.snapshot.ocrStatus, 'not_requested');
    assert.equal(results[0].body.data.snapshot.businessDate, '2026-09-20', 'DATE must not shift to previous UTC day');
    assert.equal((await pool.query('SELECT business_date::text FROM snapshots WHERE id=$1', [firstId])).rows[0].business_date, '2026-09-20');
    assert.equal(JSON.stringify(results[0].body).includes('imageObjectKey'), false);
    assert.equal((await pool.query('SELECT COUNT(*) FROM snapshots WHERE backup_request_id=$1', [key])).rows[0].count, '1');
    const receipt = await request(app).get(path()).query({ requestId: key }).expect(200);
    assert.equal(receipt.body.data.snapshot.id, firstId);
    await post('live', key, other).expect(409).expect(r => assert.equal(r.body.code, 'BACKUP_REQUEST_CONFLICT'));
    await post('qianchuan', key).expect(201).expect(r => assert.notEqual(r.body.data.snapshot.id, firstId));
    await post('live', key, png, 900002).expect(201);
    const image = await request(app).get(`/api/snapshots/${firstId}/image`).expect(200);
    assert.deepEqual(image.body, png);
    assert.equal(image.headers['cache-control'], 'private, no-store');
    for (const bytes of objects.values()) assert.equal(bytes.subarray(0, 4).toString(), 'R2E1');
    const denied = createApp({ ...routes, employeeAuthRouter: express.Router(), employeeAccess: (req, res) => res.sendStatus(401) });
    await request(denied).get(path()).expect(401);
    await request(denied).post(path()).expect(401);
    for (const domain of ['live', 'qianchuan']) {
      await request(denied).post(`/api/${domain}-data-sheets/900001/ocr-previews`).send({ snapshotId: firstId }).expect(401);
    }
    await request(denied).get(`/api/snapshots/${firstId}/image`).expect(401);
    assert.deepEqual(await state(), before, 'backup must not change completed sheets, metrics or versions');
  });
  await t.test('saved OCR uses actual HTTP, decryption, domain parsers and independent preview SQL without modifying originals', async () => {
    const detection = (text, top) => ({ DetectedText: text, Confidence: 100,
      Polygon: [{ X: 100, Y: top }, { X: 240, Y: top }, { X: 240, Y: top + 20 }, { X: 100, Y: top + 20 }] });
    const response = (label, value, requestId) => ({ requestId, elapsedMs: 1, raw: { RequestId: requestId },
      detections: [detection(label, 20), detection(String(value), 55)] });
    let recognize = async () => response('成交件数', 0, 'live-zero');
    let calls = 0;
    const ocrSnapshots = createSnapshotService({ repository: repo, storage, ocr: {
      async recognize(bytes) { calls++; assert.deepEqual(bytes, png); return recognize(); },
    } });
    const previews = createSheetOcrPreviewRepository(pool);
    const ocrLive = createLiveDataSheetService({ pool, repository: liveRepo, snapshotService: ocrSnapshots, ocrPreviewRepository: previews });
    const ocrQian = createQianchuanDataSheetService({ pool, repository: qianRepo, liveDataSheetRepository: liveRepo,
      snapshotService: ocrSnapshots, ocrPreviewRepository: previews });
    const ocrApp = createApp({ ...routes,
      liveDataSheetRouter: createLiveDataSheetsRouter({ config, service: ocrLive }),
      qianchuanDataSheetRouter: createQianchuanDataSheetsRouter({ config, service: ocrQian }) });
    const url = (domain = 'live', id = 900001) => `/api/${domain}-data-sheets/${id}/ocr-previews`;
    const postPreview = (domain, snapshotId, id = 900001) => request(ocrApp).post(url(domain, id)).send({ snapshotId });
    const childSnapshot = (await pool.query('SELECT id FROM snapshots WHERE qianchuan_data_sheet_id=900001')).rows[0];
    const originals = (await pool.query('SELECT * FROM snapshots ORDER BY id')).rows;
    const objectsBefore = new Map([...objects].map(([key, bytes]) => [key, Buffer.from(bytes)]));
    const dataBefore = await state();
    // Recreate the pre-feature constraint to exercise the real upgrade, with data.
    await pool.query('ALTER TABLE sheet_ocr_previews ADD CONSTRAINT sheet_ocr_previews_sheet_type_snapshot_id_key UNIQUE (sheet_type,snapshot_id)');
    const liveResult = await postPreview('live', firstId).expect(201);
    assert.equal(liveResult.body.data.basePatch.dealItems.value, 0);
    assert.equal(liveResult.body.data.basePatch.qianchuanNetDealOrders, undefined);
    recognize = async () => response('净成交订单数', 12, 'qian-twelve');
    const qianResult = await postPreview('qianchuan', Number(childSnapshot.id)).expect(201);
    assert.equal(qianResult.body.data.basePatch.qianchuanNetDealOrders.value, 12);
    assert.equal(qianResult.body.data.basePatch.dealItems, undefined);
    assert.notEqual(liveResult.body.data.id, qianResult.body.data.id);
    const legacyPreviews = (await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows;
    await assert.rejects(previews.createPreview({ sheetType: 'live', sheetId: 900001, snapshotId: firstId,
      contentSha256: legacyPreviews[0].content_sha256, basePatch: {}, sourceMetadata: {} }), { code: '23505' });
    await migrate(pool);
    assert.deepEqual((await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows, legacyPreviews);
    const callsBefore = calls;
    await postPreview('live', Number(childSnapshot.id)).expect(404);
    await postPreview('qianchuan', firstId).expect(404);
    await postPreview('live', firstId, 900002).expect(404);
    for (const id of [null, 0, '12x', Number.MAX_SAFE_INTEGER + 1]) await postPreview('live', id).expect(400);
    await request(ocrApp).post(url()).field('snapshotId', String(firstId))
      .attach('image', png, { filename: 'duplicate.png', contentType: 'image/png' }).expect(400);
    assert.equal(calls, callsBefore);

    // Let the later OCR finish first: each HTTP response and persisted preview must retain its own result.
    const pending = [];
    recognize = () => new Promise(resolve => pending.push(resolve));
    const waitFor = async count => {
      const deadline = Date.now() + 3000;
      while (pending.length < count && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(pending.length, count);
    };
    const earlier = postPreview('live', firstId).then(r => r);
    await waitFor(1);
    const later = postPreview('live', firstId).then(r => r);
    await waitFor(2);
    pending[1](response('成交件数', 22, 'later'));
    const laterResult = await later;
    pending[0](response('成交件数', 11, 'earlier'));
    const earlierResult = await earlier;
    for (const [result, value, tag] of [[earlierResult, 11, 'earlier'], [laterResult, 22, 'later']]) {
      assert.equal(result.status, 201, JSON.stringify(result.body));
      assert.equal(result.body.data.basePatch.dealItems.value, value);
      const row = (await pool.query('SELECT * FROM sheet_ocr_previews WHERE id=$1', [result.body.data.id])).rows[0];
      assert.equal(row.base_patch.dealItems.value, value);
      assert.equal(row.source_metadata.ocrRaw.RequestId, tag);
      assert.equal(row.snapshot_id, String(firstId));
      assert.equal(row.content_sha256, originals.find(s => Number(s.id) === firstId).content_sha256);
    }
    recognize = async () => ({ requestId: 'empty', raw: {}, detections: [] });
    const empty = await postPreview('live', firstId).expect(201);
    assert.deepEqual(empty.body.data.basePatch, {});
    const savedPreviews = (await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows;
    recognize = async () => { throw new Error('controlled timeout: private upstream details'); };
    await postPreview('live', firstId).expect(502).expect(r => assert.equal(r.body.error.includes('private upstream'), false));
    const key = originals.find(s => Number(s.id) === firstId).image_object_key;
    const ciphertext = objects.get(key);
    try {
      objects.set(key, Buffer.from('not encrypted original'));
      await postPreview('live', firstId).expect(502).expect(r => assert.equal(r.body.code, 'EVIDENCE_UNAVAILABLE'));
    } finally { objects.set(key, ciphertext); }
    recognize = async () => ({ requestId: 'empty', raw: {}, detections: [] });
    await pool.query(`CREATE FUNCTION reject_preview_gate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'controlled preview failure'; END $$;
      CREATE TRIGGER reject_preview_gate BEFORE INSERT ON sheet_ocr_previews FOR EACH ROW EXECUTE FUNCTION reject_preview_gate()`);
    try { await postPreview('live', firstId).expect(500); }
    finally { await pool.query('DROP TRIGGER reject_preview_gate ON sheet_ocr_previews; DROP FUNCTION reject_preview_gate()'); }
    recognize = async () => {
      await pool.query("UPDATE live_data_sheets SET status='not_started' WHERE id=900001");
      return { requestId: 'stopped', raw: {}, detections: [] };
    };
    for (const [domain, snapshotId] of [['live', firstId], ['qianchuan', Number(childSnapshot.id)]]) {
      try { await postPreview(domain, snapshotId).expect(409); }
      finally { await pool.query("UPDATE live_data_sheets SET status='completed' WHERE id=900001"); }
    }
    assert.deepEqual((await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows, savedPreviews);
    assert.deepEqual((await pool.query('SELECT * FROM snapshots ORDER BY id')).rows, originals);
    assert.deepEqual(await state(), dataBefore, 'OCR preview cannot create/adopt inputs or alter sheet state');
    assert.deepEqual(objects, objectsBefore, 'stored image recognition never uploads or changes objects');
  });
  await t.test('upload failure and upload-time parent deactivation never report saved', async () => {
    const failedKey = randomUUID();
    uploadHook = async () => { throw new Error('controlled external failure'); };
    await assert.rejects(snapshots.saveSheetBackup(input(failedKey)), { code: 'BACKUP_UPLOAD_FAILED' });
    assert.equal(await repo.findBackupRequest('live', 900001, failedKey), null);
    uploadHook = async () => { await pool.query("UPDATE live_data_sheets SET status='not_started' WHERE id=900001"); };
    const cancelledKey = randomUUID();
    await assert.rejects(snapshots.saveSheetBackup(input(cancelledKey, 900001, 'qianchuan')), { code: 'SHEET_HISTORICAL_READ_ONLY' });
    assert.equal(await repo.findBackupRequest('qianchuan', 900001, cancelledKey), null);
    uploadHook = null;
    await pool.query("UPDATE live_data_sheets SET status='completed' WHERE id=900001");
  });
  await t.test('busy parent returns retryable conflict instead of waiting or writing', async () => {
    const client = await pool.connect();
    const key = randomUUID();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM live_data_sheets WHERE id=900001 FOR UPDATE');
      await assert.rejects(snapshots.saveSheetBackup(input(key)), { code: 'BACKUP_TARGET_BUSY' });
      assert.equal(await repo.findBackupRequest('live', 900001, key), null);
    } finally { await client.query('ROLLBACK'); client.release(); }
    assert.equal((await snapshots.saveSheetBackup(input(key))).snapshot.status, 'stored');
  });
  await t.test('database failure rolls back, while lost commit response is recoverable by original request', async () => {
    await pool.query(`CREATE FUNCTION reject_backup_gate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'controlled write failure'; END $$;
      CREATE TRIGGER reject_backup_gate BEFORE INSERT ON snapshots FOR EACH ROW EXECUTE FUNCTION reject_backup_gate()`);
    const key = randomUUID();
    try {
      await assert.rejects(snapshots.saveSheetBackup(input(key)), { code: 'BACKUP_SAVE_UNCONFIRMED' });
      assert.equal(await repo.findBackupRequest('live', 900001, key), null);
    } finally { await pool.query('DROP TRIGGER reject_backup_gate ON snapshots; DROP FUNCTION reject_backup_gate()'); }
    let loseCommit = true;
    const uncertainPool = { query: pool.query.bind(pool), async connect() {
      const client = await pool.connect();
      return { release: () => client.release(), async query(sql, values) {
        const result = await client.query(sql, values);
        if (sql === 'COMMIT' && loseCommit) { loseCommit = false; throw new Error('controlled response loss'); }
        return result;
      } };
    } };
    const uncertain = makeSnapshots(createSnapshotRepository(uncertainPool));
    await assert.rejects(uncertain.saveSheetBackup(input(key)), { code: 'BACKUP_SAVE_UNCONFIRMED' });
    const saved = await repo.findBackupRequest('live', 900001, key);
    assert.ok(saved);
    const uploadsBeforeRetry = objects.size;
    assert.equal((await uncertain.saveSheetBackup(input(key))).snapshot.id, Number(saved.id));
    assert.equal(objects.size, uploadsBeforeRetry, 'commit recovery must not upload again');
  });
  await t.test('legacy failed/success originals count, unassigned rows do not; paging and daily summaries are scoped', async () => {
    for (const status of ['success', 'failed']) await repo.insertSnapshot({ businessDate: '2026-09-20',
      imageObjectKey: 'old-' + status, originalFilename: 'old.png', mimeType: 'image/png', imageWidth: 800,
      imageHeight: 600, fileSize: png.length, status, liveDataSheetId: 900001,
      capturedAt: new Date(), roomId, roomName: 'test room', accountName: 'test account', profileType: 'compass_live_dashboard' });
    const page = await request(app).get(path()).query({ limit: 2 }).expect(200);
    assert.equal(page.body.data.snapshots.length, 2);
    const second = await request(app).get(path()).query({ limit: 2, beforeId: page.body.data.nextBeforeId }).expect(200);
    assert.ok(second.body.data.snapshots.every(s => s.id < page.body.data.nextBeforeId));
    const expected = Number((await pool.query('SELECT COUNT(*) FROM snapshots WHERE live_data_sheet_id=900001')).rows[0].count);
    const summary = await snapshots.sheetBackupSummaries('live', [900001, 900002, 900003]);
    assert.equal(summary.get(900001).count, expected);
    assert.deepEqual(summary.get(900003), { state: 'known', count: 0 });
    const day = await request(app).get('/api/live-data-sheets?date=2026-09-20').expect(200);
    assert.equal(day.body.data.sheets.find(s => s.id === 900001).screenshotBackup.count, expected);
    const qday = await request(app).get('/api/qianchuan-data-sheets?date=2026-09-20').expect(200);
    assert.equal(qday.body.data.sheets.find(s => s.id === 900001).screenshotBackup.count, 1);
    const originalSummary = snapshots.sheetBackupSummaries;
    snapshots.sheetBackupSummaries = async () => { throw new Error('controlled summary unavailable'); };
    try {
      for (const service of [live, qianchuan]) assert.deepEqual((await service.listDay('2026-09-20')).sheets[0].screenshotBackup, { state: 'unknown', count: null });
    } finally { snapshots.sheetBackupSummaries = originalSummary; }
    let queries = 0;
    const counted = createSnapshotRepository({ async query(...args) { queries++; return pool.query(...args); } });
    await counted.summarizeSheetBackups('live', [900001,900002,900003]);
    assert.equal(queries, 1, 'one grouped query, not one query per sheet');
    const plan = await pool.query('EXPLAIN SELECT live_data_sheet_id,COUNT(*) FROM snapshots WHERE live_data_sheet_id=ANY($1::bigint[]) GROUP BY live_data_sheet_id', [[900001,900002,900003]]);
    t.diagnostic(plan.rows.map(r => r['QUERY PLAN']).join('\n'));
  });
  for (const domain of ['live', 'qianchuan']) await t.test(`${domain}: permanent deletion rejects references, separates owners and retries storage/SQL failure`, async () => {
    await migrate(pool); // Settle legacy fixture versions created by the previous subtest.
    const create = async () => (await post(domain, randomUUID()).expect(201)).body.data.snapshot;
    const remove = id => request(app).delete(`${path(domain)}/${id}`);
    const beforeSheets = await state();
    const row = await create();
    const objectKey = (await repo.getSnapshot(row.id)).image_object_key;
    await request(app).delete(`${path(domain === 'live' ? 'qianchuan' : 'live')}/${row.id}`).expect(404);
    await request(app).delete(`${path(domain, 900002)}/${row.id}`).expect(404);
    const denied = createApp({ ...routes, employeeAuthRouter: express.Router(), employeeAccess: (req, res) => res.sendStatus(401) });
    await request(denied).delete(`${path(domain)}/${row.id}`).expect(401);
    assert.ok(objects.has(objectKey));
    deleteHook = async () => { throw new Error('controlled deletion failure'); };
    await remove(row.id).expect(503).expect(r => assert.equal(r.body.code, 'BACKUP_DELETE_INCOMPLETE'));
    assert.ok((await repo.getSnapshot(row.id)).deletion_started_at);
    await request(app).get(`${path(domain)}`).expect(200).expect(r => assert.equal(r.body.data.snapshots.find(s => s.id === row.id).deletionPending, true));
    await request(app).get(`/api/snapshots/${row.id}/image`).expect(409);
    const previewRepo = createSheetOcrPreviewRepository(pool);
    await assert.rejects(previewRepo.createPreview({ sheetType: domain, sheetId: 900001, snapshotId: row.id,
      contentSha256: 'a'.repeat(64), basePatch: {}, sourceMetadata: {} }), { code: 'BACKUP_DELETE_INCOMPLETE' });
    const table = domain === 'live' ? 'live_data_sheets' : 'qianchuan_data_sheets';
    await assert.rejects(pool.query(`UPDATE ${table} SET current_snapshot_id=$1 WHERE id=900001`, [row.id]), { code: '23514' });
    await migrate(pool); // A pending irreversible delete survives an app restart/migration.
    deleteHook = null;
    const failFinish = createSnapshotService({ repository: { ...repo, finishSnapshotDeletion: async () => { throw new Error('commit unknown'); } }, storage });
    await assert.rejects(failFinish.deleteSheetBackup({ sheetType: domain, sheetId: 900001, snapshotId: row.id }), { code: 'BACKUP_DELETE_INCOMPLETE' });
    assert.equal(objects.has(objectKey), false);
    assert.ok(await repo.getSnapshot(row.id));
    await remove(row.id).expect(200).expect(r => assert.deepEqual(r.body.data, { deleted: true, snapshotId: row.id }));
    assert.equal(await repo.getSnapshot(row.id), null);
    await remove(row.id).expect(404);

    for (const kind of ['current', 'version', 'preview']) {
      const used = await create();
      const key = (await repo.getSnapshot(used.id)).image_object_key;
      if (kind === 'current') await pool.query(`UPDATE ${table} SET current_snapshot_id=$1 WHERE id=900001`, [used.id]);
      if (kind === 'version') await pool.query(`INSERT INTO sheet_metric_versions (${domain === 'live' ? 'live' : 'qianchuan'}_data_sheet_id,snapshot_id,version_data) VALUES (900001,$1,'{}')`, [used.id]);
      if (kind === 'preview') await previewRepo.createPreview({ sheetType: domain, sheetId: 900001, snapshotId: used.id, contentSha256: 'b'.repeat(64), basePatch: {}, sourceMetadata: {} });
      await remove(used.id).expect(409).expect(r => assert.equal(r.body.code, 'BACKUP_REFERENCED'));
      assert.equal((await repo.getSnapshot(used.id)).deletion_started_at, null);
      assert.ok(objects.has(key));
      if (kind === 'current') await pool.query(`UPDATE ${table} SET current_snapshot_id=NULL WHERE id=900001`);
    }
    assert.deepEqual(await state(), beforeSheets, 'deletion must not alter sheet data, completion or input versions');
  });
  await t.test('OCR reference wins a concurrent race; deletion cannot remove its original', async () => {
    const row = (await post('live', randomUUID()).expect(201)).body.data.snapshot;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await createSheetOcrPreviewRepository(client).createPreview({ sheetType: 'live', sheetId: 900001, snapshotId: row.id,
        contentSha256: 'c'.repeat(64), basePatch: {}, sourceMetadata: {} });
      await request(app).delete(`${path()}/${row.id}`).expect(409).expect(r => assert.equal(r.body.code, 'BACKUP_TARGET_BUSY'));
      await client.query('COMMIT');
      await request(app).delete(`${path()}/${row.id}`).expect(409).expect(r => assert.equal(r.body.code, 'BACKUP_REFERENCED'));
    } finally { await client.query('ROLLBACK'); client.release(); }
    assert.ok(objects.has((await repo.getSnapshot(row.id)).image_object_key));
  });
  await t.test('last backup deletes to zero without changing a completed sheet', async () => {
    const row = (await post('live', randomUUID(), png, 900004).expect(201)).body.data.snapshot;
    await request(app).delete(`${path('live', 900004)}/${row.id}`).expect(200);
    assert.deepEqual((await snapshots.sheetBackupSummaries('live', [900004])).get(900004), { state: 'known', count: 0 });
    assert.equal((await pool.query('SELECT status FROM live_data_sheets WHERE id=900004')).rows[0].status, 'completed');
  });
  for (const domain of ['live','qianchuan']) await t.test(`${domain}: deletion wins during actual OCR; late response cannot create a dangling preview`, async () => {
    const row = (await post(domain, randomUUID()).expect(201)).body.data.snapshot;
    let entered, release;
    const started = new Promise(resolve => { entered = resolve; });
    const response = new Promise(resolve => { release = resolve; });
    const ocrSnapshots = createSnapshotService({ repository: repo, storage, ocr: {
      async recognize() { entered(); await response; return {requestId:'late',elapsedMs:1,raw:{},detections:[]}; },
    } });
    const deps = { pool, repository: domain==='live'?liveRepo:qianRepo, liveDataSheetRepository:liveRepo,
      snapshotService:ocrSnapshots, ocrPreviewRepository:createSheetOcrPreviewRepository(pool) };
    const service = domain==='live'?createLiveDataSheetService(deps):createQianchuanDataSheetService(deps);
    const ocrApp = createApp({ ...routes, [domain==='live'?'liveDataSheetRouter':'qianchuanDataSheetRouter']:
      (domain==='live'?createLiveDataSheetsRouter:createQianchuanDataSheetsRouter)({config,service}) });
    const pending = request(ocrApp).post(`/api/${domain}-data-sheets/900001/ocr-previews`).send({snapshotId:row.id}).then(r=>r);
    try {
      await started;
      await request(app).delete(`${path(domain)}/${row.id}`).expect(200);
    } finally { release(); }
    const result = await pending;
    assert.equal(result.status,409,JSON.stringify(result.body));
    assert.equal(result.body.code,'BACKUP_DELETE_INCOMPLETE');
    assert.equal((await pool.query('SELECT COUNT(*) FROM sheet_ocr_previews WHERE snapshot_id=$1',[row.id])).rows[0].count,'0');
    assert.equal(await repo.getSnapshot(row.id),null);
  });
  await t.test('cancelled schedule, stopped sheet and orphan child cannot accept backup', async () => {
    const schedule = (await pool.query(`INSERT INTO schedule_entries
      (schedule_date,room_id,room_name_snapshot,host_names,account_name,start_minute,end_minute,cancelled_at)
      VALUES ('2026-09-20',$1,'test room','["host"]','account',600,660,NOW()) RETURNING id`, [roomId])).rows[0];
    await pool.query('UPDATE live_data_sheets SET schedule_entry_id=$1 WHERE id=900003', [schedule.id]);
    await assert.rejects(snapshots.saveSheetBackup(input(randomUUID(), 900003)), { code: 'SHEET_HISTORICAL_READ_ONLY' });
    await pool.query("UPDATE live_data_sheets SET schedule_entry_id=NULL,status='not_started' WHERE id=900003");
    await assert.rejects(snapshots.saveSheetBackup(input(randomUUID(), 900003)), { code: 'SHEET_HISTORICAL_READ_ONLY' });
    await pool.query('UPDATE qianchuan_data_sheets SET live_data_sheet_id=NULL WHERE id=900001');
    await assert.rejects(snapshots.saveSheetBackup(input(randomUUID(), 900001, 'qianchuan')), { code: 'SHEET_HISTORICAL_READ_ONLY' });
    await pool.query('UPDATE qianchuan_data_sheets SET live_data_sheet_id=900001 WHERE id=900001');
    const uploads = objects.size;
    await post('live', 'not-uuid').expect(400);
    await post('live', randomUUID(), Buffer.from('not an image')).expect(400);
    await post('live', randomUUID(), png, 999999).expect(404);
    await request(app).get(path()).query({ limit: 101 }).expect(400);
    await request(app).get(path('qianchuan')).query({ requestId: randomUUID() }).expect(200).expect(r => assert.equal(r.body.data.snapshot, null));
    assert.equal(objects.size, uploads, 'invalid requests must not upload');
  });
  await t.test('sheet removal during R2 deletion still finishes the authorized snapshot intent', async () => {
    const row = (await post('live',randomUUID(),png,900004).expect(201)).body.data.snapshot;
    deleteHook=async()=>{await pool.query('DELETE FROM live_data_sheets WHERE id=900004')};
    try { await request(app).delete(`${path('live',900004)}/${row.id}`).expect(200); }
    finally {deleteHook=null}
    assert.equal(await repo.getSnapshot(row.id),null);
  });
  await t.test('existing delete semantics retain originals without blocking SET NULL', async () => {
    const row = (await pool.query('SELECT id,image_object_key FROM snapshots WHERE live_data_sheet_id=900002')).rows[0];
    await pool.query('DELETE FROM live_data_sheets WHERE id=900002');
    const after = (await pool.query('SELECT live_data_sheet_id,image_object_key FROM snapshots WHERE id=$1', [row.id])).rows[0];
    assert.equal(after.live_data_sheet_id, null);
    assert.equal(after.image_object_key, row.image_object_key);
    assert.deepEqual((await snapshots.sheetBackupSummaries('live', [900002])).get(900002), { state: 'known', count: 0 });
  });
  await t.test('replay migration with stored rows preserves all original evidence', async () => {
    const rows = (await pool.query('SELECT * FROM snapshots ORDER BY id')).rows;
    const previews = (await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows;
    await migrate(pool);
    assert.deepEqual((await pool.query('SELECT * FROM snapshots ORDER BY id')).rows, rows);
    assert.deepEqual((await pool.query('SELECT * FROM sheet_ocr_previews ORDER BY id')).rows, previews);
    assert.equal(ocrCalls, 0);
  });
  // A separate owner keeps reference-race fixtures out of the legacy no-change assertions.
  await pool.query(`INSERT INTO live_data_sheets(id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status,has_actual_input)
    VALUES(900010,'2026-09-20',1,'reference gate','reference gate','host','account',600,660,'completed',true)`);
  await pool.query(`INSERT INTO qianchuan_data_sheets(id,live_data_sheet_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status)
    VALUES(900010,900010,'2026-09-20',1,'reference gate','reference gate','host','account',600,660,'completed')`);
  const inputService = client => createSheetInputVersioningService({
    repository:createSheetInputVersionRepository(client),
    registries:{live:LIVE_METRIC_REGISTRY,qianchuan:QIANCHUAN_METRIC_REGISTRY},tokenSecret:'isolated-reference-gate',
  });
  const candidate = (domain,evidence,client=pool) => inputService(client).persistRootCandidate({
    sheetType:domain,sheetId:900010,sourceType:'plugin_auto',submissionKey:randomUUID(),
    inputSchemaVersion:(domain==='live'?LIVE_METRIC_REGISTRY:QIANCHUAN_METRIC_REGISTRY).schemaVersion,
    basePatch:{},rawPayload:{},evidence,sourceMetadata:{pluginVersion:'reference-gate'},
  });
  for(const domain of ['live','qianchuan']) for(const field of ['snapshotId','objectKey']) {
    const original = async () => repo.getSnapshot((await post(domain,randomUUID(),png,900010).expect(201)).body.data.snapshot.id);
    const evidence = row => [{contentSha256:row.content_sha256,[field]:field==='snapshotId'?Number(row.id):row.image_object_key}];
    const remove = row => request(app).delete(`${path(domain,900010)}/${row.id}`);
    await t.test(`${domain}/${field}: input evidence and adopted version with null snapshot protect original`,async()=>{
      const row=await original(),saved=await candidate(domain,evidence(row));
      await remove(row).expect(409).expect(r=>assert.equal(r.body.code,'BACKUP_REFERENCED'));
      // Adopted inputs can have no direct metric snapshot FK; their input evidence still owns the original.
      await pool.query(`INSERT INTO sheet_metric_versions(${domain==='live'?'live':'qianchuan'}_data_sheet_id,input_version_id,snapshot_id,origin,version_data)
        VALUES(900010,$1,NULL,'input_adoption','{}')`,[saved.input.id]);
      await remove(row).expect(409);
      assert.equal((await repo.getSnapshot(row.id)).deletion_started_at,null);
      assert.ok(objects.has(row.image_object_key));
    });
    await t.test(`${domain}/${field}: uncommitted input reference wins deletion race`,async()=>{
      const row=await original(),client=await pool.connect();
      try {
        await client.query('BEGIN');await candidate(domain,evidence(row),client);
        await remove(row).expect(409).expect(r=>assert.equal(r.body.code,'BACKUP_TARGET_BUSY'));
        await client.query('COMMIT');await remove(row).expect(409).expect(r=>assert.equal(r.body.code,'BACKUP_REFERENCED'));
      }finally{await client.query('ROLLBACK');client.release()}
      assert.ok(objects.has(row.image_object_key));
    });
    await t.test(`${domain}/${field}: deletion rejects pending and late evidence; migration retains denial`,async()=>{
      const row=await original();
      deleteHook=async()=>{
        await assert.rejects(candidate(domain,evidence(row)),{code:'23514'});
      };
      try{await remove(row).expect(200)}finally{deleteHook=null}
      assert.equal(await repo.getSnapshot(row.id),null);assert.equal(objects.has(row.image_object_key),false);
      await assert.rejects(candidate(domain,evidence(row)),{code:'23503'});
      await migrate(pool);
      await assert.rejects(candidate(domain,evidence(row)),{code:'23503'});
      const unrelated=await candidate(domain,[{contentSha256:'a'.repeat(64),inlinePayload:true}]);
      await assert.rejects(pool.query('UPDATE sheet_input_versions SET evidence=$1::jsonb WHERE id=$2',
        [JSON.stringify(evidence(row)),unrelated.input.id]),{code:'23503'});
    });
    await t.test(`${domain}/${field}: reference waiting on deletion transaction rejects after commit`,async()=>{
      const row=await original(),deleter=await pool.connect(),writer=await pool.connect();
      let writing;
      try {
        await deleter.query('BEGIN');
        const scoped=createSnapshotRepository(deleter);
        await scoped.lockSheetBackup(domain,900010,row.id);await scoped.markSnapshotDeleting(row.id);
        const pid=(await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        writing=candidate(domain,evidence(row),writer).then(()=>({accepted:true}),error=>({code:error.code}));
        let waiting=false;
        for(let attempts=0;attempts<100;attempts++) {
          waiting=(await pool.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock';
          if(waiting)break;
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        assert.equal(waiting,true,'input INSERT must wait for the original row lock');
        await deleter.query('COMMIT');
        assert.deepEqual(await writing,{code:'23514'});
      }finally{
        await deleter.query('ROLLBACK');if(writing)await writing;deleter.release();writer.release();
      }
      await remove(row).expect(200);
    });
  }
  for (const domain of ['live','qianchuan']) {
    await t.test(`${domain}: deleted upload request cannot recreate a screenshot from another page`,async()=>{
      const key=randomUUID();
      const row=(await post(domain,key).expect(201)).body.data.snapshot;
      await request(app).delete(`${path(domain)}/${row.id}`).expect(200);
      const objectCount=objects.size;
      await request(app).get(path(domain)).query({requestId:key}).expect(409)
        .expect(r=>assert.equal(r.body.code,'BACKUP_REQUEST_RETIRED'));
      await post(domain,key).expect(409).expect(r=>assert.equal(r.body.code,'BACKUP_REQUEST_RETIRED'));
      assert.equal(objects.size,objectCount,'replay must not upload another R2 object');
      assert.equal(await repo.getSnapshot(row.id),null);
      await migrate(pool);
      await post(domain,key).expect(409);
      await post(domain==='live'?'qianchuan':'live',key).expect(201);
      await post(domain,key,png,900010).expect(201);
      await post(domain,randomUUID()).expect(201);
    });
    for(const first of ['upload','delete'])await t.test(`${domain}: ${first} wins request lock without deadlock or resurrection`,async()=>{
      const key=randomUUID();
      let releaseUpload,uploadStarted,releaseLock,lockReached;
      const uploadGate=new Promise(resolve=>{releaseUpload=resolve});
      const uploaded=new Promise(resolve=>{uploadStarted=resolve});
      const lockGate=new Promise(resolve=>{releaseLock=resolve});
      const locked=new Promise(resolve=>{lockReached=resolve});
      let writerPid;
      const wrappedPool={query:pool.query.bind(pool),async connect(){
        const client=await pool.connect();
        writerPid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        return {release:()=>client.release(),async query(sql,values){
          const result=await client.query(sql,values);
          if(sql.includes('pg_advisory_xact_lock')){lockReached();if(first==='upload')await lockGate}
          return result;
        }};
      }};
      const delayed=createSnapshotService({repository:createSnapshotRepository(wrappedPool),storage:{...storage,async uploadBuffer(args){
        uploadStarted();await uploadGate;return storage.uploadBuffer(args);
      }}});
      const writing=delayed.saveSheetBackup(input(key,900001,domain)).then(value=>({id:value.snapshot.id}),error=>({code:error.code}));
      const deleter=await pool.connect();let marking;
      const waits=async pid=>{
        for(let i=0;i<100;i++){
          if((await pool.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock')return true;
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        return false;
      };
      try {
        await uploaded;
        const row=(await post(domain,key).expect(201)).body.data.snapshot;
        await deleter.query('BEGIN');
        const deletePid=(await deleter.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const tx=createSnapshotRepository(deleter);
        if(first==='upload'){releaseUpload();await locked}
        await tx.lockSheetBackup(domain,900001,row.id);
        marking=tx.markSnapshotDeleting(row.id);
        if(first==='upload') {
          assert.equal(await waits(deletePid),true,'delete waits for the uploading request lock');
          releaseLock();
          assert.deepEqual(await writing,{id:row.id},'duplicate returns original without waiting on its row');
          await marking;
        }else{
          await marking;releaseUpload();
          for(let i=0;!writerPid&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,20));
          assert.equal(await waits(writerPid),true,'late upload waits for the deletion request lock');
        }
        await deleter.query('COMMIT');
        if(first==='delete')assert.deepEqual(await writing,{code:'BACKUP_REQUEST_RETIRED'});
        await request(app).delete(`${path(domain)}/${row.id}`).expect(200);
        await post(domain,key).expect(409);
      }finally{
        releaseLock();releaseUpload();await deleter.query('ROLLBACK');
        if(marking)await marking.catch(()=>{});await writing;deleter.release();
      }
    });
    await t.test(`${domain}: upload already in flight rechecks retirement before SQL insert`,async()=>{
      const key=randomUUID();
      let release,entered;
      const gate=new Promise(resolve=>{release=resolve});
      const started=new Promise(resolve=>{entered=resolve});
      const delayed=createSnapshotService({repository:repo,storage:{...storage,async uploadBuffer(args){
        entered();await gate;return storage.uploadBuffer(args);
      }}});
      const pending=delayed.saveSheetBackup(input(key,900001,domain)).then(()=>({accepted:true}),error=>({code:error.code}));
      try {
        await started;
        const row=(await post(domain,key).expect(201)).body.data.snapshot;
        await request(app).delete(`${path(domain)}/${row.id}`).expect(200);
        release();
        assert.deepEqual(await pending,{code:'BACKUP_REQUEST_RETIRED'});
        const column=domain==='live'?'live_data_sheet_id':'qianchuan_data_sheet_id';
        assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM snapshots WHERE ${column}=900001 AND backup_request_id=$1`,[key])).rows[0].n,0);
      }finally{release();await pending}
    });
  }
  const segmentService=createLiveDataSheetService({pool,repository:liveRepo,snapshotService:snapshots,
    actualSegmentRepository:createLiveActualSegmentRepository()});
  const segmentApp=createApp({...routes,liveDataSheetRouter:createLiveDataSheetsRouter({config,service:segmentService})});
  let segmentId=900100;
  const emptySegment=async()=>{
    const id=segmentId++;
    const date=`2026-10-${String(id-900099).padStart(2,'0')}`;
    await pool.query(`INSERT INTO schedule_entries(id,schedule_date,room_id,room_name_snapshot,host_names,start_minute,end_minute,account_name)
      VALUES ($1,$2,1,'test room','["test host"]',600,660,'segment account')`,[id,date]);
    await pool.query(`INSERT INTO live_data_sheets
      (id,schedule_entry_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status,segment_no)
      VALUES ($1,$1,$2,1,'test room','test room','test host','segment account',600,660,'pending',2)`,[id,date]);
    await pool.query(`INSERT INTO qianchuan_data_sheets
      (id,live_data_sheet_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,status)
      VALUES ($1,$1,$2,1,'test room','test room','test host','segment account',600,660,'pending')`,[id,date]);
    return id;
  };
  const removeSegment=async id=>{
    const row=(await pool.query('SELECT revision FROM live_data_sheets WHERE id=$1',[id])).rows[0];
    return request(segmentApp).delete(`/api/live-data-sheets/${id}/actual-segment`).send({expectedRevision:row?.revision});
  };
  for(const failure of ['none','storage','database'])await t.test(`child screenshot preserves deletion retry ownership after ${failure} failure`,async()=>{
    const id=await emptySegment();
    const row=(await post('qianchuan',randomUUID(),png,id).expect(201)).body.data.snapshot;
    const remove=()=>request(app).delete(`${path('qianchuan',id)}/${row.id}`);
    try {
      if(failure==='storage') {
        deleteHook=async()=>{throw new Error('controlled R2 failure')};
        await remove().expect(503);
      }
      if(failure==='database') {
        const incomplete=createSnapshotService({repository:{...repo,finishSnapshotDeletion:async()=>{throw new Error('controlled finish failure')}},storage});
        await assert.rejects(incomplete.deleteSheetBackup({sheetType:'qianchuan',sheetId:id,snapshotId:row.id}),{code:'BACKUP_DELETE_INCOMPLETE'});
      }
      const blocked=await removeSegment(id);
      assert.equal(blocked.status,409,JSON.stringify(blocked.body));
      assert.equal(blocked.body.code,'SHEET_SEGMENT_HAS_FACTS');
      assert.equal(Number((await repo.getSnapshot(row.id)).qianchuan_data_sheet_id),id);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM qianchuan_data_sheets WHERE id=$1',[id])).rows[0].n,1);
      deleteHook=null;
      await remove().expect(200);
      assert.equal((await removeSegment(id)).status,200,'empty segment is removable after screenshot deletion finishes');
    }finally{deleteHook=null}
  });
  await t.test('child deletion in flight keeps its parent until the original operation finishes',async()=>{
    const id=await emptySegment();
    const row=(await post('qianchuan',randomUUID(),png,id).expect(201)).body.data.snapshot;
    let checked=false;
    deleteHook=async()=>{
      const blocked=await removeSegment(id);
      assert.equal(blocked.status,409,JSON.stringify(blocked.body));
      assert.equal(blocked.body.code,'SHEET_SEGMENT_HAS_FACTS');checked=true;
    };
    try {
      await request(app).delete(`${path('qianchuan',id)}/${row.id}`).expect(200);
      assert.equal(checked,true);
      assert.equal((await removeSegment(id)).status,200);
    }finally{deleteHook=null}
  });
  await t.test('empty segment removed during child upload cannot leave a newly attached screenshot',async()=>{
    const id=await emptySegment();let removed;
    uploadHook=async()=>{removed=await removeSegment(id)};
    try {
      await post('qianchuan',randomUUID(),png,id).expect(404);
      assert.equal(removed.status,200,JSON.stringify(removed.body));
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM snapshots WHERE qianchuan_data_sheet_id=$1',[id])).rows[0].n,0);
    }finally{uploadHook=null}
  });
  await t.test('segment removal waits for child backup commit and then rejects the new evidence',async()=>{
    const id=await emptySegment();let release,reached;
    const gate=new Promise(resolve=>{release=resolve});
    const inserted=new Promise(resolve=>{reached=resolve});
    const wrappedPool={query:pool.query.bind(pool),async connect(){
      const client=await pool.connect();
      return {release:()=>client.release(),async query(sql,values){
        const result=await client.query(sql,values);
        if(sql.startsWith('INSERT INTO snapshots')){reached();await gate}
        return result;
      }};
    }};
    const upload=createSnapshotService({repository:createSnapshotRepository(wrappedPool),storage});
    const writing=upload.saveSheetBackup(input(randomUUID(),id,'qianchuan'));
    let removing;
    try {
      await inserted;
      removing=removeSegment(id);
      let waiting=false;
      for(let i=0;i<100;i++){
        waiting=(await pool.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
          WHERE wait_event_type='Lock' AND query LIKE '%FROM live_data_sheets%' AND query LIKE '%FOR UPDATE%') AS waiting`)).rows[0].waiting;
        if(waiting)break;
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      assert.equal(waiting,true,'actual removal waits on the parent row held by child upload');
      release();const row=(await writing).snapshot;
      const blocked=await removing;
      assert.equal(blocked.status,409,JSON.stringify(blocked.body));
      assert.equal(blocked.body.code,'SHEET_SEGMENT_HAS_FACTS');
      assert.equal(Number((await repo.getSnapshot(row.id)).qianchuan_data_sheet_id),id);
      await request(app).delete(`${path('qianchuan',id)}/${row.id}`).expect(200);
      assert.equal((await removeSegment(id)).status,200);
    }finally{release();await writing;if(removing)await removing}
  });
  await t.test('inline and independent object evidence retain existing contract',async()=>{
    for(const evidence of [[{contentSha256:'b'.repeat(64),inlinePayload:true}],
      [{contentSha256:'c'.repeat(64),objectKey:'independent-object-not-a-snapshot'}]]) {
      const saved=await candidate('live',evidence);assert.ok(saved.input.id);
    }
  });
});
