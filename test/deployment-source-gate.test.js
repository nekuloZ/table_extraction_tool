const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../scripts/deploy.sh"), "utf8").replace(/\r\n/g, "\n");
const start = source.indexOf("# 更新版本文件并提交");
const end = source.indexOf('remote_script="', start);
assert.ok(start >= 0 && end > start);

function runGate(mode) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-source-test-"));
  try {
    const result = spawnSync(process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash",
      ["-c", `set -euo pipefail
new_version=1.2.3
git() {
  case "$1" in
    status) if [[ "${mode}" == dirty ]] || { [[ "${mode}" == dirty_after ]] && [[ -e validated ]]; }; then echo ' M source.js'; fi ;;
    add) echo STAGED ;;
    diff) if [[ "${mode}" != unchanged ]]; then return 1; fi ;;
    commit) echo COMMIT; if [[ "${mode}" == commit_failure ]]; then return 1; fi ;;
    rev-parse) if [[ "${mode}" == head_changed ]] && [[ -e validated ]]; then echo changed_commit; else echo fixture_commit; fi ;;
    archive) echo "ARCHIVE:$*"; [[ "$*" == *' fixture_commit' ]] ;;
    *) return 99 ;;
  esac
}
npm() { echo VALIDATION; touch validated; }
${source.slice(start, end)}
echo ARCHIVE_REACHED
`], { cwd: directory, encoding: "utf8", timeout: 10000 });
    assert.ifError(result.error);
    return result;
  } finally {
    // mkdtemp-owned directory only; never touch the real worktree or git index.
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test("deploy source gate rejects dirty worktree before staging", () => {
  const result = runGate("dirty");
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /STAGED|VALIDATION|ARCHIVE_REACHED/);
});
test("deploy source gate rejects real commit failures before validation/archive", () => {
  const result = runGate("commit_failure");
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /VALIDATION|ARCHIVE_REACHED/);
});
test("deploy source gate supports clean explicit-version retry without an empty commit", () => {
  const result = runGate("unchanged");
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /COMMIT/);
  assert.match(result.stdout, /ARCHIVE_REACHED/);
});
test("deploy source gate rejects worktree changes made during validation", () => {
  const result = runGate("dirty_after");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /VALIDATION/);
  assert.doesNotMatch(result.stdout, /ARCHIVE_REACHED/);
});
test("deploy source gate rejects HEAD changes made during validation", () => {
  const result = runGate("head_changed");
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /ARCHIVE_REACHED/);
});
test("deploy source gate permits a successful version commit and validation", () => {
  const result = runGate("success");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /COMMIT/);
  assert.match(result.stdout, /ARCHIVE:archive .* fixture_commit/);
  assert.match(result.stdout, /ARCHIVE_REACHED/);
});
