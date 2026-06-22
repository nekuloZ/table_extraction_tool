const { Pool } = require("pg");
const {
  extractSnapshot,
} = require("../src/domain/extract-snapshot");

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  const result = await pool.query(`
    SELECT id, image_width, image_height, ocr_raw
    FROM snapshots
    WHERE status = 'success' AND ocr_raw IS NOT NULL
    ORDER BY id
  `);

  for (const row of result.rows) {
    const extracted = extractSnapshot({
      detections: row.ocr_raw.TextDetections || [],
      width: row.image_width,
      height: row.image_height,
    });
    await pool.query(
      "UPDATE snapshots SET metrics = $1, modules = $2 WHERE id = $3",
      [extracted.metrics, extracted.modules, row.id]
    );
  }

  await pool.end();
  console.log(`Reprocessed ${result.rows.length} snapshot(s)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
