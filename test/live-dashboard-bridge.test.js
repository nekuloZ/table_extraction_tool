const test = require("node:test");
const assert = require("node:assert/strict");

const {
  readLiveDashboardSnapshot,
  shouldPublishLiveDashboardSnapshot,
} = require("../extensions/qianchuan-material-capture/live-dashboard-bridge.js");

function table(headers, rows) {
  return {
    querySelectorAll(selector) {
      if (selector === "thead th") {
        return headers.map((text) => ({ innerText: text }));
      }
      if (selector === "tbody tr") {
        return rows.map((cells) => ({
          querySelectorAll() {
            return cells.map((text) => ({ innerText: text }));
          },
        }));
      }
      return [];
    },
  };
}

function documentFixture({ bodyText, tables = [], liveBaseInfo = null }) {
  return {
    title: "直播大屏·专业版",
    body: { innerText: bodyText },
    documentElement: {
      getAttribute(name) {
        if (name !== "data-qianchuan-live-base-info" || !liveBaseInfo) return null;
        return JSON.stringify(liveBaseInfo);
      },
    },
    querySelectorAll(selector) {
      return selector === "table" ? tables : [];
    },
  };
}

test("罗盘快照生成不受采集时间影响的稳定指纹", () => {
  const document = documentFixture({
    bodyText: ["直播间成交金额", "¥5,795", "成交人数", "86"].join("\n"),
  });
  const first = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-fingerprint",
    capturedAt: "2026-07-18T04:00:00.000Z",
  });
  const second = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-fingerprint",
    capturedAt: "2026-07-18T04:00:01.000Z",
  });

  assert.ok(first.contentFingerprint);
  assert.equal(first.contentFingerprint, second.contentFingerprint);
});
test("读取直播大屏场次、核心指标和商品表格", () => {
  const document = documentFixture({
    bodyText: [
      "无线水泵工厂",
      "开播时间",
      "2026/07/10 08:07",
      "开播，共7小时54分钟",
      "直播间成交金额",
      "¥13,801",
      "成交人数",
      "33",
      "成交件数",
      "37",
      "平均在线人数",
      "44",
      "曝光-观看率(次数)",
      "26.88%",
      "人均观看时长",
      "51秒",
    ].join("\n"),
    tables: [
      table(
        [
          "商品信息",
          "到手价",
          "商品点击人数",
          "点击-成交转化率",
          "累计成交金额",
          "分钟最高成交金额",
          "累计成交件数",
        ],
        []
      ),
      table([], [["升级款水泵", "¥338", "232", "5.17%", "¥4,365.1", "¥676", "13"]]),
    ],
  });

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl:
      "https://compass.jinritemai.com/screen/live/talent?live_room_id=7660684114852383551",
    capturedAt: "2026-07-10T08:30:00.000Z",
  });

  assert.equal(snapshot.source, "compass_live_dashboard");
  assert.equal(snapshot.context.liveRoomId, "7660684114852383551");
  assert.equal(snapshot.session.roomName, "无线水泵工厂");
  assert.equal(snapshot.session.liveStartTime, "2026/07/10 08:07");
  assert.equal(snapshot.metrics.liveRevenue.value, 13801);
  assert.equal(snapshot.metrics.dealPeople.value, 33);
  assert.equal(snapshot.metrics.averageOnlineUsers.value, 44);
  assert.equal(snapshot.metrics.exposureViewRate.value, 0.2688);
  assert.equal(snapshot.metrics.averageWatchDuration.value, 51);
  assert.equal(snapshot.products.rows.length, 1);
  assert.equal(snapshot.products.rows[0].dealAmount.value, 4365.1);
  assert.equal(snapshot.completeness.requiredPresent, 5);
});

test("live_base_info 响应优先补齐真实下播时间和下播状态", () => {
  const document = documentFixture({
    bodyText: [
      "无线水泵厂商",
      "开播时间",
      "2026/07/10 19:59",
      "开播，共4小时1分钟",
      "直播间成交金额",
      "¥13,632",
    ].join("\n"),
    liveBaseInfo: {
      source: "qianchuan-material-capture-live-base-info",
      roomId: "7660867778835958571",
      liveStartTime: "2026/07/10 19:59:47",
      liveEndTime: "2026/07/11 00:00:44",
      liveStatus: 4,
    },
  });

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl:
      "https://compass.jinritemai.com/screen/live/talent?live_room_id=7660867778835958571",
  });

  assert.equal(snapshot.session.liveStartTime, "2026/07/10 19:59:47");
  assert.equal(snapshot.session.liveEndTime, "2026/07/11 00:00:44");
  assert.equal(snapshot.session.platformLiveStatus, 4);
  assert.equal(snapshot.session.status, "ended");
});

test("缺失指标保持缺失，不把页面没有展示的值伪造成零", () => {
  const document = documentFixture({
    bodyText: "无线水泵工厂\n开播时间\n2026/07/10 08:07\n直播间成交金额\n¥0",
  });

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl:
      "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-1",
    capturedAt: "2026-07-10T08:30:00.000Z",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 0);
  assert.equal(snapshot.metrics.dealPeople, undefined);
  assert.ok(snapshot.completeness.missing.includes("dealPeople"));
});

test("同一场次同一组值不重复发布，指标变化时发布新快照", () => {
  const previous = {
    source: "compass_live_dashboard",
    context: { liveRoomId: "room-1" },
    metrics: { liveRevenue: { value: 100 } },
    products: { rows: [] },
  };
  const unchanged = {
    ...previous,
    capturedAt: "2026-07-10T08:31:00.000Z",
  };
  const changed = {
    ...previous,
    metrics: { liveRevenue: { value: 101 } },
    capturedAt: "2026-07-10T08:32:00.000Z",
  };

  assert.equal(shouldPublishLiveDashboardSnapshot(previous, unchanged), false);
  assert.equal(shouldPublishLiveDashboardSnapshot(previous, changed), true);
});

