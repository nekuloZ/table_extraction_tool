const assert = require("node:assert/strict");
const test = require("node:test");

const { extractSnapshot, parseMetricValue } = require("../src/domain/extract-snapshot");
const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("../src/domain/qianchuan-metric-definitions");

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

test("真实千川 OCR 时长保留单位原文并转换为秒", () => {
  // 2026-09-20 actual Tencent receipt: cb3ee7b7...525e3c. Only the two relevant boxes.
  const result = extractSnapshot({ width: 3264, height: 1620,
    definitions: QIANCHUAN_METRIC_DEFINITIONS, detections: [
      detection("直播间平均停留时长(整场)", 170, 986, 494, 1029),
      detection("55秒", 278, 1038, 389, 1103),
    ] });
  assert.equal(result.metrics.qianchuanAvgStayDuration?.value, 55);
  assert.equal(result.metrics.qianchuanAvgStayDuration?.raw, "55秒");
  assert.equal(result.metrics.qianchuanAvgStayDuration?.kind, "duration");
});

test("时长合并 OCR 行不能只截取分钟首个数字或丢单位", () => {
  for (const [raw, expected] of [["55秒", 55], ["1分11秒", 71], ["1小时20分30秒", 4830], ["0秒", 0]]) {
    const result = extractSnapshot({ width: 3264, height: 1620,
      definitions: QIANCHUAN_METRIC_DEFINITIONS, detections: [
        detection(`直播间平均停留时长(整场)${raw}直播间整体新增粉丝数91`, 100, 200, 1800, 265),
      ] });
    assert.equal(result.metrics.qianchuanAvgStayDuration?.value, expected, raw);
    assert.equal(result.metrics.qianchuanAvgStayDuration?.raw, raw);
    assert.equal(result.metrics.qianchuanNewFans?.value, 91);
  }
});

test("duration 单位不能影响金额、人数或百分比解析", () => {
  for (const [raw, expected] of [["55秒", 55], ["2分钟", 120], ["1分11秒", 71], ["0秒", 0], ["0", 0], ["55.5", 55.5]]) {
    assert.deepEqual(parseMetricValue(raw, "duration"), { value: expected, raw, kind: "duration" });
  }
  for (const raw of ["", "—", "-", "55%", "55元", "¥55", "55万", "-5秒", "约55秒", "55秒后", "1:20", "1分2分", "55秒1分"]) {
    assert.equal(parseMetricValue(raw, "duration"), null, raw);
  }
  for (const kind of ["currency", "counter", "percentage"]) assert.equal(parseMetricValue("55秒", kind), null);
  assert.equal(parseMetricValue("￥1,082.49", "currency").value, 1082.49);
  assert.equal(parseMetricValue("9.48万", "counter").value, 94800);
  assert.equal(parseMetricValue("0.12%", "percentage").value, 0.12);
});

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

