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
  for (const id of [900001, 900002, 900003]) {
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
  let uploadHook = null;
  const storage = createR2Storage({ bucket: 'gate', encryptionKey: randomBytes(32).toString('base64') }, { client: {
    async putObject(bucket, key, bytes) { if (uploadHook) await uploadHook(); objects.set(key, Buffer.from(bytes)); },
    async getObject(bucket, key) { assert.ok(objects.has(key)); return Readable.from([objects.get(key)]); },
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
});
