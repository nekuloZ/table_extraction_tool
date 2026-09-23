const fs = require('node:fs/promises');
const { normalizeOperationId } = require('../src/domain/streamer-product-mapping');
const { createStreamerProductMappingRepository } = require('../src/db/repositories/streamer-product-mapping-repository');

function parseArgs(args) {
  const options = { apply: false };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (seen.has(key)) throw new Error('Duplicate argument');
    seen.add(key);
    if (key === '--apply') { options.apply = true; continue; }
    if (!['--manifest', '--operation-id', '--confirm-hash'].includes(key) ||
        !args[i+1] || args[i+1].startsWith('--')) throw new Error('Invalid argument');
    const value = args[++i];
    if (key === '--manifest') options.manifest = value;
    if (key === '--operation-id') options.operationId = normalizeOperationId(value);
    if (key === '--confirm-hash') {
      if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid manifest hash');
      options.expectedHash = value;
    }
  }
  if (!options.manifest || (options.apply && (!options.operationId || !options.expectedHash)) ||
      (!options.apply && options.expectedHash)) throw new Error('Missing or conflicting arguments');
  return options;
}

async function main(args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('Default: --manifest <file> [--operation-id <UUID>] (read-only).\nApply: --manifest <file> --apply --operation-id <UUID> --confirm-hash <SHA256>\nRequires explicit STREAMER_PRODUCT_MAPPING_DATABASE_URL; never runs schema migrations.');
    return;
  }
  const options = parseArgs(args);
  const input = JSON.parse(await fs.readFile(options.manifest, 'utf8'));
  const connectionString = process.env.STREAMER_PRODUCT_MAPPING_DATABASE_URL;
  if (!connectionString) throw new Error('STREAMER_PRODUCT_MAPPING_DATABASE_URL is required; no DATABASE_URL fallback');
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const result = await createStreamerProductMappingRepository(pool).run(input, options);
    console.log(JSON.stringify(result, null, 2));
  } finally { await pool.end(); }
}

if (require.main === module) main().catch(error => {
  // Never print a driver error containing connection credentials or full SQL.
  console.error(JSON.stringify({ code: error.code || 'STREAMER_MAPPING_FAILED',
    details: error.code?.startsWith('STREAMER_MAPPING_') ? error.details : undefined,
    message: 'Mapping not confirmed. For an uncertain commit, check using the original operation ID; do not invent a new one.' }));
  process.exitCode = 1;
});
module.exports = { parseArgs, main };
