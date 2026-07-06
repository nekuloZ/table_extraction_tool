const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const request = require("supertest");

const {
  deriveMaterialMetrics,
  normalizeMaterialRecords,
  parseMaterialCsv,
} = require("../src/domain/qianchuan-materials");
const {
  createQianchuanMaterialService,
} = require("../src/services/qianchuan-material-service");
const {
  applyAssetPoolShares,
  buildAssetRows,
  buildScopeSummary,
  buildTrendPoints,
} = require("../src/services/qianchuan-material-analytics");
const {
  buildMaterialAssetsResponse,
  normalizeAssetScope,
} = require("../src/services/qianchuan-material-query");
const {
  assertCaptureTaskUploadable,
  buildCaptureTaskDraft,
  hashCaptureToken,
  normalizeMaterialLinkInput,
} = require("../src/services/qianchuan-material-tasks");
const {
  createQianchuanMaterialsRouter,
} = require("../src/routes/qianchuan-materials");
const { createApp } = require("../src/app");

function createMemoryRepository({
  sheetOverrides = {},
  extraSheets = [],
  linkOverrides = {},
} = {}) {
  const sheet = {
    id: 7,
    live_data_sheet_id: 17,
    business_date: "2026-06-29",
    room_name: "吹风机直播间",
    host_name: "小颖",
    account_name: "小号",
    operator_name: "陈豪",
    start_minute: null,
    end_minute: null,
    ...sheetOverrides,
  };
  const sheets = [sheet, ...extraSheets];
  let nextTaskId = 1;
  let nextBatchId = 1;
  let nextTabSnapshotId = 1;
  let nextAssetSnapshotId = 1;
  const tasks = [];
  const batches = [];
  const tabSnapshots = [];
  const assetSnapshots = [];
  const items = assetSnapshots;
  const links = [
    {
      id: 1,
      room_name: sheet.room_name,
      account_name: sheet.account_name,
      qianchuan_url:
        "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
      updated_at: "2026-06-29T08:00:00.000Z",
      ...linkOverrides,
    },
  ];

  return {
    tasks,
    batches,
    tabSnapshots,
    assetSnapshots,
    items,

    async getQianchuanSheet(id) {
      return sheets.find((entry) => Number(entry.id) === Number(id)) || null;
    },

    async listCaptureTasksByBusinessDate(businessDate) {
      if (String(businessDate) !== sheet.business_date) return [];
      const latestBatch = batches[batches.length - 1] || null;
      return sheets.map((entry) => ({
        ...entry,
        qianchuan_url: links[0].qianchuan_url,
        latest_batch_id: latestBatch?.id || null,
        latest_captured_at: latestBatch?.created_at || null,
        latest_summary: latestBatch?.summary || {},
        latest_total_items: latestBatch?.total_items || 0,
      }));
    },

    async getMaterialLink({ roomName, accountName }) {
      return (
        links.find(
          (link) =>
            link.room_name === roomName && link.account_name === accountName
        ) || null
      );
    },

    async upsertMaterialLink({ roomName, accountName, qianchuanUrl }) {
      const existing = links.find(
        (link) => link.room_name === roomName && link.account_name === accountName
      );
      if (existing) {
        existing.qianchuan_url = qianchuanUrl;
        return existing;
      }
      const link = {
        id: links.length + 1,
        room_name: roomName,
        account_name: accountName,
        qianchuan_url: qianchuanUrl,
        updated_at: "2026-06-29T08:00:00.000Z",
      };
      links.push(link);
      return link;
    },

    async listBySheetId(qianchuanDataSheetId) {
      const relatedBatches = batches.filter(
        (batch) =>
          Number(batch.qianchuan_data_sheet_id) === Number(qianchuanDataSheetId)
      );
      const batchIds = new Set(relatedBatches.map((batch) => batch.id));
      return {
        batches: relatedBatches,
        tabSnapshots: tabSnapshots.filter((item) => batchIds.has(item.batch_id)),
        assetSnapshots: assetSnapshots.filter((item) =>
          batchIds.has(item.batch_id)
        ),
        items: assetSnapshots.filter((item) => batchIds.has(item.batch_id)),
      };
    },

    async listByScope({ fromDate, toDate, roomName = "", accountName = "", tabType = "all" }) {
      const relatedBatches = batches.filter((batch) => {
        if (String(batch.business_date) < String(fromDate)) return false;
        if (String(batch.business_date) > String(toDate)) return false;
        if (roomName && batch.room_name !== roomName) return false;
        if (accountName && batch.account_name !== accountName) return false;
        return true;
      });
      const batchIds = new Set(relatedBatches.map((batch) => batch.id));
      const withBatchContext = (item) => {
        const batch = batches.find((entry) => entry.id === item.batch_id);
        return {
          ...item,
          business_date: batch.business_date,
          room_name: batch.room_name,
          host_name: batch.host_name,
          account_name: batch.account_name,
          operator_name: batch.operator_name,
          captured_at: batch.captured_at || batch.created_at,
          batch_summary: batch.summary,
        };
      };
      return {
        batches: relatedBatches,
        tabSnapshots: tabSnapshots
          .filter((item) => batchIds.has(item.batch_id))
          .filter((item) => tabType === "all" || item.tab_type === tabType)
          .map(withBatchContext),
        assetSnapshots: assetSnapshots
          .filter((item) => batchIds.has(item.batch_id))
          .filter((item) => tabType === "all" || item.tab_type === tabType)
          .map(withBatchContext),
        items: assetSnapshots
          .filter((item) => batchIds.has(item.batch_id))
          .filter((item) => tabType === "all" || item.tab_type === tabType)
          .map(withBatchContext),
      };
    },

    async createCaptureTask(input) {
      const task = {
        id: nextTaskId,
        qianchuan_data_sheet_id: input.qianchuanDataSheetId,
        token_hash: input.tokenHash,
        requested_tabs: input.requestedTabs,
        status: "pending",
        expires_at: input.expiresAt,
        completed_at: null,
        error_message: null,
      };
      nextTaskId += 1;
      tasks.push(task);
      return task;
    },

    async getCaptureTaskByTokenHash(tokenHash) {
      const task = tasks.find((item) => item.token_hash === tokenHash);
      return task
        ? {
            ...task,
            business_date: sheet.business_date,
            room_name: sheet.room_name,
            host_name: sheet.host_name,
            account_name: sheet.account_name,
            operator_name: sheet.operator_name,
          }
        : null;
    },

    async markCaptureTaskCompleted(id) {
      const task = tasks.find((item) => Number(item.id) === Number(id));
      task.status = "completed";
      task.completed_at = new Date("2026-06-29T10:00:00.000Z");
      return task;
    },

    async markCaptureTaskFailed(id, message) {
      const task = tasks.find((item) => Number(item.id) === Number(id));
      task.status = "failed";
      task.error_message = message;
      return task;
    },

    async findBatchByTaskAndTab({
      captureTaskId = null,
      executorCaptureTaskId = null,
      tabType,
    }) {
      return (
        batches.find((batch) => {
          const hasTab = tabSnapshots.some(
            (snapshot) =>
              snapshot.batch_id === batch.id && snapshot.tab_type === tabType
          );
          if (!hasTab || batch.status !== "completed") return false;
          if (
            Number.isInteger(Number(captureTaskId)) &&
            Number(captureTaskId) > 0
          ) {
            return Number(batch.capture_task_id) === Number(captureTaskId);
          }
          if (
            Number.isInteger(Number(executorCaptureTaskId)) &&
            Number(executorCaptureTaskId) > 0
          ) {
            return (
              Number(batch.executor_capture_task_id) ===
              Number(executorCaptureTaskId)
            );
          }
          return false;
        }) || null
      );
    },

    async findBatchByImportFingerprint(fingerprint) {
      return (
        batches.find(
          (batch) =>
            batch.status === "completed" &&
            batch.raw_payload?.importFingerprint === fingerprint
        ) || null
      );
    },

    async createBatchWithSnapshots(input) {
      const batch = {
        id: nextBatchId,
        qianchuan_data_sheet_id: input.qianchuanDataSheetId,
        live_data_sheet_id: input.liveDataSheetId,
        capture_task_id: input.captureTaskId,
        executor_capture_task_id: input.executorCaptureTaskId,
        business_date: input.businessDate,
        room_name: input.roomName,
        host_name: input.hostName,
        account_name: input.accountName,
        operator_name: input.operatorName,
        tab_type: input.tabType,
        source: input.source,
        status: "completed",
        total_items: input.totalItems || input.assetSnapshots?.length || 0,
        summary: input.summary,
        raw_payload: input.rawPayload,
        captured_at: input.capturedAt || null,
        created_at: new Date(
          input.capturedAt ||
            input.rawPayload?.capturedAt ||
            "2026-06-29T09:00:00.000Z"
        ),
      };
      nextBatchId += 1;
      batches.push(batch);

      const withBatchContext = (row) => ({
        ...row,
        business_date: batch.business_date,
        room_name: batch.room_name,
        host_name: batch.host_name,
        account_name: batch.account_name,
        operator_name: batch.operator_name,
        captured_at: batch.captured_at || batch.created_at,
        batch_summary: batch.summary,
      });

      const tabRows = (input.tabSnapshots || []).map((snapshot) => {
        const row = {
          id: nextTabSnapshotId,
          batch_id: batch.id,
          tab_type: snapshot.tabType,
          title: snapshot.title || "",
          total_items: snapshot.totalItems || 0,
          impressions: snapshot.impressions,
          clicks: snapshot.clicks,
          click_rate: snapshot.clickRate,
          conversion_rate: snapshot.conversionRate,
          orders: snapshot.orders,
          revenue: snapshot.revenue,
          revenue_share: snapshot.revenueShare,
          spend: snapshot.spend,
          spend_share: snapshot.spendShare,
          pay_roi: snapshot.payRoi,
          average_order_value: snapshot.averageOrderValue,
          cost_per_order: snapshot.costPerOrder,
          thousand_impression_revenue: snapshot.thousandImpressionRevenue,
          thousand_impression_orders: snapshot.thousandImpressionOrders,
          net_roi: snapshot.netRoi,
          one_hour_refund_rate: snapshot.oneHourRefundRate,
          raw_summary: snapshot.rawSummary,
          raw_row: snapshot.rawRow,
        };
        nextTabSnapshotId += 1;
        tabSnapshots.push(row);
        return withBatchContext(row);
      });

      const assetRows = (input.assetSnapshots || []).map((snapshot) => {
        const row = {
          id: nextAssetSnapshotId,
          batch_id: batch.id,
          tab_type: snapshot.tabType,
          asset_type: snapshot.assetType || snapshot.tabType,
          material_id: snapshot.materialId,
          title: snapshot.title,
          impressions: snapshot.impressions,
          clicks: snapshot.clicks,
          click_rate: snapshot.clickRate,
          conversion_rate: snapshot.conversionRate,
          orders: snapshot.orders,
          revenue: snapshot.revenue,
          revenue_share: snapshot.revenueShare,
          spend: snapshot.spend,
          spend_share: snapshot.spendShare,
          pay_roi: snapshot.payRoi,
          average_order_value: snapshot.averageOrderValue,
          cost_per_order: snapshot.costPerOrder,
          thousand_impression_revenue: snapshot.thousandImpressionRevenue,
          thousand_impression_orders: snapshot.thousandImpressionOrders,
          net_roi: snapshot.netRoi,
          one_hour_refund_rate: snapshot.oneHourRefundRate,
          raw_row: snapshot.rawRow,
        };
        nextAssetSnapshotId += 1;
        assetSnapshots.push(row);
        return withBatchContext(row);
      });

      return {
        batch,
        tabSnapshots: tabRows,
        assetSnapshots: assetRows,
        items: assetRows,
      };
    },

    async createBatchWithItems(input) {
      return this.createBatchWithSnapshots({
        ...input,
        totalItems: input.items.length,
        tabSnapshots: [
          {
            tabType: input.tabType,
            title: input.tabType === "live_room" ? "直播间画面" : "",
            totalItems: input.summary?.totalItems || input.items.length,
            impressions: input.summary?.totalImpressions,
            clicks: input.summary?.totalClicks,
            orders: input.summary?.totalOrders,
            revenue: input.summary?.totalRevenue,
            spend: input.summary?.totalSpend,
            payRoi: input.summary?.payRoi,
            rawSummary: input.summary,
            rawRow: input.summary,
          },
        ],
        assetSnapshots:
          input.tabType === "live_room"
            ? []
            : input.items.map((item) => ({
                ...item,
                assetType: item.tabType || input.tabType || "video",
              })),
      });
    },
  };
}

