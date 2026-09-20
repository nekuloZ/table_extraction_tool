const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnapshotService } = require('../src/services/snapshot-service');
test('backup must not call OCR', async () => {
  const repo = {
    getBackupTarget: async () => ({ sheet: { id: 7, status: 'completed', business_date: '2026-09-20' } }),
    findBackupRequest: async () => null,
    withTransaction: async fn => fn(repo),
    insertBackup: async row => ({ ...row, id: 1 }),
  };
  const service = createSnapshotService({ repository: repo,
    storage: { uploadBuffer: async () => 'key' },
    ocr: { recognize: () => { throw new Error('must not OCR'); } },
    readImageSize: () => ({ type: 'png', width: 800, height: 600 }),
  });
  const result = await service.saveSheetBackup({ sheetType: 'live', sheetId: 7,
    requestId: '9f7bbc61-29ea-4baa-a8d1-ac622a996e70',
    file: { buffer: Buffer.from('image'), mimetype: 'image/png', originalname: 'x.png' } });
  assert.equal(result.snapshot.status, 'stored');
  assert.equal(result.snapshot.ocrStatus, 'not_requested');
  assert.equal(result.snapshot.imageObjectKey, undefined);
});

test('stored rows are neither comparisons nor comparison predecessors', async () => {
  const metric = value => ({ dealItems: { value, kind: 'counter' } });
  const stored = { id: 2, status: 'stored', metrics: metric(999), business_date: '2026-09-20' };
  const service = createSnapshotService({ repository: {
    listSnapshots: async () => [{ id: 3, status: 'success', metrics: metric(20) }, stored, { id: 1, status: 'success', metrics: metric(10) }],
    getSnapshot: async () => stored, getPreviousSnapshot: async () => ({ metrics: metric(10) }),
  } });
  const day = await service.listDay('2026-09-20');
  assert.equal(day[0].comparison.dealItems.delta, 10);
  assert.deepEqual(day[1].comparison, {});
  assert.deepEqual((await service.getSnapshotDetails(2)).comparison, {});
  await assert.rejects(service.rerunOcr(2), { code: 'BACKUP_REQUIRES_OCR_PREVIEW' });
  await assert.rejects(service.reprocessSnapshotMetrics(2), { code: 'BACKUP_REQUIRES_OCR_PREVIEW' });
});

test('invalid domain, ID, request and history cursor fail before storage access', async () => {
  const service = createSnapshotService({ repository: { getBackupTarget: async () => ({ sheet: {} }) } });
  const valid = { sheetType: 'live', sheetId: 1, requestId: '9f7bbc61-29ea-4baa-a8d1-ac622a996e70' };
  for (const override of [{ sheetType: 'other' }, { sheetId: 0 }, { sheetId: '1 OR 1=1' }, { sheetId: Number.MAX_SAFE_INTEGER + 1 }]) {
    await assert.rejects(service.saveSheetBackup({ ...valid, ...override }), { code: 'BACKUP_SCOPE_INVALID' });
  }
  await assert.rejects(service.saveSheetBackup({ ...valid, requestId: 'not-uuid' }), { code: 'BACKUP_REQUEST_INVALID' });
  for (const limit of [0, 101, 'all', '-1']) await assert.rejects(service.listSheetBackups({ ...valid, requestId: undefined, limit }), { status: 400 });
  await assert.rejects(service.listSheetBackups({ ...valid, requestId: undefined, beforeId: -1 }), { code: 'BACKUP_SCOPE_INVALID' });
});
