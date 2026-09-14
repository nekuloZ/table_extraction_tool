const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
test('服务端镜像和终端均包含原路径共享主页校验器', () => {
  const modulePath = 'extensions/qianchuan-material-capture/competitor-profile-url.js';
  const docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.ok(docker.includes('COPY ' + modulePath + ' ./' + modulePath));
  const terminal = fs.readFileSync(path.join(root, 'desktop/collector/electron-builder.yml'), 'utf8');
  assert.ok(terminal.includes('  - ' + modulePath));
  assert.equal(typeof require('../' + modulePath).parsePersistentProfileUrl, 'function');
});
