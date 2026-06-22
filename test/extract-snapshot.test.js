const assert = require("node:assert/strict");
const test = require("node:test");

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

const dashboardFixture = [
  detection("2", 1029, 26, 1043, 38),
  detection("直播间成交金额", 30, 41, 149, 63),
  detection("成交件数", 299, 38, 356, 58),
  detection("商品点击-成交率(人数)", 440, 40, 580, 58),
  detection("退款金额", 578, 40, 637, 58),
  detection("千川消耗", 722, 38, 779, 58),
  detection("累计观看人数", 864, 38, 946, 58),
  detection("￥971", 33, 67, 98, 94),
  detection("2", 299, 66, 316, 88),
  detection("1.12%", 440, 64, 501, 89),
  detection("￥0", 582, 64, 614, 88),
  detection("￥297.35", 724, 64, 809, 88),
  detection("7,008", 862, 64, 923, 90),
  detection("曝光次数", 297, 111, 356, 131),
  detection("观看-成交率(人数)", 534, 112, 643, 131),
  detection("观看-互动率(人数)", 768, 111, 878, 131),
  detection("2.01万", 299, 137, 361, 160),
  detection("0.03%", 534, 137, 605, 162),
  detection("0.84%", 770, 137, 841, 162),
  detection("成交金额", 1085, 194, 1142, 213),
  detection("在线人数", 1266, 192, 1321, 213),
  detection("￥0", 1085, 219, 1114, 239),
  detection("43", 1266, 219, 1292, 239),
  detection("进入人数", 1083, 293, 1142, 311),
  detection("离开人数", 1266, 293, 1321, 311),
  detection("320", 1085, 316, 1122, 338),
  detection("324", 1264, 316, 1303, 338),
  detection("全场流量结构", 31, 505, 135, 528),
  detection("直播推荐", 31, 544, 91, 564),
  detection("92.96%", 190, 544, 249, 564),
  detection("近5分钟商品点击次数", 555, 730, 710, 748),
];

test("按坐标配对核心指标并忽略孤立数字噪声", () => {
  const result = extractSnapshot({
    detections: dashboardFixture,
    width: 1334,
    height: 773,
  });

  assert.equal(result.metrics.liveRevenue.value, 971);
  assert.equal(result.metrics.dealItems.value, 2);
  assert.equal(result.metrics.clickConversionRate.value, 1.12);
  assert.equal(result.metrics.qianchuanSpend.value, 297.35);
  assert.equal(result.metrics.cumulativeViewers.value, 7008);
  assert.equal(result.metrics.exposureCount.value, 20100);
  assert.equal(result.metrics.viewConversionRate.value, 0.03);
  assert.equal(result.metrics.viewInteractionRate.value, 0.84);
});

test("提取右侧实时流量并保留其他模块文字", () => {
  const result = extractSnapshot({
    detections: dashboardFixture,
    width: 1334,
    height: 773,
  });

  assert.equal(result.metrics.realtimeRevenue.value, 0);
  assert.equal(result.metrics.onlineViewers.value, 43);
  assert.equal(result.metrics.enteredViewers.value, 320);
  assert.equal(result.metrics.leftViewers.value, 324);
  assert.ok(result.modules.channels.texts.includes("直播推荐"));
  assert.ok(result.modules.products.texts.includes("近5分钟商品点击次数"));
});

test("拆分同一 OCR 行中的复合标签并匹配各自数值", () => {
  const result = extractSnapshot({
    detections: [
      detection(
        "商品点击-成交率(人数) 曝光次数",
        622,
        34,
        793,
        51
      ),
      detection("22.14%", 621, 54, 692, 75),
      detection("30.25万", 741, 54, 811, 75),
      detection("曝光-观看率(次数)", 409, 96, 504, 115),
      detection("3.63%", 409, 116, 470, 137),
      detection("观看-成交率(人数)", 561, 96, 655, 115),
      detection("5.94%", 559, 117, 622, 137),
    ],
    width: 1228,
    height: 767,
  });

  assert.equal(result.metrics.clickConversionRate.value, 22.14);
  assert.equal(result.metrics.exposureCount.value, 302500);
  assert.equal(result.metrics.exposureViewRate.value, 3.63);
  assert.equal(result.metrics.viewConversionRate.value, 5.94);
});
