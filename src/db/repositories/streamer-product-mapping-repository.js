const { withTransaction } = require('./transaction');
const { normalizeManifest, manifestHash, normalizeOperationId, compareMappingSource,
  mappingError } = require('../../domain/streamer-product-mapping');

const { ELIGIBILITY_LOCK_NAMESPACE } = require('./schedule-eligibility-repository');

async function readSource(client) {
  const products = (await client.query('SELECT id, name FROM operating_products ORDER BY id')).rows
    .map(row => ({ id: Number(row.id), name: row.name }));
  const streamers = (await client.query(`SELECT id, name, cooperation_status, is_active,
    room_ids, revision FROM schedule_streamers ORDER BY id`)).rows.map(row => ({
    id: Number(row.id), name: row.name, cooperationStatus: row.cooperation_status,
    isActive: row.is_active, roomIds: [...row.room_ids].sort((a,b) => a-b), revision: Number(row.revision),
  }));
  const rooms = (await client.query(`SELECT slot_index, name, product_name, revision
    FROM schedule_rooms ORDER BY slot_index`)).rows.map(row => ({
    id: Number(row.slot_index), name: row.name, productName: row.product_name, revision: Number(row.revision),
  }));
  return { products, streamers, rooms };
}

async function checkInitialState(client, manifest) {
  const source = await readSource(client);
  const differences = compareMappingSource(manifest, source);
  if (differences.length) throw mappingError('STREAMER_MAPPING_SOURCE_CHANGED',
    'Source population or fields changed; review the listed objects before applying', differences);
  const initialized = await client.query(`SELECT
    EXISTS(SELECT 1 FROM schedule_streamer_product_mapping_runs) AS previous_run,
    EXISTS(SELECT 1 FROM schedule_streamer_products) AS streamer_products,
    EXISTS(SELECT 1 FROM schedule_rooms WHERE product_id IS NOT NULL) AS room_products`);
  if (Object.values(initialized.rows[0]).some(Boolean)) throw mappingError('STREAMER_MAPPING_ALREADY_INITIALIZED',
    'Product mapping is already initialized; this tool cannot overwrite it');
  return source;
}

async function readReceipt(client, operationId, hash) {
  if (!operationId) return null;
  const { rows } = await client.query(`SELECT manifest_hash, result
    FROM schedule_streamer_product_mapping_runs WHERE operation_id = $1`, [operationId]);
  if (!rows.length) return null;
  if (rows[0].manifest_hash !== hash) throw mappingError('STREAMER_MAPPING_REQUEST_CONFLICT',
    'Operation ID was committed with a different manifest');
  return { ...rows[0].result, replayed: true };
}

function createStreamerProductMappingRepository(pool) {
  return {
    async run(input, { apply = false, operationId, expectedHash } = {}) {
      const manifest = normalizeManifest(input);
      const hash = manifestHash(manifest);
      const op = operationId === undefined ? null : normalizeOperationId(operationId);
      if (apply !== false && apply !== true) throw mappingError('STREAMER_MAPPING_INVALID', 'apply must be boolean');
      if (apply && (!op || expectedHash !== hash)) throw mappingError('STREAMER_MAPPING_CONFIRMATION_REQUIRED',
        'Apply requires operationId and the exact reviewed manifest hash');
      try {
        return await withTransaction(pool, async client => {
          if (!apply) await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
          await client.query("SET LOCAL lock_timeout = '3s'");
          await client.query("SET LOCAL statement_timeout = '10s'");
          if (apply) {
            // One-time maintenance: block legacy configuration writers as well as
            // new eligibility writers. No network or file reads inside this txn.
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1), 0)', [ELIGIBILITY_LOCK_NAMESPACE]);
            await client.query(`LOCK TABLE operating_products, schedule_rooms, schedule_streamers,
              schedule_streamer_products, schedule_streamer_product_mapping_runs IN SHARE ROW EXCLUSIVE MODE`);
          }
          const receipt = await readReceipt(client, op, hash);
          if (receipt) return receipt; // Do not validate old revisions or reapply old values.
          const source = await checkInitialState(client, manifest);
          if (!apply) return { mode: 'dry-run', valid: true, manifestHash: hash,
            streamerCount: manifest.streamers.length, roomCount: manifest.rooms.length };
          const streamerRevisions = [];
          for (const streamer of manifest.streamers) {
            await client.query(`INSERT INTO schedule_streamer_products(streamer_id, product_id)
              SELECT $1, unnest($2::bigint[])`, [streamer.id, streamer.productIds]);
            const updated = await client.query(`UPDATE schedule_streamers SET revision = revision + 1, updated_at = NOW()
              WHERE id = $1 AND revision = $2 RETURNING revision`, [streamer.id, streamer.revision]);
            if (updated.rowCount !== 1) throw mappingError('STREAMER_MAPPING_SOURCE_CHANGED', 'Streamer revision changed');
            streamerRevisions.push({ id: streamer.id, productIds: streamer.productIds, revision: Number(updated.rows[0].revision) });
          }
          const roomRevisions = [];
          for (const room of manifest.rooms) {
            const updated = await client.query(`UPDATE schedule_rooms
              SET product_id = $1, revision = revision + 1, updated_at = NOW()
              WHERE slot_index = $2 AND revision = $3 RETURNING revision`, [room.productId, room.id, room.revision]);
            if (updated.rowCount !== 1) throw mappingError('STREAMER_MAPPING_SOURCE_CHANGED', 'Room revision changed');
            roomRevisions.push({ id: room.id, productId: room.productId, revision: Number(updated.rows[0].revision) });
          }
          const result = { mode: 'applied', operationId: op, manifestHash: hash,
            streamerRevisions, roomRevisions, replayed: false };
          await client.query(`INSERT INTO schedule_streamer_product_mapping_runs
            (operation_id, manifest_hash, source_snapshot, result) VALUES ($1, $2, $3::jsonb, $4::jsonb)`,
          [op, hash, JSON.stringify(source), JSON.stringify(result)]);
          return result;
        });
      } catch (error) {
        if (error.code === '55P03') throw mappingError('SCHEDULE_ELIGIBILITY_BUSY', 'Configuration is busy; transaction rolled back');
        throw error;
      }
    },
  };
}

module.exports = { createStreamerProductMappingRepository, ELIGIBILITY_LOCK_NAMESPACE };
