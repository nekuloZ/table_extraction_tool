const assert = require("node:assert/strict");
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