test("千川素材 CSV 可以标准化成系统字段", () => {
  const csv = [
    "标题,素材ID,展现,点击,点击率,转化率,成交订单,成交金额,消耗,支付ROI,净成交ROI,1小时退款率",
    '"看哈这水压！"|7644889236895678498|3,641|145|3.98%|1.38%|2|1,076.00|138.16|7.79|0.00|100.00%',
  ].join("\n");

  const records = normalizeMaterialRecords(parseMaterialCsv(csv), {
    tabType: "video",
  });

  assert.equal(records.length, 1);
  assert.equal(records[0].materialId, "7644889236895678498");
  assert.equal(records[0].impressions, 3641);
  assert.equal(records[0].revenue, 1076);
  assert.equal(records[0].spend, 138.16);
  assert.equal(records[0].oneHourRefundRate, 100);
});

test("千川素材接收插件按固定列位抽取后的标准字段", () => {
  const records = normalizeMaterialRecords(
    [
      {
        materialId: "7645249397158756404",
        title:
          "黄再挑水了！这无线水泵油不要电不要油，去水里就抽 双倍续航超大电...",
        impressions: "18,064",
        clicks: "5,553",
        revenueShare: "12.50%",
        spend: "142.87",
        spendShare: "8.21%",
        averageOrderValue: "538.00",
        costPerOrder: "71.44",
        thousandImpressionRevenue: "59.57",
        thousandImpressionOrders: "0.11",
      },
    ],
    { tabType: "video" }
  );

  assert.equal(records.length, 1);
  assert.equal(records[0].materialId, "7645249397158756404");
  assert.match(records[0].title, /黄再挑水了/);
  assert.equal(records[0].impressions, 18064);
  assert.equal(records[0].clicks, 5553);
  assert.equal(records[0].revenueShare, 12.5);
  assert.equal(records[0].spend, 142.87);
  assert.equal(records[0].spendShare, 8.21);
  assert.equal(records[0].averageOrderValue, 538);
  assert.equal(records[0].costPerOrder, 71.44);
  assert.equal(records[0].thousandImpressionRevenue, 59.57);
  assert.equal(records[0].thousandImpressionOrders, 0.11);
});

