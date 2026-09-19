const test = require('node:test');
const assert = require('node:assert/strict');
const presentation = require('../extensions/qianchuan-material-capture/sheet-submission-presentation');
test('existing public states retain their labels and share error severity', () => {
  const expected = {
    waiting_end: ['等待本段结束', ''], scheduled: ['等待自动上传', ''],
    due_now: ['即将上传', 'warn'], retrying: ['自动重试中', 'warn'],
    preparing_snapshot: ['正在准备快照', 'warn'], waiting_snapshot: ['等待页面数据', 'warn'],
    submitting: ['正在上传', 'warn'], submitted: ['上传成功', 'good'],
    attention: ['需要人工处理', 'bad'], failed: ['上传失败', 'bad'],
    unready: ['页面尚未就绪', 'bad'], unbound: ['尚未绑定', 'bad'],
  };
  for (const [status, result] of Object.entries(expected)) assert.deepEqual(presentation.present(status), result, status);
});
test('pending, protected and recovered states never look like scheduling', () => {
  assert.deepEqual(presentation.present('pending'), ['已接收，待处理', 'warn']);
  assert.deepEqual(presentation.present('protected'), ['已确认，未覆盖', 'good']);
  assert.deepEqual(presentation.present('recovered_manually'), ['已手动恢复', 'good']);
  for (const value of ['future', 'constructor', '__proto__', 'toString']) {
    assert.deepEqual(presentation.present(value), ['状态未知，请刷新', 'warn']);
  }
  for (const value of [undefined, null, '']) assert.deepEqual(presentation.present(value), ['暂无待上传数据单', '']);
});
test('callers cannot mutate the status table', () => {
  presentation.present('submitted')[0] = '已确认';
  assert.deepEqual(presentation.present('submitted'), ['上传成功', 'good']);
});