test("普通成交金额不被含异常交易的同名前缀字段覆盖", () => {
  const document = documentFixture({
    bodyText: [
      "无线水泵工厂",
      "直播间成交金额（含异常交易）",
      "¥10,500",
      "直播间成交金额",
      "¥10,000",
      "成交人数",
      "27",
      "成交件数",
      "31",
      "平均在线人数",
      "44",
      "曝光-观看率(次数)",
      "26.88%",
    ].join("\n"),
  });
  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-prefix",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 10000);
  assert.equal(snapshot.metrics.liveRevenueWithAbnormal.value, 10500);
});
test("读取直播大屏完整经营指标组并支持实时在线人数", () => {
  const document = documentFixture({
    bodyText: [
      "直播间成交金额", "¥10,000",
      "直播间成交金额（含异常交易）", "¥10,500",
      "千次观看成交金额", "¥120.5",
      "成交人数", "27",
      "成交件数", "31",
      "观看-成交率(人数)", "0.08%",
      "商品点击-成交率(人数)", "2.5%",
      "累计观看人数", "166",
      "曝光次数", "562",
      "退款金额", "¥90",
      "千川消耗", "¥320",
      "实时在线人数", "27",
    ].join("\n"),
  });
  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-metrics",
  });
  assert.equal(snapshot.metrics.liveRevenueWithAbnormal.value, 10500);
  assert.equal(snapshot.metrics.gpm.value, 120.5);
  assert.equal(snapshot.metrics.cumulativeViewers.value, 166);
  assert.equal(snapshot.metrics.exposureCount.value, 562);
  assert.equal(snapshot.metrics.qianchuanSpend.value, 320);
  assert.equal(snapshot.metrics.averageOnlineUsers.value, 27);
  assert.equal(snapshot.metrics.productClickConversionRate.value, 0.025);
});

function metricElement(text, children = []) {
  const element = {
    innerText: text,
    textContent: text,
    children,
    parentElement: null,
    closest: () => null,
  };
  children.forEach((child) => {
    child.parentElement = element;
  });
  return element;
}

test("DOM 卡片优先于整页文本，避免重复指标串值", () => {
  const label = metricElement("直播间成交金额");
  const value = metricElement("¥876");
  const card = metricElement("直播间成交金额\n¥876", [label, value]);
  const document = documentFixture({
    bodyText: "直播间成交金额\n¥8\n直播间成交金额\n¥876",
  });
  const originalQuerySelectorAll = document.querySelectorAll;
  document.querySelectorAll = (selector) => {
    if (selector === "*") return [card, label, value];
    return originalQuerySelectorAll(selector);
  };

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-dom",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 876);
});
test("DOM 普通成交金额不匹配含异常交易前缀", () => {
  const abnormalLabel = metricElement("直播间成交金额（含异常交易）");
  const abnormalValue = metricElement("¥10,500");
  const abnormalCard = metricElement("直播间成交金额（含异常交易）\n¥10,500", [abnormalLabel, abnormalValue]);
  const normalLabel = metricElement("直播间成交金额");
  const normalValue = metricElement("¥10,000");
  const normalCard = metricElement("直播间成交金额\n¥10,000", [normalLabel, normalValue]);
  const document = documentFixture({ bodyText: "直播间成交金额（含异常交易）\n¥10,500\n直播间成交金额\n¥10,000" });
  const originalQuerySelectorAll = document.querySelectorAll;
  document.querySelectorAll = (selector) => {
    if (selector === "*") return [abnormalCard, abnormalLabel, abnormalValue, normalCard, normalLabel, normalValue];
    return originalQuerySelectorAll(selector);
  };

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-prefix-dom",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 10000);
  assert.equal(snapshot.metrics.liveRevenueWithAbnormal.value, 10500);
});
test("拆分金额文本节点仍读取完整金额", () => {
  const label = metricElement("直播间成交金额");
  const value = metricElement("¥2\n,090");
  const card = metricElement("直播间成交金额\n¥2\n,090", [label, value]);
  const document = documentFixture({ bodyText: "直播间成交金额\n¥2\n,090" });
  const originalQuerySelectorAll = document.querySelectorAll;
  document.querySelectorAll = (selector) => {
    if (selector === "*") return [card, label, value];
    return originalQuerySelectorAll(selector);
  };

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-split-amount",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 2090);
});
test("千分位成交金额旁的万字提示不参与数值换算", () => {
  const label = metricElement("直播间成交金额");
  const value = metricElement("¥\n1\n3\n,\n6\n3\n2\n万");
  const card = metricElement("直播间成交金额\n¥\n1\n3\n,\n6\n3\n2\n万", [label, value]);
  const document = documentFixture({ bodyText: "直播间成交金额\n¥13,632\n万" });
  const originalQuerySelectorAll = document.querySelectorAll;
  document.querySelectorAll = (selector) => {
    if (selector === "*") return [card, label, value];
    return originalQuerySelectorAll(selector);
  };

  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-wan-hint",
  });

  assert.equal(snapshot.metrics.liveRevenue.value, 13632);
});

test("真正的万级缩写仍按数值单位换算", () => {
  const document = documentFixture({
    bodyText: "累计观看人数\n2.98万",
  });
  const snapshot = readLiveDashboardSnapshot(document, {
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=room-wan-value",
  });

  assert.equal(snapshot.metrics.cumulativeViewers.value, 29800);
});