const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCreateStreamerCommand } = require('../src/domain/streamer-lifecycle');
const input = () => ({requestId:'ABCD1234-ABCD-1234-ABCD-123456789ABC',
  name:' 主播 ',stage:'trialing',startDate:'2026-09-23',productIds:['2',1],notes:' 备注 '});

test('create command is canonical, product-order independent and does not mutate input', () => {
  const value=input(); const before=structuredClone(value);
  const normalized=normalizeCreateStreamerCommand(value);
  assert.deepEqual(normalized,{action:'create',requestId:value.requestId.toLowerCase(),
    name:'主播',stage:'trialing',startDate:'2026-09-23',productIds:[1,2],notes:'备注'});
  assert.deepEqual(normalizeCreateStreamerCommand({...value,productIds:[1,2]}),normalized);
  assert.deepEqual(value,before);
});
for (const stage of ['trialing','full_time','part_time']) {
  test(`explicit create stage ${stage}`, () => {
    assert.equal(normalizeCreateStreamerCommand({...input(),stage,notes:undefined}).stage,stage);
  });
}
for (const [name,override] of [
  ['missing stage',{stage:undefined}],['legacy stage',{stage:'trial_converted_full_time'}],
  ['missing date',{startDate:undefined}],['overflow date',{startDate:'2026-02-30'}],
  ['empty name',{name:' '}],['object name',{name:{}}],['long name',{name:'a'.repeat(41)}],
  ['long notes',{notes:'a'.repeat(201)}],['null notes',{notes:null}],
  ['missing request',{requestId:undefined}],['invalid request',{requestId:'123'}],
  ['empty products',{productIds:[]}],['duplicate products',{productIds:[1,'1']}],
  ['invalid product',{productIds:[true]}],['zero product',{productIds:[0]}],
  ['unsafe product',{productIds:[Number.MAX_SAFE_INTEGER+1]}],
  ['forged actor',{actor:{id:1}}],['legacy room selection',{roomIds:[1]}],
  ['archive flag',{isActive:false}],['foreign action',{action:'resume_cooperation'}],
]) {
  test(`create rejects ${name}`, () => {
    assert.throws(()=>normalizeCreateStreamerCommand({...input(),...override}),{code:'STREAMER_INPUT_INVALID'});
  });
}
test('create rejects malformed request containers', () => {
  for (const value of [null,undefined,[],false,'text']) {
    assert.throws(()=>normalizeCreateStreamerCommand(value),{code:'STREAMER_INPUT_INVALID'});
  }
});