test("千川素材支持千川 DOM 表头里的整体字段别名", () => {
  const [record] = normalizeMaterialRecords(
    [
      {
        title: "看哈这水压！",
        materialId: "7644889236895678498",
        "整体展现次数": "10,000",
        "整体点击次数": "500",
        "整体成交订单数": "20",
        "整体成交金额(元)": "4,000.00",
        "整体成交金额占比": "25.50%",
        "整体消耗(元)": "800.00",
        "整体消耗占比": "40.25%",
        "整体支付ROI": "5.00",
        "整体成交订单成本(元)": "40.00",
        "1小时内退款率": "7.50%",
      },
    ],
    { tabType: "video" }
  );

  assert.equal(record.materialId, "7644889236895678498");
  assert.equal(record.impressions, 10000);
  assert.equal(record.clicks, 500);
  assert.equal(record.orders, 20);
  assert.equal(record.revenue, 4000);
  assert.equal(record.revenueShare, 25.5);
  assert.equal(record.spend, 800);
  assert.equal(record.spendShare, 40.25);
  assert.equal(record.payRoi, 5);
  assert.equal(record.costPerOrder, 40);
  assert.equal(record.averageOrderValue, 200);
  assert.equal(record.thousandImpressionRevenue, 400);
  assert.equal(record.thousandImpressionOrders, 2);
  assert.equal(record.oneHourRefundRate, 7.5);
});

test("千川素材派生字段以基础指标重算，覆盖抓取到的旧值", () => {
  const [record] = normalizeMaterialRecords(
    [
      {
        materialId: "7644889236895678498",
        title: "5月24日成片2.mp4",
        impressions: "1,486",
        clicks: "81",
        clickRate: "99.00%",
        conversionRate: "99.00%",
        orders: "3",
        revenue: "1,332",
        revenueShare: "1.00%",
        spend: "93.80",
        spendShare: "1.00%",
        payRoi: "99.00",
        averageOrderValue: "1,282",
        costPerOrder: "63.12",
        thousandImpressionRevenue: "1",
        thousandImpressionOrders: "1",
      },
    ],
    { tabType: "video" }
  );

  assert.equal(record.clickRate, 5.4509);
  assert.equal(record.conversionRate, 3.7037);
  assert.equal(record.payRoi, 14.2004);
  assert.equal(record.averageOrderValue, 444);
  assert.equal(record.costPerOrder, 31.27);
  assert.equal(record.thousandImpressionRevenue, 896.37);
  assert.equal(record.thousandImpressionOrders, 2.0188);

  const withBatchShare = deriveMaterialMetrics(record, {
    totalRevenue: 2208,
    totalSpend: 275.64,
  });
  assert.equal(withBatchShare.revenueShare, 60.3261);
  assert.equal(withBatchShare.spendShare, 34.0299);
});