test("将渠道、商品和趋势 OCR 整理为结构化模块", () => {
  const result = extractSnapshot({
    detections: [
      detection(
        "●2026/06/21 14:03开始投放全域推广，故本场流量不区分自然/付费",
        38,
        238,
        383,
        255
      ),
      detection("直播推荐x", 596, 198, 659, 214),
      detection("短视频引流x", 669, 198, 743, 214),
      detection("近8小时", 805, 198, 849, 214),
      detection("14:03", 32, 481, 59, 504),
      detection("20:43", 778, 490, 807, 504),
      detection("渠道名称", 27, 550, 76, 567),
      detection("流量占比", 160, 551, 210, 567),
      detection("成交金额占比", 238, 551, 309, 567),
      detection("渠道千次观看成交", 343, 551, 436, 567),
      detection("渠道名称", 478, 551, 527, 567),
      detection("流量占比", 611, 551, 660, 567),
      detection("成交金额占比", 689, 551, 761, 567),
      detection("渠道千次观看成交", 794, 551, 886, 565),
      detection("直播推荐", 27, 572, 76, 588),
      detection("28.37%", 167, 572, 210, 588),
      detection("9.05%", 274, 572, 309, 588),
      detection("￥1,043.21", 388, 574, 437, 586),
      detection("抖音商城推荐", 477, 572, 550, 589),
      detection("7.40%", 625, 572, 660, 588),
      detection("8.06%", 724, 572, 761, 588),
      detection("￥3,557.24", 835, 574, 888, 586),
      detection("[华强北顶配吹风机]觅芬···", 86, 709, 264, 726),
      detection("近5分钟成交金额", 298, 710, 388, 726),
      detection("近5分钟商品点击次数", 478, 712, 589, 727),
      detection("累计成交金额", 680, 712, 751, 726),
      detection("未支付订单数", 780, 712, 852, 726),
      detection("￥340", 299, 730, 343, 749),
      detection("68", 477, 730, 500, 749),
      detection("￥3.52万", 680, 730, 740, 749),
      detection("2", 780, 731, 795, 749),
      detection("购物车序号1 库存1,603.62万", 79, 733, 233, 749),
    ],
    width: 1228,
    height: 767,
  });

  assert.deepEqual(result.modules.channels.table.rows, [
    {
      channel: "直播推荐",
      trafficShare: "28.37%",
      revenueShare: "9.05%",
      revenuePerThousand: "￥1,043.21",
    },
    {
      channel: "抖音商城推荐",
      trafficShare: "7.40%",
      revenueShare: "8.06%",
      revenuePerThousand: "￥3,557.24",
    },
  ]);
  assert.equal(
    result.modules.products.card.title,
    "[华强北顶配吹风机]觅芬···"
  );
  assert.equal(result.modules.products.card.stock, "1,603.62万");
  assert.equal(result.modules.products.card.metrics.recentClicks, "68");
  assert.equal(result.modules.products.card.metrics.totalRevenue, "￥3.52万");
  assert.deepEqual(result.modules.trend.summary.diagnostics, [
    "2026/06/21 14:03开始投放全域推广，故本场流量不区分自然/付费",
  ]);
  assert.equal(result.modules.trend.summary.timeRange, "近8小时");
  assert.deepEqual(result.modules.trend.summary.series, [
    "直播推荐",
    "短视频引流",
  ]);
  assert.deepEqual(result.modules.trend.summary.timeLabels, [
    "14:03",
    "20:43",
  ]);
});

test("指标位置不固定时仍可识别", () => {
  const result = extractSnapshot({
    detections: [
      detection("直播间成交金额", 30, 41, 149, 63),
      detection("￥971", 33, 67, 98, 94),
      detection("千川消耗", 722, 650, 779, 670),
      detection("￥297.35", 724, 676, 809, 700),
    ],
    width: 1334,
    height: 773,
  });

  assert.equal(result.metrics.qianchuanSpend.value, 297.35);
});

test("千川底部行被 OCR 合并时仍从标签后提取数值", () => {
  const result = extractSnapshot({
    detections: [
      detection(
        "点赞率0.12% 整体消耗(元)1,430.46 整体支付ROI3.70 整体成交金额(元)5,298.00 净成交ROI3.33 净成交金额(元)4,770.00",
        120,
        1632,
        3560,
        1740
      ),
    ],
    width: 3840,
    height: 1980,
    definitions: QIANCHUAN_METRIC_DEFINITIONS,
  });

  assert.equal(result.metrics.qianchuanLikesRate.value, 0.12);
  assert.equal(result.metrics.qianchuanSpend.value, 1430.46);
  assert.equal(result.metrics.qianchuanPaymentRoi.value, 3.7);
  assert.equal(result.metrics.qianchuanGmv.value, 5298);
  assert.equal(result.metrics.qianchuanNetRevenueRoi.value, 3.33);
  assert.equal(result.metrics.qianchuanNetRevenue.value, 4770);
});

test("千川底部行数值框轻微压住标签时仍能配对", () => {
  const result = extractSnapshot({
    detections: [
      detection("点赞率", 173, 895, 233, 923),
      detection("整体消耗(元)", 475, 897, 573, 925),
      detection("整体支付ROI", 795, 897, 895, 923),
      detection("整体成交金额(元)", 1098, 895, 1234, 925),
      detection("净成交ROI", 1444, 897, 1528, 923),
      detection("净成交金额(元)", 1750, 897, 1864, 925),
      detection("1,185.16", 460, 920, 587, 973),
      detection("9.88", 817, 925, 873, 969),
      detection("11,751.00", 1092, 925, 1238, 969),
      detection("9.88", 1460, 925, 1515, 969),
      detection("11,751.00", 1733, 922, 1881, 970),
    ],
    width: 2004,
    height: 1030,
    definitions: QIANCHUAN_METRIC_DEFINITIONS,
  });

  assert.equal(result.metrics.qianchuanSpend.value, 1185.16);
  assert.equal(result.metrics.qianchuanPaymentRoi.value, 9.88);
  assert.equal(result.metrics.qianchuanGmv.value, 11751);
  assert.equal(result.metrics.qianchuanNetRevenueRoi.value, 9.88);
  assert.equal(result.metrics.qianchuanNetRevenue.value, 11751);
});
