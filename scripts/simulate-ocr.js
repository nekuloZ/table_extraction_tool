const assert = require("node:assert/strict");
const { extractSnapshot } = require("../src/domain/extract-snapshot");

function detection(text, left, top, right, bottom, confidence = 100) {
  return {
    DetectedText: text,
    Confidence: confidence,
    Polygon: [
      { X: left, Y: top },
      { X: right, Y: top },
      { X: right, Y: bottom },
      { X: left, Y: bottom },
    ],
  };
}

const WIDTH = 1177;
const HEIGHT = 707;

// 情况 1：理想 OCR，千川消耗文字干净
const idealDetections = [
  detection("直播间成交金额", 20, 20, 130, 42),
  detection("¥5,795", 20, 50, 90, 80),
  detection("千次观看成交金额", 170, 20, 300, 42),
  detection("¥3,642.87", 170, 50, 260, 80),
  detection("成交人数", 340, 20, 410, 42),
  detection("86", 340, 50, 370, 80),
  detection("成交件数", 470, 20, 540, 42),
  detection("87", 470, 50, 500, 80),
  detection("观看-成交率(人数)", 600, 20, 720, 42),
  detection("6.55%", 600, 50, 660, 80),
  detection("商品点击-成交率(人数)", 780, 20, 930, 42),
  detection("22.05%", 780, 50, 860, 80),
  // 第二行
  detection("直播间成交金额（含异常交易）", 20, 110, 200, 132),
  detection("¥5,927", 20, 145, 90, 175),
  detection("累计观看人数", 230, 110, 330, 132),
  detection("1,313", 230, 145, 290, 175),
  detection("曝光次数", 400, 110, 470, 132),
  detection("3.26万", 400, 145, 470, 175),
  detection("退款金额", 570, 110, 640, 132),
  detection("¥455.4", 570, 145, 640, 175),
  detection("千川消耗", 800, 110, 870, 132),
  detection("¥1,702.56", 800, 145, 900, 175),
];

console.log("=== 情况 1：理想 OCR ===");
const ideal = extractSnapshot({
  detections: idealDetections,
  width: WIDTH,
  height: HEIGHT,
});
console.log("千川消耗:", ideal.metrics.qianchuanSpend);
console.log("直播间成交金额:", ideal.metrics.liveRevenue);
console.log("曝光次数:", ideal.metrics.exposureCount);
assert.equal(ideal.metrics.qianchuanSpend?.value, 1702.56);
assert.equal(ideal.metrics.liveRevenue?.value, 5795);

// 情况 2：千川消耗被图标污染
const pollutedDetections = [
  ...idealDetections.filter((d) => d.DetectedText !== "千川消耗"),
  detection("千川消耗⚙", 800, 110, 890, 132),
  detection("¥1,702.56", 800, 145, 900, 175),
];

console.log("\n=== 情况 2：千川消耗带图标 ⚙ ===");
const polluted = extractSnapshot({
  detections: pollutedDetections,
  width: WIDTH,
  height: HEIGHT,
});
console.log("千川消耗:", polluted.metrics.qianchuanSpend);

// 情况 3：值位置离 label 很远
const farValueDetections = [
  ...idealDetections.filter((d) => d.DetectedText !== "¥1,702.56"),
  detection("¥1,702.56", 800, 220, 900, 250),
];

console.log("\n=== 情况 3：值在 label 下方 88px 远处 ===");
const farValue = extractSnapshot({
  detections: farValueDetections,
  width: WIDTH,
  height: HEIGHT,
});
console.log("千川消耗:", farValue.metrics.qianchuanSpend);

console.log("\n如果情况 1 通过、情况 2 失败，说明 OCR 把图标也识别进去了。");
console.log("如果情况 3 失败，说明 label 和 value 的垂直距离超出了 65px 限制。");