test("千川素材分析工具按累计抓取生成增量、资产池占比和范围汇总", () => {
  const items = [
    {
      assetKey: "video:room:account:id:v1",
      assetType: "video",
      assetLabel: "视频 A",
      tabType: "video",
      roomName: "水泵直播间",
      accountName: "小号",
      materialId: "v1",
      title: "视频 A",
      capturedAt: "2026-07-03T10:00:00.000Z",
      impressions: 100,
      clicks: 10,
      orders: 1,
      revenue: 100,
      spend: 10,
    },
    {
      assetKey: "video:room:account:id:v1",
      assetType: "video",
      assetLabel: "视频 A",
      tabType: "video",
      roomName: "水泵直播间",
      accountName: "小号",
      materialId: "v1",
      title: "视频 A",
      capturedAt: "2026-07-03T10:30:00.000Z",
      impressions: 150,
      clicks: 18,
      orders: 2,
      revenue: 220,
      spend: 30,
    },
    {
      assetKey: "live_room:room:account",
      assetType: "live_room",
      assetLabel: "直播间画面",
      tabType: "live_room",
      roomName: "水泵直播间",
      accountName: "小号",
      title: "直播间画面",
      capturedAt: "2026-07-03T10:00:00.000Z",
      impressions: 200,
      clicks: 20,
      orders: 1,
      revenue: 50,
      spend: 5,
    },
    {
      assetKey: "live_room:room:account",
      assetType: "live_room",
      assetLabel: "直播间画面",
      tabType: "live_room",
      roomName: "水泵直播间",
      accountName: "小号",
      title: "直播间画面",
      capturedAt: "2026-07-03T10:30:00.000Z",
      impressions: 260,
      clicks: 26,
      orders: 2,
      revenue: 150,
      spend: 15,
    },
  ];

  const assets = applyAssetPoolShares(buildAssetRows(items));
  const videoAsset = assets.find((asset) => asset.assetType === "video");
  const liveRoomAsset = assets.find((asset) => asset.assetType === "live_room");

  assert.equal(videoAsset.delta.spend, 20);
  assert.equal(videoAsset.delta.revenue, 120);
  assert.equal(videoAsset.latest.spend, 30);
  assert.equal(videoAsset.latest.revenue, 220);
  assert.equal(videoAsset.latest.spendShare, 66.6667);
  assert.equal(videoAsset.latest.revenueShare, 59.4595);
  assert.equal(liveRoomAsset.latest.spendShare, 33.3333);
  assert.equal(liveRoomAsset.latest.revenueShare, 40.5405);

  const trendPoints = buildTrendPoints([
    {
      id: 1,
      capturedAt: "2026-07-03T10:00:00.000Z",
      roomName: "水泵直播间",
      accountName: "小号",
      tabType: "video",
      summary: { totalSpend: 10, totalRevenue: 100 },
    },
    {
      id: 2,
      capturedAt: "2026-07-03T10:30:00.000Z",
      roomName: "水泵直播间",
      accountName: "小号",
      tabType: "video",
      summary: { totalSpend: 30, totalRevenue: 220 },
    },
    {
      id: 3,
      capturedAt: "2026-07-03T10:00:00.000Z",
      roomName: "水泵直播间",
      accountName: "小号",
      tabType: "live_room",
      summary: { totalSpend: 5, totalRevenue: 50 },
    },
    {
      id: 4,
      capturedAt: "2026-07-03T10:30:00.000Z",
      roomName: "水泵直播间",
      accountName: "小号",
      tabType: "live_room",
      summary: { totalSpend: 15, totalRevenue: 150 },
    },
  ]);

  assert.equal(trendPoints[1].spend, 0);
  assert.equal(trendPoints[2].spend, 20);
  assert.equal(trendPoints[3].spend, 10);

  const summary = buildScopeSummary(assets, trendPoints);
  assert.equal(summary.totalSpend, 45);
  assert.equal(summary.totalRevenue, 370);
  assert.equal(summary.payRoi, 8.2222);
  assert.equal(summary.videoSpend, 30);
  assert.equal(summary.liveRoomSpend, 15);
});

test("千川素材查询工具组装范围、资产分层和全量占比分母", () => {
  const scope = normalizeAssetScope(
    {
      date: "2026-07-03",
      roomName: " 水泵直播间 ",
      accountName: " 小号 ",
      tabType: "直播间画面",
    },
    () => new Date("2026-07-04T00:00:00.000Z")
  );

  assert.deepEqual(scope, {
    fromDate: "2026-06-27",
    toDate: "2026-07-03",
    roomName: "水泵直播间",
    accountName: "小号",
    tabType: "live_room",
  });

  const liveItems = [
    {
      id: 1,
      batch_id: 1,
      tab_type: "live_room",
      room_name: "水泵直播间",
      account_name: "小号",
      title: "直播间画面",
      created_at: "2026-07-03T10:00:00.000Z",
      revenue: 50,
      spend: 10,
    },
    {
      id: 2,
      batch_id: 2,
      tab_type: "live_room",
      room_name: "水泵直播间",
      account_name: "小号",
      title: "直播间画面",
      created_at: "2026-07-03T10:30:00.000Z",
      revenue: 150,
      spend: 30,
    },
  ];
  const videoItems = [
    {
      id: 3,
      batch_id: 3,
      tab_type: "video",
      room_name: "水泵直播间",
      account_name: "小号",
      material_id: "video-a",
      title: "视频 A",
      created_at: "2026-07-03T10:00:00.000Z",
      revenue: 100,
      spend: 10,
    },
    {
      id: 4,
      batch_id: 4,
      tab_type: "video",
      room_name: "水泵直播间",
      account_name: "小号",
      material_id: "video-a",
      title: "视频 A",
      created_at: "2026-07-03T10:30:00.000Z",
      revenue: 400,
      spend: 40,
    },
  ];
  const response = buildMaterialAssetsResponse({
    scope,
    result: {
      batches: [
        {
          id: 1,
          business_date: "2026-07-03",
          room_name: "水泵直播间",
          account_name: "小号",
          tab_type: "live_room",
          summary: { totalRevenue: 50, totalSpend: 10 },
          created_at: "2026-07-03T10:00:00.000Z",
        },
        {
          id: 2,
          business_date: "2026-07-03",
          room_name: "水泵直播间",
          account_name: "小号",
          tab_type: "live_room",
          summary: { totalRevenue: 150, totalSpend: 30 },
          created_at: "2026-07-03T10:30:00.000Z",
        },
      ],
      items: liveItems,
    },
    poolResult: {
      batches: [],
      items: [...liveItems, ...videoItems],
    },
  });

  assert.equal(response.assets.length, 1);
  assert.equal(response.liveRoomAssets.length, 1);
  assert.equal(response.videoAssets.length, 0);
  assert.equal(response.aigcAssets.length, 0);
  assert.equal(response.liveRoomAssets[0].latest.revenue, 150);
  assert.equal(response.liveRoomAssets[0].latest.spend, 30);
  assert.equal(response.liveRoomAssets[0].latest.revenueShare, 27.2727);
  assert.equal(response.liveRoomAssets[0].latest.spendShare, 42.8571);
});

test("直播间画面按账号级资产处理，不保留伪素材 ID", () => {
  const records = normalizeMaterialRecords(
    [
      {
        materialId: "live_room:fake-hash",
        title: "",
        impressions: "18,989",
        clicks: "1,316",
        spend: "352.79",
        revenue: "3,570.00",
      },
    ],
    { tabType: "live_room" }
  );

  assert.equal(records.length, 1);
  assert.equal(records[0].tabType, "live_room");
  assert.equal(records[0].materialId, null);
  assert.equal(records[0].title, "直播间画面");
  assert.equal(records[0].impressions, 18989);
});

