const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeManifest, manifestHash, sourceOf, compareMappingSource } = require('../src/domain/streamer-product-mapping');
const { parseArgs } = require('../scripts/apply-streamer-product-mapping');

function fixture() {
  return { schemaVersion: 1, products: [{ id: 1, name: '水泵' }, { id: 2, name: '吹风机' }],
    rooms: [{ id: 1, name: '甲组', productName: '旧名称', revision: 2, productId: 1 },
      { id: 5, name: '备用', productName: '', revision: 1, productId: null }],
    streamers: [{ id: 1, name: '甲', cooperationStatus: 'part_time', isActive: true,
      roomIds: [1, 5], revision: 3, productIds: [1, 2] },
    { id: 2, name: '乙', cooperationStatus: 'trial_abandoned', isActive: false,
      roomIds: [5], revision: 1, productIds: [1, 2] }] };
}

test('映射规范化按稳定 ID 排序，不改源值、不从旧绑定推断品', () => {
  const input = fixture();
  const original = structuredClone(input);
  input.streamers.reverse(); input.streamers[1].productIds.reverse(); input.rooms.reverse();
  assert.deepEqual(normalizeManifest(input), original);
  assert.equal(manifestHash(input), manifestHash(original));
  input.streamers[0].name += ' ';
  assert.notEqual(manifestHash(input), manifestHash(original));
  assert.equal(normalizeManifest(input).streamers[1].isActive, false);
});

test('清单拒绝缺失、未知字段、重复/无效 ID、假布尔、空品及越界品', () => {
  const mutations = [
    m => delete m.rooms, m => { m.extra = true; }, m => { m.schemaVersion = 2; },
    m => { m.streamers = []; }, m => m.streamers.push(m.streamers[0]),
    m => { m.streamers[0].revision = '3'; }, m => { m.streamers[0].isActive = 'false'; },
    m => { m.streamers[0].id = Number.MAX_SAFE_INTEGER + 1; },
    m => { m.streamers[0].productIds = []; }, m => { m.streamers[0].productIds = [1, 1]; },
    m => { m.streamers[0].productIds = [99]; }, m => { m.rooms[0].productId = 99; },
    m => { m.streamers[0].roomIds = [88]; }, m => { m.streamers[0].cooperationStatus = 'unknown'; },
  ];
  for (const mutate of mutations) {
    const input = fixture(); mutate(input);
    assert.throws(() => normalizeManifest(input), { code: 'STREAMER_MAPPING_INVALID' });
  }
});

test('全范围源核对区分新增、缺失和内容/版本变化，不排除归档', () => {
  const manifest = normalizeManifest(fixture());
  const current = sourceOf(manifest);
  assert.deepEqual(compareMappingSource(manifest, current), []);
  current.streamers[1].revision++;
  current.rooms.pop(); current.products.push({ id: 3, name: '新增' });
  assert.deepEqual(compareMappingSource(manifest, current), [
    { kind: 'products', id: 3, reason: 'added' },
    { kind: 'streamers', id: 2, reason: 'changed', fields: ['revision'] },
    { kind: 'rooms', id: 5, reason: 'missing' },
  ]);
});

test('CLI 默认 dry-run，显式 apply 必须固定操作编号和已核对摘要', () => {
  assert.deepEqual(parseArgs(['--manifest', 'input.json']), { manifest: 'input.json', apply: false });
  const operationId = '20000000-0000-4000-8000-000000000001';
  const hash = 'a'.repeat(64);
  assert.deepEqual(parseArgs(['--manifest', 'a.json', '--apply', '--operation-id', operationId, '--confirm-hash', hash]),
    { manifest: 'a.json', apply: true, operationId, expectedHash: hash });
  for (const args of [[], ['--manifest','a','--apply'], ['--manifest','a','--apply=false'],
    ['--manifest','a','--manifest','b'], ['--manifest','a','--confirm-hash', hash],
    ['--manifest','a','--operation-id','bad']]) assert.throws(() => parseArgs(args));
});

module.exports = { fixture };
