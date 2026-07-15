const assert = require("node:assert/strict");
const test = require("node:test");

const {
  readQianchuanDashboardSnapshot,
} = require("../extensions/qianchuan-material-capture/qianchuan-dashboard-bridge");

function fixture(lines) {
  return {
    title: "巨量千川",
    body: { innerText: lines.join("\n") },
    documentElement: { getAttribute() { return null; } },
  };
}

function fixtureWithLiveCommentStatus(lines, statusText) {
  return {
    ...fixture(lines),
    querySelector(selector) {
      if (selector === ".live-module .empty-content .empty-text" && statusText) {
        return { textContent: statusText };
      }
      return null;
    },
  };
}

test("全屏千川大盘读取 36 个原始字段并保留实际金额", () => {
  const pairs = [
    ["净成交订单数", "45"], ["净成交订单成本(元)", "41.96"], ["用户实际支付净成交金额(元)", "16,315.10"],
    ["净成交金额结算率", "94.93%"], ["净成交订单结算率", "95.74%"], ["1小时内退款订单数", "2"],
    ["1小时内退款金额(元)", "876.00"], ["1小时内退款率", "5.07%"], ["整体成交订单数", "47"],
    ["GPM(元)", "1,388.51"], ["观看成交转化率", "0.39%"], ["整体成交订单成本(元)", "40.18"],
    ["用户实际支付金额(元)", "17,191.10"], ["整体成交智能优惠券金额(元)", "73.90"], ["电商平台补贴金额(元)", "6.00"],
    ["整体未完结预售订单预估金额(元)", "0.00"], ["直播间退款金额(元)", "876.00"], ["直播间退款率", "5.07%"],
    ["实时在线人数", "80"], ["直播间整体曝光次数", "95,915"], ["曝光观看率(次数)", "12.91%"],
    ["直播间整体观看人数", "10,116"], ["直播间平均停留时长(整场)", "1分11秒"], ["直播间整体新增粉丝数", "90"],
    ["直播间评论次数", "423"], ["直播间商品曝光次数", "11,971"], ["直播间商品点击次数", "1,059"],
    ["分享次数", "13"], ["分享率", "0.10%"], ["打赏次数", "3"], ["点赞率", "8.79%"],
    ["整体消耗(元)", "1,888.40"], ["整体支付ROI", "9.15"], ["整体成交金额(元)", "17,271.00"],
    ["净成交ROI", "8.68"], ["净成交金额(元)", "16,395.00"],
  ];
  const snapshot = readQianchuanDashboardSnapshot(
    fixture(["开播时间：2026/07/13 16:09:34", ...pairs.flat()]),
    {
      pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=766&anchorId=1&aavid=2",
      capturedAt: "2026-07-13T12:00:00.000Z",
    }
  );

  assert.equal(snapshot.source, "qianchuan_dashboard");
  assert.equal(snapshot.context.liveRoomId, "766");
  assert.equal(snapshot.metrics.qianchuanNetPaidAmount.value, 16315.1);
  assert.equal(snapshot.metrics.qianchuanAvgStayDuration.value, 71);
  assert.equal(snapshot.metrics.qianchuanSpend.value, 1888.4);
  assert.equal(snapshot.completeness.requiredPresent, 36);
  assert.equal(snapshot.completeness.readyForStructuredImport, true);
});

test("全屏百分比无论 DOM 是否带百分号都保留百分数口径", () => {
  const snapshot = readQianchuanDashboardSnapshot(
    fixture(["净成交订单结算率", "100.00", "净成交金额结算率", "95.74%"]),
    { pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=766&aavid=2" }
  );

  assert.equal(snapshot.metrics.qianchuanNetOrderSettlementRate.value, 100);
  assert.equal(snapshot.metrics.qianchuanNetRevenueSettlementRate.value, 95.74);
});
test("未展示的全屏字段保留缺失而不是伪造零", () => {
  const snapshot = readQianchuanDashboardSnapshot(
    fixture(["净成交订单数", "0", "整体成交金额", "¥13,632"]),
    { pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=766" }
  );

  assert.equal(snapshot.metrics.qianchuanNetDealOrders.value, 0);
  assert.equal(snapshot.metrics.qianchuanGmv.value, 13632);
  assert.equal(snapshot.metrics.qianchuanSpend, undefined);
  assert.equal(snapshot.completeness.readyForStructuredImport, false);
});

test("直播评论模块明确提示未开播时保留可用于提前提交的状态", () => {
  const snapshot = readQianchuanDashboardSnapshot(
    fixtureWithLiveCommentStatus(["开播时间：2026/07/13 16:09:34"], "主播暂不在播"),
    { pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=766" }
  );

  assert.equal(snapshot.session.status, "not_live_observed");
  assert.deepEqual(snapshot.session.statusEvidence, {
    source: "live_comment_empty",
    text: "主播暂不在播",
  });
});

test("没有明确未开播提示时保持未知状态", () => {
  const snapshot = readQianchuanDashboardSnapshot(
    fixtureWithLiveCommentStatus(["开播时间：2026/07/13 16:09:34"], "暂无评论"),
    { pageUrl: "https://qianchuan.jinritemai.com/board-next?live_room_id=766" }
  );

  assert.equal(snapshot.session.status, "unknown");
  assert.equal(snapshot.session.statusEvidence, undefined);
});
