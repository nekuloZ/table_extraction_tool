const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

// Execute the real gate, never the deploy entry point. No SSH, Docker or /opt writes.
const source = fs.readFileSync(path.join(__dirname, "../scripts/deploy.sh"), "utf8").replace(/\r\n/g, "\n");
const start = source.indexOf("# 健康检查\n");
const end = source.indexOf("# 更新 manifest", start);
assert.ok(start >= 0 && end > start, "actual deployment gate must be present");
const gate = source.slice(start, end);
const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";

function runGate(failures) {
  const result = spawnSync(bash, ["-c", `set -euo pipefail
port=27890
release=/fixture/release
calls=0
curl() { calls=$((calls + 1)); echo "CURL:$*"; if (( calls <= ${failures} )); then return 22; fi; }
sleep() { :; }
sudo() { echo "SWITCH:$*"; }
${gate}
echo MANIFEST_REACHED
`], { encoding: "utf8", timeout: 10000 });
  assert.ifError(result.error);
  return result;
}

test("deploy health gate: exhausted checks fail without switching release or manifest", () => {
  const result = runGate(30);
  assert.notEqual(result.status, 0);
  assert.equal((result.stdout.match(/CURL:/g) || []).length, 30);
  assert.doesNotMatch(result.stdout, /SWITCH:|MANIFEST_REACHED/);
});

test("deploy health gate: first healthy response switches once", () => {
  const result = runGate(0);
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout.match(/CURL:/g) || []).length, 1);
  assert.equal((result.stdout.match(/SWITCH:/g) || []).length, 1);
  assert.match(result.stdout, /MANIFEST_REACHED/);
});

test("deploy health gate: transient failures recover with bounded curl requests", () => {
  const result = runGate(2);
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout.match(/CURL:/g) || []).length, 3);
  assert.equal((result.stdout.match(/SWITCH:/g) || []).length, 1);
  for (const call of result.stdout.split("\n").filter(line => line.startsWith("CURL:"))) {
    assert.match(call, /--connect-timeout [1-9]\d*/);
    assert.match(call, /--max-time [1-9]\d*/);
  }
});
