const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const asar = require('@electron/asar');

// afterPack: validate what ships, not only the source tree. Failure stops NSIS.
module.exports = async function verifyCollectorProfilePackage(context) {
  const project = context.packager.projectDir;
  const resources = path.join(context.appOutDir, 'resources');
  const extension = path.join(resources, 'extension');
  const archive = path.join(resources, 'app.asar');
  const files = fs.readdirSync(extension, { recursive: true }).filter(file =>
    fs.statSync(path.join(extension, file)).isFile());
  for (const file of files) {
    assert.deepEqual(fs.readFileSync(path.join(extension, file)),
      asar.extractFile(archive, path.normalize(path.join('scripts/extension', file))),
      `Packaged extension copies differ: ${file}`);
  }
  const result = spawnSync(process.execPath,
    ['--test', path.join(project, 'test/profile-package-version-browser.test.js')], {
      cwd: project, stdio: 'inherit', timeout: 120000,
      env: { ...process.env, PROFILE_EXTENSION_DIR: extension },
    });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Packaged profile initialization gate failed');
};
