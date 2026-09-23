const { createHash } = require('node:crypto');

const STAGES = new Set(['trialing', 'part_time', 'full_time', 'trial_converted_full_time',
  'trial_converted_part_time', 'trial_abandoned']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mappingError(code, message, details) {
  return Object.assign(new Error(message), { code, details });
}
function invalid(message) {
  throw mappingError('STREAMER_MAPPING_INVALID', message);
}
function object(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key)) ||
      keys.some(key => !Object.hasOwn(value, key))) invalid(`${label}: fields invalid`);
}
function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) invalid(`${label}: positive safe integer required`);
  return value;
}
function string(value, label, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) invalid(`${label}: string required`);
  return value; // Source values must match exactly, not silently trimmed.
}
function ids(value, label, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && !value.length)) invalid(`${label}: IDs required`);
  const result = value.map(id => integer(id, label)).sort((a, b) => a - b);
  if (new Set(result).size !== result.length) invalid(`${label}: duplicate ID`);
  return result;
}
function rows(value, parse, label) {
  if (!Array.isArray(value) || !value.length) invalid(`${label}: complete non-empty population required`);
  const result = value.map(parse).sort((a, b) => a.id - b.id);
  ids(result.map(row => row.id), label);
  return result;
}

function normalizeManifest(value) {
  object(value, ['schemaVersion', 'products', 'streamers', 'rooms'], 'manifest');
  if (value.schemaVersion !== 1) invalid('unsupported schemaVersion');
  const products = rows(value.products, row => {
    object(row, ['id', 'name'], 'product');
    return { id: integer(row.id, 'product'), name: string(row.name, 'product name') };
  }, 'products');
  const productSet = new Set(products.map(row => row.id));
  const rooms = rows(value.rooms, row => {
    object(row, ['id', 'name', 'productName', 'revision', 'productId'], 'room');
    if (row.productId !== null && !productSet.has(integer(row.productId, 'room product')))
      invalid('room product not in dictionary');
    return { id: integer(row.id, 'room'), name: string(row.name, 'room name'),
      productName: string(row.productName, 'source product name', true),
      revision: integer(row.revision, 'room revision'), productId: row.productId };
  }, 'rooms');
  const roomSet = new Set(rooms.map(row => row.id));
  const streamers = rows(value.streamers, row => {
    object(row, ['id', 'name', 'cooperationStatus', 'isActive', 'roomIds', 'revision', 'productIds'], 'streamer');
    if (!STAGES.has(row.cooperationStatus) || typeof row.isActive !== 'boolean') invalid('streamer state invalid');
    const roomIds = ids(row.roomIds, 'source rooms', true);
    const productIds = ids(row.productIds, 'streamer products');
    if (roomIds.some(id => !roomSet.has(id))) invalid('source room not in population');
    if (productIds.some(id => !productSet.has(id))) invalid('streamer product not in dictionary');
    return { id: integer(row.id, 'streamer'), name: string(row.name, 'streamer name'),
      cooperationStatus: row.cooperationStatus, isActive: row.isActive, roomIds,
      revision: integer(row.revision, 'streamer revision'), productIds };
  }, 'streamers');
  return { schemaVersion: 1, products, streamers, rooms };
}

function manifestHash(manifest) {
  return createHash('sha256').update(JSON.stringify(normalizeManifest(manifest))).digest('hex');
}
function normalizeOperationId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) invalid('operationId must be UUID');
  return value.toLowerCase();
}
function sourceOf(manifest) {
  return structuredClone({ products: manifest.products,
    streamers: manifest.streamers.map(({ productIds, ...source }) => source),
    rooms: manifest.rooms.map(({ productId, ...source }) => source) });
}
function compareMappingSource(manifest, actual) {
  const expected = sourceOf(manifest);
  const differences = [];
  for (const kind of ['products', 'streamers', 'rooms']) {
    const wanted = new Map(expected[kind].map(row => [row.id, row]));
    const current = new Map(actual[kind].map(row => [row.id, row]));
    for (const [id, row] of wanted) {
      if (!current.has(id)) differences.push({ kind, id, reason: 'missing' });
      else {
        const fields = Object.keys(row).filter(key => JSON.stringify(row[key]) !== JSON.stringify(current.get(id)[key]));
        if (fields.length) differences.push({ kind, id, reason: 'changed', fields });
      }
    }
    for (const id of current.keys()) if (!wanted.has(id)) differences.push({ kind, id, reason: 'added' });
  }
  return differences;
}

module.exports = { normalizeManifest, manifestHash, normalizeOperationId, sourceOf,
  compareMappingSource, mappingError };
