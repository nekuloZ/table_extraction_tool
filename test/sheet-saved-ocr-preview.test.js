const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createSnapshotService } = require('../src/services/snapshot-service');
const { createLiveDataSheetService } = require('../src/services/live-data-sheet-service');
const { createQianchuanDataSheetService } = require('../src/services/qianchuan-data-sheet-service');

function detection(text, top) {
  return { DetectedText: text, Confidence: 100, Polygon: [
    { X: 100, Y: top }, { X: 240, Y: top }, { X: 240, Y: top + 20 }, { X: 100, Y: top + 20 },
  ] };
}
function fixture(domain) {
  const bytes = Buffer.from('saved encrypted image plaintext');
  const row = { id: 11, [`${domain}_data_sheet_id`]: 7,
    image_object_key: 'controlled/key', mime_type: 'image/png', original_filename: 'saved.png',
    image_width: 800, image_height: 600, status: 'stored', metrics: {},
    content_sha256: createHash('sha256').update(bytes).digest('hex'), captured_at: '2026-09-20T01:00:00Z' };
  const sheet = { id: 7, status: 'completed', has_actual_input: true,
    ...(domain === 'qianchuan' ? { live_data_sheet_id: 7 } : {}) };
  const previews = [];
  const state = { reads: 0, calls: 0,
    read: async () => bytes,
    recognize: async () => ({ requestId: 'ocr-1', raw: { RequestId: 'ocr-1' },
      detections: [detection(domain === 'live' ? '成交件数' : '净成交订单数', 20), detection('0', 55)] }),
  };
  const snapshots = createSnapshotService({
    repository: { getSnapshot: async id => Number(id) === 11 ? structuredClone(row) : null },
    storage: { downloadBuffer: async () => { state.reads++; return state.read(); },
      uploadBuffer: () => assert.fail('saved image must not upload') },
    ocr: { recognize: async buffer => { assert.deepEqual(buffer, bytes); state.calls++; return state.recognize(); } },
    readImageSize: () => ({ width: 800, height: 600, type: 'png' }),
  });
  const create = domain === 'live' ? createLiveDataSheetService : createQianchuanDataSheetService;
  const service = create({ repository: { getSheet: async () => structuredClone(sheet) }, snapshotService: snapshots,
    ocrPreviewRepository: { createPreview: async input => {
      const preview = { id: previews.length + 1, snapshot_id: input.snapshotId, base_patch: input.basePatch,
        source_metadata: input.sourceMetadata, captured_at: input.capturedAt };
      previews.push(structuredClone(preview)); return preview;
    } },
  });
  return { service, snapshots, row, sheet, previews, state };
}

