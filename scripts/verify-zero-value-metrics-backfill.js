const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function metric(label, kind, value) {
  return { label, kind, value };
}

async function seedCurrentVersion(pool, {
  sheetType,
  sheetId,
  baseMetrics,
  calculatedMetrics,
  finalMetrics,
}) {
  const ownerColumn = sheetType === "live" ? "live_data_sheet_id" : "qianchuan_data_sheet_id";
  const versionData = {
    baseMetrics,
    calculatedMetrics,
    finalMetrics,
    calculationWarnings: [],
    calculationVersion: "legacy-v1",
  };
  const inserted = await pool.query(
    `
      INSERT INTO sheet_metric_versions (
        ${ownerColumn}, origin, calculation_version, version_data,
        base_metrics, calculated_metrics, final_metrics, calculation_warnings
      )
      VALUES ($1, 'legacy_snapshot', 'legacy-v1', $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, '[]'::jsonb)
      RETURNING id
    `,
    [
      sheetId,
      JSON.stringify(versionData),
      JSON.stringify(baseMetrics),
      JSON.stringify(calculatedMetrics),
      JSON.stringify(finalMetrics),
    ]
  );
  const versionId = inserted.rows[0].id;
  const table = sheetType === "live" ? "live_data_sheets" : "qianchuan_data_sheets";
  await pool.query(
    `
      UPDATE ${table}
      SET current_version_id = $2, confirmed_version_id = $2
      WHERE id = $1
    `,
    [sheetId, versionId]
  );
  return versionId;
}

async function seedFixture(pool) {
  const room = await pool.query(`
    SELECT slot_index, name
    FROM schedule_rooms
    WHERE slot_index = 1
  `);
  const roomId = room.rows[0].slot_index;
  const roomName = room.rows[0].name;
  const live = await pool.query(
    `
      INSERT INTO live_data_sheets (
        room_id, room_name_snapshot, business_date, room_name, host_name,
        account_name, start_minute, end_minute, status, occurrence_state,
        has_actual_input
      )
      VALUES ($1, $2, '2026-08-21', $2, '零值主播', '零值账号', 600, 720, 'completed', 'recorded', TRUE)
      RETURNING id
    `,
    [roomId, roomName]
  );
  const qianchuan = await pool.query(
    `
      INSERT INTO qianchuan_data_sheets (
        room_id, room_name_snapshot, business_date, room_name, host_name,
        account_name, start_minute, end_minute, status
      )
      VALUES ($1, $2, '2026-08-21', $2, '零值主播', '零值账号', 600, 720, 'completed')
      RETURNING id
    `,
    [roomId, roomName]
  );

  const liveSheetId = live.rows[0].id;
  const qianchuanSheetId = qianchuan.rows[0].id;
  const liveVersionId = await seedCurrentVersion(pool, {
    sheetType: "live",
    sheetId: liveSheetId,
    baseMetrics: {
      liveRevenue: metric("直播间成交金额", "currency", 0),
      refundAmount: metric("退款金额", "currency", 0),
      dealPeople: metric("成交人数", "counter", 0),
    },
    calculatedMetrics: {
      gmvAverageOrderValue: metric("GMV 客单价", "currency", 0),
      averageOrderValue: metric("净成交客单价", "currency", 0),
      returnRate: metric("退款率", "ratio", 0),
    },
    finalMetrics: {
      gmvAverageOrderValue: metric("GMV 客单价", "currency", 0),
      averageOrderValue: metric("净成交客单价", "currency", 0),
      returnRate: metric("退款率", "ratio", 0),
    },
  });
  const qianchuanVersionId = await seedCurrentVersion(pool, {
    sheetType: "qianchuan",
    sheetId: qianchuanSheetId,
    baseMetrics: {
      qianchuanGmv: metric("整体成交金额", "currency", 0),
      qianchuanNetRevenue: metric("净成交金额", "currency", 0),
      qianchuanTotalDealOrders: metric("整体成交订单数", "counter", 0),
      qianchuanNetDealOrders: metric("净成交订单数", "counter", 0),
      qianchuanRefundAmount1h: metric("1小时内退款金额", "currency", 0),
      qianchuanLiveRefundAmount: metric("直播间退款金额", "currency", 0),
    },
    calculatedMetrics: {
      qianchuanAverageOrderValue: metric("整体成交客单价", "currency", 0),
      qianchuanNetAverageOrderValue: metric("净成交客单价", "currency", 0),
      qianchuanRefundRate1h: metric("1小时内退款率", "ratio", 0),
      qianchuanLiveRefundRate: metric("直播间退款率", "ratio", 0),
    },
    finalMetrics: {
      qianchuanAverageOrderValue: metric("整体成交客单价", "currency", 0),
      qianchuanNetAverageOrderValue: metric("净成交客单价", "currency", 0),
      qianchuanRefundRate1h: metric("1小时内退款率", "ratio", 0),
      qianchuanLiveRefundRate: metric("直播间退款率", "ratio", 0),
    },
  });
  return {
    liveSheetId,
    qianchuanSheetId,
    liveVersionId,
    qianchuanVersionId,
  };
}

