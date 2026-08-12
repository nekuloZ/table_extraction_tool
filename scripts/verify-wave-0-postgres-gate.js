const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function seedHistoricalSnapshotsFixture(pool) {
  await pool.query(`
    CREATE TABLE snapshots (
      id BIGSERIAL PRIMARY KEY,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      business_date DATE NOT NULL,
      source_ip INET,
      image_object_key TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      image_width INTEGER NOT NULL,
      image_height INTEGER NOT NULL,
      file_size INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
      ocr_request_id TEXT,
      ocr_elapsed_ms INTEGER,
      metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      modules JSONB NOT NULL DEFAULT '{}'::jsonb,
      ocr_raw JSONB,
      error_message TEXT
    )
  `);
  await pool.query(
    `
      INSERT INTO snapshots (
        uploaded_at, business_date, image_object_key, original_filename,
        mime_type, image_width, image_height, file_size, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `,
    [
      "2026-08-01T08:00:00.000Z",
      "2026-08-01",
      "legacy/snapshot.png",
      "legacy.png",
      "image/png",
      100,
      100,
      128,
      "success",
    ]
  );
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedHistoricalSnapshotsFixture(pool);
    await migrate(pool);

    const snapshot = await pool.query(`
      SELECT captured_at, uploaded_at, room_name, account_name, profile_type
      FROM snapshots
      WHERE image_object_key = 'legacy/snapshot.png'
    `);
    assert.equal(snapshot.rowCount, 1);
    assert.equal(
      new Date(snapshot.rows[0].captured_at).toISOString(),
      new Date(snapshot.rows[0].uploaded_at).toISOString(),
      "historical snapshots must receive captured_at during upgrade replay"
    );
    assert.equal(snapshot.rows[0].room_name, null);
    assert.equal(snapshot.rows[0].account_name, null);
    assert.equal(snapshot.rows[0].profile_type, null);

    const currentSchema = await pool.query(`
      SELECT to_regclass('public.daily_handoffs') AS daily_handoffs,
             to_regclass('public.collaboration_audit') AS collaboration_audit
    `);
    assert.ok(currentSchema.rows[0].daily_handoffs, "current migration groups must replay");
    assert.ok(currentSchema.rows[0].collaboration_audit, "latest migration groups must replay");

    await migrate(pool);
    console.log("Wave 0 PostgreSQL migration replay gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  gateConnectionString,
  seedHistoricalSnapshotsFixture,
};
