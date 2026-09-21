const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
test('backup presentation distinguishes unknown, zero, saved and stale without hiding missing data', async () => {
  const { backupPresentation } = await import(pathToFileURL(path.resolve(__dirname, '../frontend/dashboard/src/sheets/screenshotBackupModel.js')));
  assert.equal(backupPresentation().label, '备份未知');
  assert.equal(backupPresentation({ state: 'known', count: null }).label, '备份未知');
  assert.equal(backupPresentation({ state: 'known', count: 0 }).label, '未备份');
  assert.equal(backupPresentation({ state: 'known', count: 2 }).label, '已备份 · 2 张');
  assert.match(backupPresentation({ state: 'known', count: 2, stale: true }).label, /2 张.*待刷新/);
  for (const count of [0, 2, null]) assert.equal(backupPresentation({state:'known',count,stale:true,deletionStale:true}).label, '备份数量待刷新');
});
