const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const model = () => import(pathToFileURL(path.resolve(__dirname, '../frontend/dashboard/src/sheets/ocrSupplementModel.js')));
test('OCR empty and invalid values never become zero', async () => {
  const {metricNumber} = await model();
  for(const value of [null,undefined,'',' ',false,true,NaN,Infinity,[],{},'abc',{value:null}]) assert.equal(metricNumber(value),null);
  for(const value of [0,'0',{value:0}]) assert.equal(metricNumber(value),0);
});
test('OCR includes only explicitly selected input fields and retains selected evidence', async () => {
  const {selectedOcrPatch} = await model();
  const fields=[{key:'gmv',acceptsInput:true},{key:'cost',acceptsInput:true},{key:'roi',acceptsInput:false}];
  const recognized={gmv:{value:90,raw:'90元'},cost:2,roi:45};
  assert.deepEqual(selectedOcrPatch(fields,recognized,{gmv:'0',cost:2,roi:45},{gmv:true,roi:true,foreign:true}),{gmv:{value:0,raw:'90元'}});
  assert.throws(()=>selectedOcrPatch(fields,recognized,recognized,{}),/勾选/);
  assert.throws(()=>selectedOcrPatch(fields,recognized,{gmv:''},{gmv:true}),/缺失不能按 0/);
});
test('uncertain creation or submitted preview cannot silently repeat the write', async () => {
  const {ocrSubmissionUncertain} = await model();
  assert.equal(ocrSubmissionUncertain(new Error('network')),true);
  assert.equal(ocrSubmissionUncertain({status:503}),true);
  assert.equal(ocrSubmissionUncertain({status:409,code:'SHEET_OCR_PREVIEW_ALREADY_SUBMITTED'}),true);
  assert.equal(ocrSubmissionUncertain({status:409,code:'SHEET_REVISION_CONFLICT'}),false);
  assert.equal(ocrSubmissionUncertain({status:400}),false);
});

test('old OCR form submits filled allowed fields, preserves evidence and zero, skips blanks', async () => {
  const {draftOcrPatch} = await model();
  const fields=[{key:'gmv',acceptsInput:true},{key:'cost',acceptsInput:true},{key:'roi',acceptsInput:false}];
  const recognized={gmv:{value:90,raw:'90元'},cost:null,roi:45};
  assert.deepEqual(draftOcrPatch(fields,recognized,{gmv:'0',cost:' ',roi:45,foreign:999}),{gmv:{value:0,raw:'90元'}});
  assert.deepEqual(draftOcrPatch(fields,recognized,{gmv:'12.5',cost:'2'}),{gmv:{value:12.5,raw:'90元'},cost:2});
  assert.throws(()=>draftOcrPatch(fields,recognized,{gmv:'',cost:null}),/至少填写/);
  assert.throws(()=>draftOcrPatch(fields,recognized,{gmv:'abc'}),/有效数值/);
});