test("千川素材整数指标遇到误采集的小数比例时置空", () => {
  const records = normalizeMaterialRecords(
    [
      {
        materialId: "live_room:fake-hash",
        title: "直播间画面",
        impressions: "1.31万",
        clicks: "23.42",
        orders: "0.02",
        revenue: "3,570.00",
        spend: "352.79",
      },
    ],
    { tabType: "live_room" }
  );

  assert.equal(records.length, 1);
  assert.equal(records[0].impressions, 13100);
  assert.equal(records[0].clicks, null);
  assert.equal(records[0].orders, null);
  assert.equal(records[0].revenue, 3570);
});

test("千川素材任务工具归一化链接、token 草稿和上传状态", () => {
  const link = normalizeMaterialLinkInput({
    roomName: " 水泵直播间 ",
    accountName: " 小号 ",
    qianchuanUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
  });
  assert.deepEqual(link, {
    roomName: "水泵直播间",
    accountName: "小号",
    qianchuanUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
  });

  assert.throws(
    () =>
      normalizeMaterialLinkInput({
        roomName: "水泵直播间",
        accountName: "小号",
        qianchuanUrl: "http://qianchuan.jinritemai.com/uni-prom/detail",
      }),
    /千川推广页链接必须是 https/
  );

  const now = () => new Date("2026-06-29T08:00:00.000Z");
  const draft = buildCaptureTaskDraft({
    sheet: { id: 7 },
    input: { tabs: ["直播间画面", "aigc"], ttlMinutes: 2 },
    now,
  });

  assert.equal(draft.token.length > 20, true);
  assert.equal(
    draft.repositoryInput.tokenHash,
    hashCaptureToken(draft.token)
  );
  assert.notEqual(draft.repositoryInput.tokenHash, draft.token);
  assert.deepEqual(draft.repositoryInput.requestedTabs, ["live_room", "aigc"]);
  assert.equal(
    draft.repositoryInput.expiresAt.toISOString(),
    "2026-06-29T08:10:00.000Z"
  );

  assert.doesNotThrow(() =>
    assertCaptureTaskUploadable(
      { expires_at: "2026-06-29T08:10:00.000Z", status: "pending" },
      now
    )
  );
  assert.throws(
    () => assertCaptureTaskUploadable(null, now),
    (error) => error.status === 404 && /token 无效/.test(error.message)
  );
  assert.throws(
    () =>
      assertCaptureTaskUploadable(
        { expires_at: "2026-06-29T07:59:00.000Z", status: "pending" },
        now
      ),
    (error) => error.status === 410 && /已过期/.test(error.message)
  );
  assert.throws(
    () =>
      assertCaptureTaskUploadable(
        { expires_at: "2026-06-29T08:10:00.000Z", status: "failed" },
        now
      ),
    (error) => error.status === 409 && /不可继续上传/.test(error.message)
  );
});

test("千川素材任务列表会先同步当天千川数据单", async () => {
  const repository = createMemoryRepository();
  const ensuredDates = [];
  const service = createQianchuanMaterialService({
    repository,
    ensureDataSheets: async (businessDate) => {
      ensuredDates.push(businessDate);
    },
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  const result = await service.listCaptureTasks("2026-06-29");

  assert.deepEqual(ensuredDates, ["2026-06-29"]);
  assert.equal(result.businessDate, "2026-06-29");
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].roomName, "吹风机直播间");
});

test("浏览器扩展 token 上传后保存素材批次和明细", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  const task = await service.createCaptureTask({
    qianchuanDataSheetId: 7,
    tabs: ["video"],
  });
  assert.equal(
    task.qianchuanUrl,
    "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860"
  );
  const result = await service.uploadByToken(task.token, {
    tabType: "video",
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "7644889236895678498",
        展现: "3,641",
        点击: "145",
        成交订单: "2",
        成交金额: "1,076.00",
        成交金额占比: "18.50%",
        消耗: "138.16",
        消耗占比: "12.35%",
        支付ROI: "99.00",
        客单价: "1,282.00",
        成交订单成本: "63.12",
        千次展现成交金额: "1.00",
        千次展现成交订单: "1.00",
      },
    ],
  });

  assert.equal(result.task.status, "completed");
  assert.equal(result.batches[0].summary.totalItems, 1);
  assert.equal(result.batches[0].summary.totalRevenue, 1076);
  assert.equal(repository.items[0].material_id, "7644889236895678498");
  assert.equal(repository.items[0].revenue_share, 18.5);
  assert.equal(repository.items[0].spend_share, 12.35);
  assert.equal(repository.items[0].pay_roi, 7.7881);
  assert.equal(repository.items[0].average_order_value, 538);
  assert.equal(repository.items[0].cost_per_order, 69.08);
  assert.equal(repository.items[0].thousand_impression_revenue, 295.52);
  assert.equal(repository.items[0].thousand_impression_orders, 0.5493);

  const duplicateResult = await service.uploadByToken(task.token, {
    tabType: "video",
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "7644889236895678498",
        展现: "3,641",
        点击: "145",
        成交订单: "2",
        成交金额: "1,076.00",
        消耗: "138.16",
      },
    ],
  });
  assert.equal(duplicateResult.batches[0].id, result.batches[0].id);
  assert.equal(repository.batches.length, 1);
  assert.equal(repository.items.length, 1);

  await service.uploadByToken(task.token, {
    tabType: "live_room",
    records: [
      {
        标题: "直播间画面素材",
        素材ID: "live-room-1",
        展现: "100",
        点击: "20",
        消耗: "10.00",
      },
    ],
  });

  const legacySheetList = await service.listBySheetId(7);
  assert.equal(legacySheetList.batches.length, 0);
  assert.equal(legacySheetList.items.length, 0);

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });
  assert.equal(assets.summary.totalAssets, 2);
  assert.equal(assets.liveRoomAssets.length, 1);
  assert.equal(assets.videoAssets.length, 1);
  assert.equal(assets.liveRoomAssets[0].assetKey, "live_room:吹风机直播间:小号");
  assert.equal(assets.liveRoomAssets[0].latest.materialId, null);
  assert.equal(assets.videoAssets[0].latest.materialId, "7644889236895678498");
});

