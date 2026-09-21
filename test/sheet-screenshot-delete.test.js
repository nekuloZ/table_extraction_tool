const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnapshotService } = require('../src/services/snapshot-service');
function fixture() {
  const calls = [];
  const row = { id: 3, live_data_sheet_id: 7, image_object_key: 'private-key' };
  const repo = {
    withTransaction: async fn => fn(repo),
    getBackupTarget: async () => ({ sheet: { id: 7, status: 'completed' } }),
    lockSheetBackup: async () => row,
    hasSnapshotReferences: async () => false,
    markSnapshotDeleting: async () => { calls.push('mark'); row.deletion_started_at = new Date(); },
    finishSnapshotDeletion: async () => calls.push('finish'),
    getSnapshot: async () => row,
  };
  const storage = { deleteObject: async key => { assert.equal(key, 'private-key'); calls.push('r2'); } };
  return { calls, row, repo, storage, service: createSnapshotService({ repository: repo, storage }),
    input: { sheetType: 'live', sheetId: 7, snapshotId: 3 } };
}

test('retired request is an explicit conflict on receipt reads and uploads, not an empty receipt',async()=>{
  const {randomUUID}=require('node:crypto');
  const sharp=require('sharp');
  const f=fixture();let uploaded=false;
  f.repo.findBackupRequest=async()=>({backup_request_retired:true});
  f.storage.uploadBuffer=async()=>{uploaded=true;return 'should-not-upload'};
  const key=randomUUID();
  for(const sheetType of ['live','qianchuan']) {
    await assert.rejects(f.service.listSheetBackups({sheetType,sheetId:7,requestId:key}),{code:'BACKUP_REQUEST_RETIRED',status:409});
  }
  const buffer=await sharp({create:{width:800,height:600,channels:3,background:'white'}}).png().toBuffer();
  await assert.rejects(f.service.saveSheetBackup({sheetType:'live',sheetId:7,requestId:key,
    file:{buffer,mimetype:'image/png',originalname:'test.png'}}),{code:'BACKUP_REQUEST_RETIRED',status:409});
  assert.equal(uploaded,false);
});
test('permanent deletion completes storage and database before success', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.deleteSheetBackup(f.input), { deleted: true, snapshotId: 3 });
  assert.deepEqual(f.calls, ['mark', 'r2', 'finish']);
});
test('referenced, wrong-owner and invalid screenshots never reach storage', async () => {
  const f = fixture();
  f.repo.hasSnapshotReferences = async () => true;
  await assert.rejects(f.service.deleteSheetBackup(f.input), { code: 'BACKUP_REFERENCED' });
  f.repo.lockSheetBackup = async () => null;
  await assert.rejects(f.service.deleteSheetBackup(f.input), { status: 404 });
  await assert.rejects(f.service.deleteSheetBackup({ ...f.input, snapshotId: '3x' }), { status: 400 });
  assert.deepEqual(f.calls, []);
});
test('R2 failure retains deletion intent; retry finishes without false success', async () => {
  const f = fixture();
  f.storage.deleteObject = async () => { throw new Error('secret storage detail'); };
  await assert.rejects(f.service.deleteSheetBackup(f.input), { code: 'BACKUP_DELETE_INCOMPLETE', status: 503 });
  assert.ok(f.row.deletion_started_at);
  assert.deepEqual(f.calls, ['mark']);
  f.storage.deleteObject = async () => f.calls.push('r2');
  await f.service.deleteSheetBackup(f.input);
  assert.deepEqual(f.calls, ['mark', 'r2', 'finish']);
});
test('database completion failure is retryable and deleting image cannot be read', async () => {
  const f = fixture();
  f.repo.finishSnapshotDeletion = async () => { throw new Error('database failed'); };
  await assert.rejects(f.service.deleteSheetBackup(f.input), { code: 'BACKUP_DELETE_INCOMPLETE' });
  await assert.rejects(f.service.getImage(3), { code: 'BACKUP_DELETE_INCOMPLETE' });
});
test('uncertain intent commit never reaches R2; historical targets cannot start a deletion', async () => {
  const f = fixture();
  f.repo.withTransaction = async fn => { await fn(f.repo); throw new Error('commit response lost'); };
  await assert.rejects(f.service.deleteSheetBackup(f.input), { code:'BACKUP_DELETE_INCOMPLETE' });
  assert.deepEqual(f.calls,['mark']);
  f.repo.withTransaction = async fn => fn(f.repo);
  f.repo.getBackupTarget = async () => ({sheet:{id:7,status:'not_started'}});
  await f.service.deleteSheetBackup(f.input); // Resume only the already committed intent.
  delete f.row.deletion_started_at;
  await assert.rejects(f.service.deleteSheetBackup(f.input), { code:'SHEET_HISTORICAL_READ_ONLY' });
});
