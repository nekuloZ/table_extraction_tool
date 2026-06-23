const assert = require("node:assert/strict");
const test = require("node:test");

const { extractSnapshot } = require("../src/domain/extract-snapshot");

let rebuildStoredSheetMetrics;
let reprocessStoredSnapshots;
try {
  ({ rebuildStoredSheetMetrics, reprocessStoredSnapshots } = require(
    "../src/services/reprocess-snapshot-metrics"
  ));
} catch {}

function detection(text, left, top, right, bottom) {
  return {
    DetectedText: text,
    Confidence: 100,
    Polygon: [
      { X: left, Y: top },
      { X: right, Y: top },
      { X: right, Y: bottom },
      { X: left, Y: bottom },
    ],
  };
}

test("历史 OCR 原文重放后同步千川消耗并重算数据单", () => {
  assert.equal(typeof rebuildStoredSheetMetrics, "function");

  const extracted = extractSnapshot({
    detections: [
      detection("直播间成交金额", 24, 40, 144, 62),
      detection("￥5,795", 24, 66, 120, 96),
      detection("成交人数", 466, 38, 525, 59),
      detection("86", 466, 64, 495, 88),
      detection("累计观看人数", 298, 114, 382, 133),
      detection("1,313", 298, 140, 350, 164),
      detection("曝光次数", 508, 114, 566, 133),
      detection("3.26万", 508, 140, 574, 162),
      detection("千川消耗", 919, 99, 978, 118),
      detection("￥1,702.56", 920, 123, 1023, 148),
    ],
    width: 1177,
    height: 707,
  });
  const rebuilt = rebuildStoredSheetMetrics({
    sheet: {
      status: "needs_review",
      start_minute: 480,
      end_minute: 720,
      predecessor_sheet_id: null,
      manual_overrides: {},
    },
    rawMetrics: extracted.metrics,
    predecessor: null,
  });

  assert.equal(rebuilt.normalized_metrics.qianchuanSpend.value, 1702.56);
  assert.equal(rebuilt.calculated_metrics.qianchuanSpend.value, 1702.56);
  assert.equal(rebuilt.calculated_metrics.paymentRoi.value, 3.4037);
  assert.equal(rebuilt.status, "needs_review");
});

test("历史快照重放同时更新快照和关联数据单", async () => {
  assert.equal(typeof reprocessStoredSnapshots, "function");

  const updatedSnapshots = [];
  const updatedSheets = [];
  const sheet = {
    id: 8,
    status: "needs_review",
    start_minute: 480,
    end_minute: 720,
    predecessor_sheet_id: null,
    manual_overrides: {},
  };
  const result = await reprocessStoredSnapshots({
    snapshots: [
      {
        id: 9,
        image_width: 1177,
        image_height: 707,
        live_data_sheet_id: 8,
        ocr_raw: {
          TextDetections: [
            detection("直播间成交金额", 24, 40, 144, 62),
            detection("￥5,795", 24, 66, 120, 96),
            detection("累计观看人数", 298, 114, 382, 133),
            detection("1,313", 298, 140, 350, 164),
            detection("千川消耗", 919, 99, 978, 118),
            detection("￥1,702.56", 920, 123, 1023, 148),
          ],
        },
      },
    ],
    async getSheet(id) {
      return id === 8 ? sheet : null;
    },
    async updateSnapshot(id, extracted) {
      updatedSnapshots.push([id, extracted]);
    },
    async updateSheet(id, metrics) {
      updatedSheets.push([id, metrics]);
    },
  });

  assert.equal(result.reprocessedSnapshots, 1);
  assert.equal(result.updatedSheets, 1);
  assert.equal(
    updatedSnapshots[0][1].metrics.qianchuanSpend.value,
    1702.56
  );
  assert.equal(
    updatedSheets[0][1].normalized_metrics.qianchuanSpend.value,
    1702.56
  );
});
