const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { createBrowserSessionContainerRepository } = require("../src/db/repositories/browser-session-container-repository");

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 2 });
  try {
    // 独立临时数据库中的最小连接表，仅验证本轮 repository 事务与恢复路径。
    await pool.query(`
      CREATE TABLE browser_session_containers (id text PRIMARY KEY, mode text, label text);
      CREATE TABLE browser_session_connections (
        connection_id bigint PRIMARY KEY, account_id bigint, source_type text, room_name text, account_name text,
        container_id text, owner_device_id text, lifecycle_state text DEFAULT 'active',
        page_url text, page_updated_at timestamptz, rebound_at timestamptz, updated_at timestamptz,
        reservation_token text, reservation_state text, superseded_by_connection_id bigint
      );
      CREATE TABLE browser_session_connection_leases_v2 (connection_id bigint PRIMARY KEY, expires_at timestamptz);
      CREATE TABLE browser_session_connection_leases (source_type text, room_name text, account_name text);
      CREATE TABLE browser_session_connection_aliases (connection_id bigint, source_type text, room_name text, account_name text);
      INSERT INTO browser_session_containers VALUES ('original', 'isolated', 'original'), ('new', 'isolated', 'new');
      INSERT INTO browser_session_connections (connection_id, account_id, source_type, room_name, account_name, container_id, owner_device_id)
        VALUES (42, 41, 'compass', 'room', 'account', 'original', 'pc-1');
      INSERT INTO browser_session_connection_leases_v2 VALUES (42, NOW() + interval '1 hour');
      INSERT INTO browser_session_connection_leases VALUES ('compass', 'room', 'account'), ('compass', 'alias', 'account');
      INSERT INTO browser_session_connection_aliases VALUES (42, 'compass', 'alias', 'account');
    `);
    const repository = createBrowserSessionContainerRepository(pool);
    assert.equal(await repository.unbindOwnedConnection({ connectionId: 42, deviceId: 'other', containerId: 'original' }), null);
    assert.equal((await pool.query('SELECT * FROM browser_session_connection_leases_v2')).rowCount, 1);
    // 模拟并发换容器之后才执行解绑：必须失败且保留租约。
    await pool.query("UPDATE browser_session_connections SET container_id = 'new' WHERE connection_id = 42");
    assert.equal(await repository.unbindOwnedConnection({ connectionId: 42, deviceId: 'pc-1', containerId: 'original' }), null);
    assert.equal((await pool.query('SELECT * FROM browser_session_connection_leases')).rowCount, 2);
    const result = await repository.unbindOwnedConnection({ connectionId: 42, deviceId: 'pc-1', containerId: 'new' });
    assert.equal(result.container_id, null);
    assert.equal((await pool.query('SELECT * FROM browser_session_connection_leases_v2')).rowCount, 0);
    assert.equal((await pool.query('SELECT * FROM browser_session_connection_leases')).rowCount, 0);
    assert.equal((await repository.claimConnection({ sourceType: 'compass', roomName: 'room', accountName: 'account',
      accountId: 41, containerId: 'original', deviceId: 'pc-1' })).status, 'reservation_required');
    const rebound = await repository.rebindIdentityConnection({ connectionId: 42, deviceId: 'pc-1', containerId: 'original',
      pageUrl: 'https://compass.jinritemai.com/', validateBinding: () => ({ ok: true }) });
    assert.equal(rebound.connection.container_id, 'original');
    assert.equal(rebound.connection.reservation_state, 'none');
    console.log('Manual unbind PostgreSQL gate passed: ownership conflict, stale container, two lease generations, automatic reclaim denied, explicit rebind recovered.');
  } finally { await pool.end(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