function valueOf(metrics, key) {
  return metrics[key]?.value;
}

async function main() {
  const pool = new Pool({
    connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL),
    max: 3,
  });
  try {
    await migrate(pool);
    const fixture = await seedFixture(pool);
    await migrate(pool);

    const live = await pool.query(`
      SELECT sheet.current_version_id, sheet.confirmed_version_id, sheet.revision,
             current.final_metrics, current.calculated_metrics, current.version_data,
             previous.final_metrics AS previous_final_metrics
      FROM live_data_sheets AS sheet
      INNER JOIN sheet_metric_versions AS current ON current.id = sheet.current_version_id
      INNER JOIN sheet_metric_versions AS previous ON previous.id = $2
      WHERE sheet.id = $1
    `, [fixture.liveSheetId, fixture.liveVersionId]);
    assert.notEqual(live.rows[0].current_version_id, String(fixture.liveVersionId));
    assert.equal(live.rows[0].confirmed_version_id, live.rows[0].current_version_id);
    assert.equal(valueOf(live.rows[0].final_metrics, "gmvAverageOrderValue"), undefined);
    assert.equal(valueOf(live.rows[0].final_metrics, "averageOrderValue"), undefined);
    assert.equal(valueOf(live.rows[0].final_metrics, "returnRate"), undefined);
    assert.equal(valueOf(live.rows[0].calculated_metrics, "gmvAverageOrderValue"), undefined);
    assert.equal(
      live.rows[0].version_data.calculationStates.gmvAverageOrderValue.reasonCode,
      "zero_denominator"
    );
    assert.equal(valueOf(live.rows[0].previous_final_metrics, "gmvAverageOrderValue"), 0);

    const qianchuan = await pool.query(`
      SELECT sheet.current_version_id, sheet.confirmed_version_id, sheet.revision,
             current.final_metrics, current.calculated_metrics, current.version_data,
             previous.final_metrics AS previous_final_metrics
      FROM qianchuan_data_sheets AS sheet
      INNER JOIN sheet_metric_versions AS current ON current.id = sheet.current_version_id
      INNER JOIN sheet_metric_versions AS previous ON previous.id = $2
      WHERE sheet.id = $1
    `, [fixture.qianchuanSheetId, fixture.qianchuanVersionId]);
    assert.notEqual(qianchuan.rows[0].current_version_id, String(fixture.qianchuanVersionId));
    assert.equal(qianchuan.rows[0].confirmed_version_id, qianchuan.rows[0].current_version_id);
    assert.equal(valueOf(qianchuan.rows[0].final_metrics, "qianchuanAverageOrderValue"), undefined);
    assert.equal(valueOf(qianchuan.rows[0].final_metrics, "qianchuanNetAverageOrderValue"), undefined);
    assert.equal(valueOf(qianchuan.rows[0].final_metrics, "qianchuanRefundRate1h"), undefined);
    assert.equal(valueOf(qianchuan.rows[0].final_metrics, "qianchuanLiveRefundRate"), undefined);
    assert.equal(valueOf(qianchuan.rows[0].calculated_metrics, "qianchuanAverageOrderValue"), undefined);
    assert.equal(
      qianchuan.rows[0].version_data.calculationStates.qianchuanAverageOrderValue.reasonCode,
      "zero_denominator"
    );
    assert.equal(valueOf(qianchuan.rows[0].previous_final_metrics, "qianchuanAverageOrderValue"), 0);

    await migrate(pool);
    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*)::integer FROM sheet_metric_versions WHERE live_data_sheet_id = $1) AS live_count,
        (SELECT COUNT(*)::integer FROM sheet_metric_versions WHERE qianchuan_data_sheet_id = $2) AS qianchuan_count
    `, [fixture.liveSheetId, fixture.qianchuanSheetId]);
    assert.deepEqual(counts.rows[0], { live_count: 2, qianchuan_count: 2 });
    console.log("Zero-denominator calculation-state backfill PostgreSQL gate passed");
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