test("素材自动入库按账号开播窗口匹配，不按单个主播块拒绝", async () => {
  const repository = createMemoryRepository({
    sheetOverrides: {
      id: 7,
      business_date: "2026-07-03",
      room_name: "水泵直播间",
      host_name: "kimi",
      account_name: "大号",
      start_minute: 960,
      end_minute: 1200,
    },
    extraSheets: [
      {
        id: 8,
        live_data_sheet_id: 18,
        business_date: "2026-07-03",
        room_name: "水泵直播间",
        host_name: "titi",
        account_name: "大号",
        operator_name: "陈欣怡",
        start_minute: 1200,
        end_minute: 1440,
      },
    ],
    linkOverrides: {
      room_name: "水泵直播间",
      account_name: "大号",
      qianchuan_url:
        "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1867622314843737",
    },
  });
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-07-03T08:00:00.000Z"),
  });

  await service.importMaterials({
    source: "extension",
    tabType: "video",
    roomName: "水泵直播间",
    accountName: "大号",
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1867622314843737",
    capturedAt: "2026-07-03T15:06:00.000Z",
    rawPayload: {
      pageScope: "all_pages",
      collectionMode: "all_pages_natural_order",
      sortBy: "current_table_order",
      capturedAt: "2026-07-03T15:06:00.000Z",
    },
    records: [
      {
        title: "看哈这水压！",
        materialId: "7644889236895678498",
        rawCells: ["看哈这水压！", "审核通过", "1,000"],
        impressions: "1,000",
        clicks: "50",
        orders: "1",
        revenue: "399.00",
        spend: "100.00",
      },
    ],
  });

  assert.equal(repository.batches.length, 1);
  assert.equal(repository.batches[0].qianchuan_data_sheet_id, null);
  assert.equal(repository.batches[0].host_name, null);
  assert.equal(
    repository.batches[0].raw_payload.materialMatch.accountWindow.startMinute,
    960
  );
  assert.equal(
    repository.batches[0].raw_payload.materialMatch.accountWindow.endMinute,
    1440
  );
  assert.equal(repository.items[0].material_id, "7644889236895678498");
});

test("素材入库按同一采集时间和 payload 指纹幂等，保留不同时间点", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });
  const input = {
    qianchuanDataSheetId: 7,
    source: "manual_json",
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        title: "看哈这水压！",
        materialId: "7644889236895678498",
        impressions: "1,000",
        clicks: "50",
        orders: "1",
        revenue: "399.00",
        spend: "100.00",
      },
    ],
  };

  const first = await service.importMaterials(input);
  const duplicate = await service.importMaterials(input);
  const nextPoint = await service.importMaterials({
    ...input,
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
  });

  assert.equal(duplicate.batch.id, first.batch.id);
  assert.equal(repository.batches.length, 2);
  assert.equal(repository.items.length, 2);
  assert.equal(nextPoint.batch.id, 2);
  assert.match(
    repository.batches[0].raw_payload.importFingerprint,
    /^[a-f0-9]{64}$/
  );
  assert.notEqual(
    repository.batches[0].raw_payload.importFingerprint,
    repository.batches[1].raw_payload.importFingerprint
  );
});

test("素材入库兼容采集一次把新版标记放在 tab meta 的 payload", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    source: "extension",
    rawPayload: {
      uploadedBy: "qianchuan-material-capture-extension",
      mode: "formal_capture",
    },
    tabs: [
      {
        tabType: "video",
        meta: {
          pageScope: "all_pages",
          collectionMode: "all_pages_natural_order",
          sortBy: "current_table_order",
        },
        records: [
          {
            title: "看哈这水压！",
            materialId: "7644889236895678498",
            rawCells: ["看哈这水压！", "审核通过", "1,000"],
            impressions: "1,000",
            clicks: "50",
            orders: "1",
            revenue: "399.00",
            spend: "100.00",
          },
        ],
      },
    ],
  });

  assert.equal(repository.batches.length, 1);
  assert.equal(repository.batches[0].raw_payload.pageScope, "all_pages");
  assert.equal(
    repository.batches[0].raw_payload.collectionMode,
    "all_pages_natural_order"
  );
  assert.equal(repository.items[0].material_id, "7644889236895678498");
});

test("素材入库拒绝 visible_text 兜底和旧插件 DOM payload", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await assert.rejects(
    () =>
      service.importMaterials({
        qianchuanDataSheetId: 7,
        tabType: "video",
        source: "extension",
        records: [
          {
            title: "页面文本误识别",
            source: "visible_text",
          },
        ],
      }),
    /页面文本兜底数据/
  );

  await assert.rejects(
    () =>
      service.importMaterials({
        qianchuanDataSheetId: 7,
        tabType: "video",
        source: "extension",
        rawPayload: {
          pageScope: "first_page",
          sortBy: "spend_desc",
        },
        records: [
          {
            title: "旧插件行",
            materialId: "old-plugin-row",
            rawCells: ["旧插件行", "1,000", "100"],
            impressions: "1,000",
          },
        ],
      }),
    (error) => error.status === 426 && /插件版本过旧/.test(error.message)
  );

  assert.equal(repository.batches.length, 0);
  assert.equal(repository.items.length, 0);
});

test("素材批次优先使用 tab 汇总行生成整体趋势 summary", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  const result = await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabs: [
      {
        tabType: "video",
        tabSummary: {
          label: "共27个视频",
          totalItems: 27,
          impressions: "18,989",
          clicks: "1,316",
          orders: "9",
          revenue: "3,570.00",
          spend: "352.79",
          payRoi: "10.12",
        },
        records: [
          {
            title: "看哈这水压！",
            materialId: "7644889236895678498",
            impressions: "5,419",
            clicks: "290",
            revenue: "0",
            spend: "10.00",
          },
        ],
      },
    ],
  });

  assert.equal(result.batches[0].summary.totalItems, 27);
  assert.equal(result.batches[0].summary.totalImpressions, 18989);
  assert.equal(result.batches[0].summary.totalClicks, 1316);
  assert.equal(result.batches[0].summary.totalOrders, 9);
  assert.equal(result.batches[0].summary.totalRevenue, 3570);
  assert.equal(result.batches[0].summary.totalSpend, 352.79);
  assert.equal(result.batches[0].summary.source, "tab_summary");
  assert.equal(repository.items.length, 1);
  assert.equal(repository.batches[0].raw_payload.tabSummary.label, "共27个视频");
});

