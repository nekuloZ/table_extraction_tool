const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");
const { createLiveComparisonChainsService } = require("../src/services/live-comparison-chains-service");
const { normalizeSheet } = require("../src/services/comparison/live-chain-model");

// 只在本地 gate 连接的临时表执行真实 repository SQL；结束回滚，不修改持久表。
async function verify(client) {
  await client.query("BEGIN");
  try {
    await client.query(`
      CREATE TEMP TABLE live_accounts (id BIGINT PRIMARY KEY, display_name TEXT);
      CREATE TEMP TABLE comparison_accounts (
        id BIGINT PRIMARY KEY, primary_display_name TEXT,
        live_account_id BIGINT REFERENCES live_accounts(id)
      );
      CREATE TEMP TABLE comparison_account_aliases (
        account_id BIGINT REFERENCES comparison_accounts(id), room_id SMALLINT,
        source TEXT, alias_key TEXT, UNIQUE(room_id, source, alias_key)
      );
      CREATE TEMP TABLE live_data_sheets (
        id BIGINT PRIMARY KEY, account_id BIGINT REFERENCES live_accounts(id),
        business_date DATE, room_id SMALLINT, room_name_snapshot TEXT, room_name TEXT,
        account_name TEXT, actual_streamer_id BIGINT, actual_streamer_name_snapshot TEXT,
        host_name TEXT, start_minute INTEGER, end_minute INTEGER, occurrence_state TEXT,
        status TEXT, final_metrics JSONB
      );
      CREATE TEMP TABLE qianchuan_data_sheets (
        id BIGINT PRIMARY KEY, live_data_sheet_id BIGINT REFERENCES live_data_sheets(id),
        account_id BIGINT, status TEXT, final_metrics JSONB
      );
      INSERT INTO live_accounts VALUES (77, '数字碰撞的另一账号'), (900, '正式账号甲'), (901, '正式账号乙');
      INSERT INTO comparison_accounts VALUES (41, '旧甲', 900), (42, '甲改名', 900), (43, '跨房间甲', 900), (77, '未映射旧账号', NULL);
      INSERT INTO comparison_account_aliases VALUES
        (41, 1, 'live', '旧甲'), (42, 1, 'live', '甲改名'),
        (43, 2, 'live', '跨房间甲'), (77, 1, 'live', '未映射');
    `);
    const fixture = [
      [1, 900, 1, '旧甲', 600, 720, 100],
      [2, null, 1, '甲改名', 720, 840, 200],
      [3, 901, 1, '旧甲', 840, 960, 300],
      [4, null, 1, '未映射', 960, 1080, 400],
      [5, 900, 2, '跨房间甲', 600, 720, 500],
    ];
    for (const [id, account, room, name, start, end, revenue] of fixture) {
      await client.query(`INSERT INTO live_data_sheets VALUES
        ($1, $2, '2026-09-10', $3, '房间', '房间', $4, 11, '主播', '主播', $5, $6, 'recorded', 'completed', $7::jsonb)`,
      [id, account, room, name, start, end, JSON.stringify({ liveRevenue: { value: revenue } })]);
      await client.query("INSERT INTO qianchuan_data_sheets VALUES ($1, $2, 9999, 'completed', $3::jsonb)",
        [100 + id, id, JSON.stringify({ qianchuanGmv: { value: revenue / 10 }, liveRevenue: { value: 99999 } })]);
    }
    await client.query("INSERT INTO qianchuan_data_sheets VALUES (999, NULL, 900, 'completed', '{}')");
    const beforeLive = (await client.query("SELECT * FROM live_data_sheets ORDER BY id")).rows;
    const beforeQianchuan = (await client.query("SELECT * FROM qianchuan_data_sheets ORDER BY id")).rows;
    const liveRepository = createLiveDataSheetRepository(client);
    const qianchuanRepository = createQianchuanDataSheetRepository(client);
    const scope = { startDate: "2026-09-10", endDate: "2026-09-10", roomId: 1 };
    const live = await liveRepository.listComparisonRange(scope);
    const qianchuan = await qianchuanRepository.listComparisonRange(scope);
    assert.equal(live.length, 4);
    assert.equal(qianchuan.length, 4);
    for (const [source, rows] of [["live", live], ["qianchuan", qianchuan]]) {
      const identities = rows.map(item => normalizeSheet(source, item));
      assert.deepEqual(identities.map(item => item.accountId), [900, 900, 901, null]);
      assert.deepEqual(identities.map(item => item.comparisonAccountId), [41, 42, 41, 77]);
      assert.deepEqual(identities.map(item => item.accountIdentityStatus), ["formal", "mapped", "mapping_conflict", "unresolved"]);
      assert.equal(identities[2].accountDisplayName, "正式账号乙");
      assert.equal(identities[3].accountDisplayName, "未映射");
      assert.equal(String(rows[0].account_id), "900", "SQL must not overwrite formal id with alias or child id");
    }
    const room2 = await liveRepository.listComparisonRange({ ...scope, roomId: 2 });
    assert.equal(normalizeSheet("live", room2[0]).accountId, 900);
    const service = createLiveComparisonChainsService({ liveRepository, qianchuanRepository });
    for (const source of ["live", "qianchuan"]) {
      const result = await service.getChains({ ...scope, source });
      assert.equal(result.accounts.length, 3);
      const account = result.accounts.find(item => item.accountId === 900);
      assert.equal(account.dates[0].chains.length, 1);
      assert.equal(account.dates[0].chains[0].segments.length, 2);
      const metric = source === "live" ? "liveRevenue" : "qianchuanGmv";
      assert.equal(result.summary.accountTotals.find(item => item.accountId === 900).metrics[metric].value, source === "live" ? 300 : 30);
      assert.equal(result.summary.accountTotals.find(item => item.accountId === null).metrics[metric].value, source === "live" ? 400 : 40);
      assert.equal(result.summary.roomTotal.metrics[metric].value, source === "live" ? 1000 : 100);
      const segments = result.accounts.flatMap(item => item.dates.flatMap(date => date.chains.flatMap(chain => chain.segments)));
      assert.equal(segments.filter(item => item.accountIdentityStatus === "mapping_conflict").length, 1);
      assert.equal(segments.filter(item => item.accountIdentityStatus === "unresolved").length, 1);
    }
    assert.deepEqual((await client.query("SELECT * FROM live_data_sheets ORDER BY id")).rows, beforeLive);
    assert.deepEqual((await client.query("SELECT * FROM qianchuan_data_sheets ORDER BY id")).rows, beforeQianchuan);
    console.log("T2 PostgreSQL identity gate passed: formal/mapped/conflict/unresolved, cross-room, parent ownership, aggregates, unchanged rows");
  } finally {
    await client.query("ROLLBACK");
  }
}

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 1 });
  try {
    const client = await pool.connect();
    try { await verify(client); } finally { client.release(); }
  } finally { await pool.end(); }
}

if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { verify };
