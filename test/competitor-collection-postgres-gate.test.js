const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { gateConnectionString } = require("../scripts/verify-competitor-collection-postgres");

test("PostgreSQL 发布门禁只接受本地、可丢弃的 gate 数据库", () => {
  const previous = process.env.POSTGRES_GATE_URL;
  try {
    delete process.env.POSTGRES_GATE_URL;
    assert.throws(() => gateConnectionString(), /required/);
    process.env.POSTGRES_GATE_URL = "postgresql://user:password@db.internal/table_extraction_gate";
    assert.throws(() => gateConnectionString(), /local isolated/);
    process.env.POSTGRES_GATE_URL = "postgresql://user:password@127.0.0.1:55433/table_extraction";
    assert.throws(() => gateConnectionString(), /table_extraction_gate/);
    process.env.POSTGRES_GATE_URL = "postgresql://user:password@127.0.0.1:55433/table_extraction_gate";
    assert.equal(gateConnectionString(), process.env.POSTGRES_GATE_URL);
  } finally {
    if (previous === undefined) delete process.env.POSTGRES_GATE_URL;
    else process.env.POSTGRES_GATE_URL = previous;
  }
});

test("本机 gate 命令复用通用 Docker harness，不依赖手工连接串", () => {
  const root = path.join(__dirname, "..");
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf-8"));
  const source = fs.readFileSync(path.join(root, "scripts", "run-competitor-collection-postgres-gate.js"), "utf-8");
  const harness = fs.readFileSync(path.join(root, "scripts", "postgres-gate-harness.js"), "utf-8");

  assert.equal(
    packageJson.scripts["verify:competitor-collection:postgres:local"],
    "node scripts/run-competitor-collection-postgres-gate.js"
  );
  assert.match(source, /runLocalPostgresGate/);
  assert.match(source, /verify-competitor-collection-postgres\.js/);
  assert.match(harness, /"run",\s+"-d",\s+"--rm"/);
  assert.match(harness, /"-P",\s+image/);
  assert.match(harness, /"docker", \["stop", containerName\]/);
  assert.match(harness, /POSTGRES_GATE_URL: gateUrl/);
  assert.match(harness, /127\.0\.0\.1/);
});

test("PostgreSQL gate 覆盖失败回传的最小页面证据", () => {
  const root = path.join(__dirname, "..");
  const source = fs.readFileSync(path.join(root, "scripts", "verify-competitor-collection-postgres.js"), "utf-8");

  assert.match(source, /repository\.failCollectionRun\(/);
  assert.match(source, /evidenceSnapshot: \{ sourceType: "buyin"/);
  assert.match(source, /assert\.equal\(reboundFailed\?\.evidence_state, "available"\)/);
});
