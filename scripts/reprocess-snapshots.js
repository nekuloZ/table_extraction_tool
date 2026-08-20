const { Pool } = require("pg");
const {
  reprocessStoredSnapshots,
} = require("../src/services/reprocess-snapshot-metrics");

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(`
      SELECT
        id, image_width, image_height, ocr_raw, live_data_sheet_id
      FROM snapshots
      WHERE status = 'success' AND ocr_raw IS NOT NULL
      ORDER BY id
    `);
    const summary = await reprocessStoredSnapshots({
      snapshots: result.rows,
      async getSheet(id) {
        const sheetResult = await client.query(
          "SELECT * FROM live_data_sheets WHERE id = $1 LIMIT 1",
          [id]
        );
        return sheetResult.rows[0] || null;
      },
      async getActualPredecessor(sheet) {
        const result = await client.query(
          `
            SELECT *
            FROM live_data_sheets
            WHERE id <> $1
              AND room_id = $2
              AND account_name = $3
              AND (occurrence_state = 'recorded' OR (occurrence_state = 'waiting' AND has_actual_input = TRUE))
              AND (business_date::timestamp + end_minute * INTERVAL '1 minute')
                = ($4::date::timestamp + $5 * INTERVAL '1 minute')
            ORDER BY id
            LIMIT 2
          `,
          [sheet.id, sheet.room_id, sheet.account_name, sheet.business_date, sheet.start_minute]
        );
        // 多条前序代表实际拓扑歧义；重放只更新 OCR，不猜测扣减关系。
        return result.rows.length === 1 ? result.rows[0] : null;
      },
      async updateSnapshot(id, extracted) {
        await client.query(
          "UPDATE snapshots SET metrics = $1, modules = $2 WHERE id = $3",
          [extracted.metrics, extracted.modules, id]
        );
      },
      async updateSheet(id, metrics) {
        await client.query(
          `
            UPDATE live_data_sheets
            SET
              raw_metrics = $1,
              normalized_metrics = $2,
              calculated_metrics = $3,
              calculation_warnings = $4,
              final_metrics = $5,
              status = $6,
              error_message = NULL,
              updated_at = NOW()
            WHERE id = $7
          `,
          [
            metrics.raw_metrics,
            metrics.normalized_metrics,
            metrics.calculated_metrics,
            metrics.calculation_warnings,
            metrics.final_metrics,
            metrics.status,
            id,
          ]
        );
      },
    });
    await client.query("COMMIT");
    console.log(
      `Reprocessed ${summary.reprocessedSnapshots} snapshot(s), updated ${summary.updatedSheets} live data sheet(s)`
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  main,
};