for (const domain of ['live', 'qianchuan']) {
  test(`${domain}: existing upload OCR still retains failed or successful evidence in its preview`, async () => {
    for (const status of ['success', 'failed']) {
      const create = domain === 'live' ? createLiveDataSheetService : createQianchuanDataSheetService;
      const file = { buffer: Buffer.from('uploaded image'), mimetype: 'image/png' };
      const service = create({ repository: { getSheet: async () => ({ id: 7, status: 'pending', has_actual_input: true,
        ...(domain === 'qianchuan' ? { live_data_sheet_id: 7 } : {}) }) },
        snapshotService: {
          async uploadSnapshot(input) {
            assert.equal(input[domain === 'live' ? 'liveDataSheetId' : 'qianchuanDataSheetId'], 7);
            assert.equal(input.retainOnOcrFailure, true);
            assert.equal(input.file, file);
            return { snapshot: { id: 41, status, imageObjectKey: 'uploaded/key', metrics: {} } };
          },
          async getSnapshotDetails(id) { assert.equal(id, 41); return { snapshot: { ocrRaw: { oldPath: true } } }; },
        },
        ocrPreviewRepository: { async createPreview(input) {
          assert.equal(input.contentSha256, createHash('sha256').update(file.buffer).digest('hex'));
          assert.equal(input.sourceMetadata.ocrStatus, status);
          assert.equal(input.sourceMetadata.evidence.objectKey, 'uploaded/key');
          assert.deepEqual(input.sourceMetadata.ocrRaw, { oldPath: true });
          return { id: 5, snapshot_id: input.snapshotId, base_patch: input.basePatch, source_metadata: input.sourceMetadata };
        } },
      });
      assert.equal((await service.prepareOcrInput(7, { file })).id, 5);
    }
  });

  test(`${domain}: saved and historical originals create independent previews without modifying evidence`, async () => {
    const f = fixture(domain);
    for (const status of ['stored', 'success', 'failed']) {
      f.row.status = status;
      if (status !== 'stored') f.row.content_sha256 = null; // Legacy originals have no saved hash.
      f.row.ocr_raw = { old: true };
      f.row.metrics = { original: { value: 99 } };
      const original = structuredClone(f.row);
      const result = await f.service.prepareOcrInput(7, { snapshotId: 11 });
      assert.equal(result.snapshotId, 11);
      assert.equal(result.basePatch[domain === 'live' ? 'dealItems' : 'qianchuanNetDealOrders'].value, 0);
      assert.equal(Object.hasOwn(result.basePatch, domain === 'live' ? 'qianchuanNetDealOrders' : 'dealItems'), false);
      assert.deepEqual(result.sourceMetadata.ocrRaw, { RequestId: 'ocr-1' });
      assert.equal(result.sourceMetadata.ocrStatus, 'success');
      assert.equal(result.sourceMetadata.evidence.objectKey, 'controlled/key');
      assert.deepEqual(f.row, original);
    }
    assert.equal(new Set(f.previews.map(p => p.id)).size, 3);
    assert.equal(f.state.reads, 3);
  });

  test(`${domain}: wrong ownership, invalid ID and ambiguous upload fail before reading or OCR`, async () => {
    const f = fixture(domain);
    for (const snapshotId of [null, '', '11x', 0, -1, [11], { id: 11 }, true, Number.MAX_SAFE_INTEGER + 1]) {
      await assert.rejects(f.service.prepareOcrInput(7, { snapshotId }), { status: 400 });
    }
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11, file: { buffer: Buffer.from('x') } }), { status: 400 });
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 99 }), { status: 404 });
    f.row[`${domain}_data_sheet_id`] = 8;
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'SHEET_OCR_SNAPSHOT_NOT_FOUND' });
    f.row[`${domain}_data_sheet_id`] = 7;
    f.row[`${domain === 'live' ? 'qianchuan' : 'live'}_data_sheet_id`] = 7;
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'SHEET_OCR_SNAPSHOT_NOT_FOUND' });
    assert.equal(f.state.reads, 0); assert.equal(f.state.calls, 0); assert.equal(f.previews.length, 0);
  });

  test(`${domain}: unreadable, hash mismatch and OCR failure leave previous results intact`, async () => {
    const f = fixture(domain);
    await f.service.prepareOcrInput(7, { snapshotId: 11 });
    const original = structuredClone({ row: f.row, previews: f.previews });
    f.state.read = async () => { throw new Error('secret object key/transport details'); };
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'EVIDENCE_UNAVAILABLE', status: 502 });
    f.state.read = async () => Buffer.from('wrong plaintext');
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'EVIDENCE_UNAVAILABLE' });
    assert.equal(f.state.calls, 1);
    const g = fixture(domain);
    g.state.recognize = async () => { throw new Error('private OCR detail'); };
    await assert.rejects(g.service.prepareOcrInput(7, { snapshotId: 11 }), { status: 502, message: 'OCR 服务连接失败，请稍后重试' });
    assert.equal(g.previews.length, 0);
    assert.deepEqual({ row: f.row, previews: f.previews }, original);
  });

  test(`${domain}: no recognized field does not generate zero; deactivated target cannot receive preview`, async () => {
    const f = fixture(domain);
    f.state.recognize = async () => ({ detections: [], raw: {} });
    assert.deepEqual((await f.service.prepareOcrInput(7, { snapshotId: 11 })).basePatch, {});
    f.state.recognize = async () => { f.sheet.status = 'not_started'; return { detections: [], raw: {} }; };
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'SHEET_INPUT_TARGET_READ_ONLY' });
    assert.equal(f.previews.length, 1);
    const calls = f.state.calls;
    await assert.rejects(f.service.prepareOcrInput(7, { snapshotId: 11 }), { code: 'SHEET_INPUT_TARGET_READ_ONLY' });
    assert.equal(f.state.calls, calls);
  });
}

test('legacy rerun still updates its own success/failed row; independent preview does not use this path', async () => {
  const updates = [];
  let fail = false;
  const service = createSnapshotService({
    repository: {
      getSnapshot: async () => ({ id: 1, status: 'success', image_width: 800, image_height: 600, image_object_key: 'old' }),
      updateSnapshotRecognition: async (id, data) => { updates.push(data); return { id, ...data }; },
    },
    storage: { downloadBuffer: async () => Buffer.from('old image') },
    ocr: { recognize: async () => { if (fail) throw new Error('legacy OCR failure'); return { detections: [], raw: {} }; } },
  });
  assert.equal((await service.rerunOcr(1)).status, 'success');
  fail = true;
  await assert.rejects(service.rerunOcr(1), { message: 'legacy OCR failure', status: 502 });
  assert.equal(updates[1].status, 'failed');
  assert.equal(updates[1].errorMessage, 'legacy OCR failure');
});
