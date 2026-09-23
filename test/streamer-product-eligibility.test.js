const test = require('node:test');
const assert = require('node:assert/strict');
const cases = require('./fixtures/streamer-product-eligibility.json');
const { evaluateStreamerProductEligibility } = require('../src/domain/streamer-product-eligibility');
const { serializeRoom, serializeStreamer } = require('../src/services/schedule-service');

for (const sample of cases) {
  test(`品资格契约：${sample.name}`, () => {
    const before = structuredClone(sample.input);
    assert.deepEqual(evaluateStreamerProductEligibility(sample.input), sample.expected);
    assert.deepEqual(sample.input, before, '资格检查不修改输入或历史归属');
  });
}

test('品 ID 不接受布尔值、对象、小数、溢出或名称，不回退旧房间', () => {
  for (const id of [true, false, {}, [], 0, -1, 1.5, Infinity, NaN, 9007199254740992, '', '水泵', '1e0']) {
    const input = { room: { slotIndex: 1, productId: id }, streamer: { id: 7, isActive: true, productIds: [1], roomIds: [1] } };
    assert.equal(evaluateStreamerProductEligibility(input).eligible, false);
    input.room.productId = 1;
    input.streamer.productIds = [1, id];
    assert.equal(evaluateStreamerProductEligibility(input).eligible, false, `invalid member ${String(id)}`);
  }
});

test('序列化保留稳定品 ID 与名称，不用原文本或 roomIds 推断', () => {
  assert.equal(serializeRoom({slot_index: 1, product_id: '2', product_label: '当前字典名', product_name: '旧文本'}).productName, '当前字典名');
  assert.equal(serializeRoom({slot_index: 1, product_id: '2', product_label: '当前字典名'}).productId, 2);
  const unassigned = serializeRoom({slot_index: 5, product_id: null, product_name: '旧文本'});
  assert.equal(unassigned.productId, null);
  assert.equal(unassigned.productName, '旧文本', '仅兼容展示，不授权资格');
  const row = {id: 7, name: '主播', is_active: false, room_ids: [3], products: [{id: 1, name: '水泵'}, {id: 2, name: '吹风机'}]};
  const streamer = serializeStreamer(row);
  assert.deepEqual(streamer.productIds, [1, 2]);
  assert.deepEqual(streamer.products, row.products);
  assert.deepEqual(streamer.roomIds, [3], '旧回显仍保留');
  assert.equal(streamer.isActive, false);
  assert.deepEqual(serializeStreamer({id: 8, room_ids: [1, 2], is_active: true}).productIds, []);
});