test("素材数据按半小时累计抓取计算增量表现", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "7644889236895678498",
        展现: "100",
        点击: "10",
        成交订单: "1",
        成交金额: "100",
        消耗: "20",
        支付ROI: "5",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "7644889236895678498",
        展现: "180",
        点击: "18",
        成交订单: "3",
        成交金额: "280",
        消耗: "60",
        支付ROI: "4.6667",
      },
    ],
  });

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });

  const [asset] = assets.videoAssets;
  assert.equal(asset.latest.spend, 60);
  assert.equal(asset.latest.revenue, 280);
  assert.equal(asset.delta.spend, 40);
  assert.equal(asset.delta.revenue, 180);
  assert.equal(asset.delta.orders, 2);
  assert.equal(asset.delta.impressions, 80);
  assert.equal(asset.delta.clicks, 8);
  assert.equal(asset.delta.payRoi, 4.5);
  assert.equal(asset.delta.averageOrderValue, 90);
  assert.equal(asset.delta.costPerOrder, 20);
  assert.equal(asset.delta.thousandImpressionRevenue, 2250);
  assert.equal(asset.delta.thousandImpressionOrders, 25);
  assert.equal(asset.history[0].interval.spend, 0);
  assert.equal(asset.history[0].interval.revenue, 0);
  assert.equal(asset.history[0].interval.payRoi, 0);
  assert.equal(asset.history[1].interval.spend, 40);
  assert.equal(asset.history[1].interval.revenue, 180);
  assert.equal(assets.trendPoints[0].spend, 0);
  assert.equal(assets.trendPoints[0].revenue, 0);
  assert.equal(assets.trendPoints[0].payRoi, 0);
  assert.equal(assets.trendPoints[1].spend, 40);
  assert.equal(assets.trendPoints[1].revenue, 180);
  assert.equal(assets.summary.totalSpend, 60);
  assert.equal(assets.summary.totalRevenue, 280);
});

test("素材数据最新累计不做本场 baseline 扣减", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "旧素材",
        素材ID: "video-old",
        成交金额: "100",
        消耗: "20",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    records: [
      {
        标题: "新素材",
        素材ID: "video-new",
        成交金额: "280",
        消耗: "60",
      },
    ],
  });

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });

  assert.equal(assets.videoAssets.length, 2);
  assert.equal(assets.summary.totalSpend, 80);
  assert.equal(assets.summary.totalRevenue, 380);
  assert.equal(assets.summary.videoSpend, 80);
  assert.equal(assets.summary.videoRevenue, 380);
});

test("素材自动入库不再按主播排班时段拒绝账号素材", async () => {
  const repository = createMemoryRepository({
    sheetOverrides: {
      business_date: "2026-07-02",
      room_name: "水泵直播间",
      account_name: "大号",
      start_minute: 16 * 60,
      end_minute: 20 * 60,
    },
  });
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-07-02T12:30:00.000Z"),
  });

  await service.importMaterials({
    roomName: "水泵直播间",
    accountName: "大号",
    uploadedAt: "2026-07-02T12:30:00.000Z",
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    tabType: "video",
    records: [
      {
        标题: "超时但仍属于账号资产",
        素材ID: "video-late",
        成交金额: "100",
        消耗: "20",
      },
    ],
  });
  assert.equal(repository.batches.length, 1);

  await service.importMaterials({
    roomName: "水泵直播间",
    accountName: "大号",
    uploadedAt: "2026-07-02T12:05:00.000Z",
    pageUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    tabType: "video",
    records: [
      {
        标题: "结束宽限素材",
        素材ID: "video-on-time",
        成交金额: "100",
        消耗: "20",
      },
    ],
  });
  assert.equal(repository.batches.length, 2);
});

test("素材累计倒退时不会把当前值误算为新增", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "video-a",
        成交金额: "1570",
        消耗: "100",
      },
    ],
  });
  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    records: [
      {
        标题: "看哈这水压！",
        素材ID: "video-a",
        成交金额: "1314",
        消耗: "80",
      },
    ],
  });

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });

  const [asset] = assets.videoAssets;
  assert.equal(asset.history[0].interval.revenue, 0);
  assert.equal(asset.history[1].interval.revenue, 0);
  assert.equal(asset.latest.revenue, 1314);
  assert.equal(assets.trendPoints[1].revenue, 0);
  assert.equal(assets.summary.totalRevenue, 1314);
});

test("素材占比按直播间画面和视频素材的当前资产池重算", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "live_room",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "直播间画面",
        展现: "1,000",
        点击: "100",
        成交订单: "3",
        成交金额: "300",
        消耗: "30",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "素材 A",
        素材ID: "video-a",
        展现: "800",
        点击: "80",
        成交订单: "1",
        成交金额: "100",
        消耗: "10",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "live_room",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    records: [
      {
        标题: "直播间画面",
        展现: "1,200",
        点击: "120",
        成交订单: "4",
        成交金额: "400",
        消耗: "50",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "video",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    records: [
      {
        标题: "素材 A",
        素材ID: "video-a",
        展现: "1,100",
        点击: "110",
        成交订单: "3",
        成交金额: "300",
        消耗: "30",
      },
    ],
  });

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });

  const liveRoomAsset = assets.liveRoomAssets[0];
  const videoAsset = assets.videoAssets.find(
    (asset) => asset.materialId === "video-a"
  );

  assert.equal(assets.summary.totalRevenue, 700);
  assert.equal(assets.summary.totalSpend, 80);
  assert.equal(liveRoomAsset.latest.revenueShare, 57.1429);
  assert.equal(liveRoomAsset.latest.spendShare, 62.5);
  assert.equal(videoAsset.latest.revenueShare, 42.8571);
  assert.equal(videoAsset.latest.spendShare, 37.5);
  assert.equal(liveRoomAsset.history[1].interval.revenueShare, 33.3333);
  assert.equal(liveRoomAsset.history[1].interval.spendShare, 50);
  assert.equal(videoAsset.history[1].interval.revenueShare, 66.6667);
  assert.equal(videoAsset.history[1].interval.spendShare, 50);

  const liveRoomOnly = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
    tabType: "live_room",
  });
  const videoOnly = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
    tabType: "video",
  });

  assert.equal(liveRoomOnly.liveRoomAssets[0].latest.revenueShare, 57.1429);
  assert.equal(liveRoomOnly.liveRoomAssets[0].latest.spendShare, 62.5);
  assert.equal(videoOnly.videoAssets[0].latest.revenueShare, 42.8571);
  assert.equal(videoOnly.videoAssets[0].latest.spendShare, 37.5);
});

