const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  assertGateConnectionString,
  resolveVerifyScript,
} = require("../scripts/postgres-gate-harness");

test("通用 PostgreSQL gate 只接受本机、可丢弃数据库", () => {
  assert.throws(() => assertGateConnectionString(""), /required/);
  assert.throws(
    () => assertGateConnectionString("postgresql://user:password@db.internal/table_extraction_gate"),
    /local isolated/
  );
  assert.throws(
    () => assertGateConnectionString("postgresql://user:password@127.0.0.1:55433/table_extraction"),
    /table_extraction_gate/
  );
  const connectionString = "postgresql://user:password@127.0.0.1:55433/table_extraction_gate_wave0";
  assert.equal(assertGateConnectionString(connectionString), connectionString);
});

test("通用 PostgreSQL gate 只执行仓库 scripts 目录下的 verifier", () => {
  const root = path.join(__dirname, "..");
  assert.equal(
    resolveVerifyScript("scripts/verify-wave-0-postgres-gate.js", { root }),
    path.join(root, "scripts", "verify-wave-0-postgres-gate.js")
  );
  assert.throws(() => resolveVerifyScript("../outside.js", { root }), /inside scripts/);
  assert.throws(() => resolveVerifyScript("scripts/not-a-script.txt", { root }), /JavaScript file/);
});

test("Wave 0 verifier 从历史 snapshots schema 升级并重放完整迁移", () => {
  const root = path.join(__dirname, "..");
  const source = fs.readFileSync(path.join(root, "scripts", "verify-wave-0-postgres-gate.js"), "utf-8");

  assert.match(source, /async function seedHistoricalSnapshotsFixture/);
  assert.match(source, /CREATE TABLE snapshots/);
  assert.match(source, /historical snapshots must receive captured_at/);
  assert.equal((source.match(/await migrate\(pool\)/g) || []).length, 2);
  assert.match(source, /collaboration_audit/);
});

test("Wave 1 verifier 覆盖历史迁移、排他约束、事务原子性与并发替换", () => {
  const root = path.join(__dirname, "..");
  const source = fs.readFileSync(
    path.join(root, "scripts", "verify-wave-1-schedule-write-integrity.js"),
    "utf-8"
  );
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf-8")
  );

  assert.match(source, /async function seedLegacyScheduleFixture/);
  assert.match(source, /async function assertMigrationPreflight/);
  assert.match(source, /schedule room identity preflight failed/);
  assert.match(source, /schedule overlap preflight failed/);
  assert.match(source, /schedule_entries_room_time_excl/);
  assert.match(source, /async function assertFactTaskAtomicity/);
  assert.match(source, /async function assertConcurrentWrites/);
  assert.match(source, /async function assertGroupReplacementSerialization/);
  assert.equal((source.match(/await migrate\(pool\)/g) || []).length, 2);
  assert.equal(
    packageJson.scripts["verify:wave-1:schedule-write-integrity:local"],
    "node scripts/run-postgres-gate.js scripts/verify-wave-1-schedule-write-integrity.js"
  );
});

test("Wave 1 投影 verifier 覆盖 claim、lease、generation 与逐目标恢复", () => {
  const root = path.join(__dirname, "..");
  const source = fs.readFileSync(
    path.join(root, "scripts", "verify-wave-1-schedule-projection-recovery.js"),
    "utf-8"
  );
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf-8")
  );
  const repositorySource = fs.readFileSync(
    path.join(root, "src", "db", "repositories", "schedule-projection-task-repository.js"),
    "utf-8"
  );

  assert.match(source, /assertSchemaAndClaimCompetition/);
  assert.match(source, /assertLeaseRecoveryAndGenerationFencing/);
  assert.match(source, /assertWorkerIsolationBackoffAndManualRetry/);
  assert.match(repositorySource, /FOR UPDATE SKIP LOCKED/);
  assert.match(source, /schedule_projection_tasks_claim_idx/);
  assert.equal((source.match(/await migrate\(pool\)/g) || []).length, 1);
  assert.equal(
    packageJson.scripts["verify:wave-1:schedule-projection-recovery:local"],
    "node scripts/run-postgres-gate.js scripts/verify-wave-1-schedule-projection-recovery.js"
  );
});