test("AIGC 按账号级汇总资产入库，父行展示最新累计，历史展示区间增量", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "aigc",
    rawPayload: { capturedAt: "2026-06-29T09:00:00.000Z" },
    records: [
      {
        标题: "AIGC动态创意视频素材集合",
        展现: "1,000",
        点击: "80",
        成交订单: "2",
        成交金额: "120",
        消耗: "30",
      },
    ],
  });

  await service.importMaterials({
    qianchuanDataSheetId: 7,
    tabType: "aigc",
    rawPayload: { capturedAt: "2026-06-29T09:30:00.000Z" },
    tabSummary: {
      label: "AIGC动态创意视频素材集合",
      totalItems: 1,
      impressions: "1,500",
      clicks: "120",
      orders: "3",
      revenue: "200",
      spend: "50",
    },
  });

  const assets = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
  });
  assert.equal(assets.summary.aigcAssets, 1);
  assert.equal(assets.aigcAssets.length, 1);
  assert.equal(assets.videoAssets.length, 0);
  assert.equal(assets.aigcAssets[0].assetType, "aigc");
  assert.equal(assets.aigcAssets[0].assetKey, "aigc:吹风机直播间:小号");
  assert.equal(assets.aigcAssets[0].latest.spend, 50);
  assert.equal(assets.aigcAssets[0].latest.revenue, 200);
  assert.equal(assets.aigcAssets[0].delta.spend, 20);
  assert.equal(assets.aigcAssets[0].delta.revenue, 80);
  assert.equal(assets.aigcAssets[0].history[0].interval.spend, 0);
  assert.equal(assets.aigcAssets[0].history[1].interval.spend, 20);
  assert.equal(assets.summary.totalSpend, 50);
  assert.equal(assets.summary.totalRevenue, 200);

  const aigcOnly = await service.listAssets({
    fromDate: "2026-06-29",
    toDate: "2026-06-29",
    roomName: "吹风机直播间",
    accountName: "小号",
    tabType: "aigc",
  });
  assert.equal(aigcOnly.aigcAssets.length, 1);
  assert.equal(aigcOnly.summary.totalSpend, 50);
});

test("素材分析查询只读取已完成批次，避免失败采集中断最新汇总", () => {
  const repositorySource = fs.readFileSync(
    path.join(__dirname, "../src/db/repositories/qianchuan-material-repository.js"),
    "utf8"
  );

  assert.match(repositorySource, /qianchuan_data_sheet_id = \$1[\s\S]*status = 'completed'/);
  assert.match(repositorySource, /batch\.business_date >= \$1[\s\S]*batch\.status = 'completed'/);
  assert.match(repositorySource, /batch\.qianchuan_data_sheet_id = \$1[\s\S]*batch\.status = 'completed'/);
});

test("千川素材 HTTP API 支持列表、任务、导入和插件上传", async () => {
  const calls = [];
  const router = createQianchuanMaterialsRouter({
    service: {
      async listBySheetId(id) {
        calls.push(["list", id]);
        return { batches: [], items: [] };
      },
      async listAssets(input) {
        calls.push(["assets", input]);
        return { summary: {}, trendPoints: [], assets: [] };
      },
      async listCaptureTasks(date) {
        calls.push(["tasks", date]);
        return { businessDate: date, tasks: [] };
      },
      async saveMaterialLink(input) {
        calls.push(["link", input]);
        return { id: 1 };
      },
      async createCaptureTask(input) {
        calls.push(["task", input]);
        return { id: 1, token: "token-1" };
      },
      async importMaterials(input) {
        calls.push(["import", input]);
        return { batch: { id: 2 }, items: [] };
      },
      async uploadByToken(token, input) {
        calls.push(["upload", token, input]);
        return { task: { id: 1, status: "completed" }, batches: [] };
      },
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    qianchuanMaterialsRouter: router,
  });

  await request(app)
    .get("/api/qianchuan-materials?qianchuanDataSheetId=7")
    .expect(200);
  await request(app)
    .get("/api/qianchuan-materials/assets?fromDate=2026-06-23&toDate=2026-06-29")
    .expect(200);
  await request(app)
    .get("/api/qianchuan-materials/tasks?date=2026-06-29")
    .expect(200);
  await request(app)
    .put("/api/qianchuan-materials/links")
    .send({
      roomName: "吹风机直播间",
      accountName: "小号",
      qianchuanUrl:
        "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    })
    .expect(200);
  await request(app)
    .post("/api/qianchuan-materials/tasks")
    .send({ qianchuanDataSheetId: 7 })
    .expect(201);
  await request(app)
    .post("/api/qianchuan-materials/import")
    .send({ qianchuanDataSheetId: 7, records: [] })
    .expect(201);
  await request(app)
    .post("/api/qianchuan-materials/tasks/token-1/upload")
    .send({ records: [] })
    .expect(201);

  assert.deepEqual(calls.map((call) => call[0]), [
    "list",
    "assets",
    "tasks",
    "link",
    "task",
    "import",
    "upload",
  ]);
});

test("千川账号链接只接受带 adId 的千川推广详情页", async () => {
  const repository = createMemoryRepository();
  const service = createQianchuanMaterialService({
    repository,
    now: () => new Date("2026-06-29T08:00:00.000Z"),
  });

  await assert.rejects(
    () =>
      service.saveMaterialLink({
        roomName: "水泵直播间",
        accountName: "大号",
        qianchuanUrl: "https://fxg.jinritemai.com/",
      }),
    /qianchuan\.jinritemai\.com\/uni-prom\/detail/
  );
  await assert.rejects(
    () =>
      service.saveMaterialLink({
        roomName: "水泵直播间",
        accountName: "大号",
        qianchuanUrl: "https://qianchuan.jinritemai.com/uni-prom/detail",
      }),
    /adId/
  );

  const saved = await service.saveMaterialLink({
    roomName: "水泵直播间",
    accountName: "大号",
    qianchuanUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
  });
  assert.equal(saved.roomName, "水泵直播间");
  assert.match(saved.qianchuanUrl, /adId=1862258135453860/);
});
