const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetPendingMessageService,
} = require("../src/services/sheet-pending-message-service");

test("待处理消息只汇总当前可处理候选与每张待确认数据单的一条摘要", async () => {
  const reviewCalls = [];
  const liveReview = {
    sheet: {
      id: 8,
      businessDate: "2026-08-14",
      hostName: "刘洋",
      status: "needs_review",
    },
    readOnlyReason: null,
    completionBlockers: [
      { metricKey: "liveRevenue", label: "GMV", recoveryHint: "补录" },
      { metricKey: "viewers", label: "累计观看人数", recoveryHint: "补录" },
    ],
  };
  const service = createSheetPendingMessageService({
    inputVersionRepository: {
      async listPendingAssignedInputs() {
        return [
          {
            id: 31,
            sheet_type: "live",
            live_data_sheet_id: 8,
            review_reason_code: "SHEET_INPUT_REVISION_CONFLICT",
            created_at: "2026-08-14T08:00:00.000Z",
          },
        ];
      },
    },
    liveDataSheetRepository: {
      async listNeedingReview() {
        return [{ id: 8 }];
      },
    },
    qianchuanDataSheetRepository: {
      async listNeedingReview() {
        return [];
      },
    },
    liveDataSheetService: {
      async getReview(id) {
        reviewCalls.push(id);
        return liveReview;
      },
    },
    qianchuanDataSheetService: {
      async getReview() {
        throw new Error("不应读取千川详情");
      },
    },
  });

  const result = await service.list();

  assert.deepEqual(reviewCalls, [8]);
  assert.equal(result.total, 2);
  assert.deepEqual(result.messages.map((item) => item.kind), [
    "input_candidate",
    "sheet_confirmation",
  ]);
  assert.equal(
    result.messages[0].href,
    "/live-data?date=2026-08-14&sheetId=8&candidateId=31"
  );
  assert.equal(result.messages[0].reasonCode, "SHEET_INPUT_REVISION_CONFLICT");
  assert.equal(result.messages[0].message, "数据已有新版本，需重新核对");
  assert.equal(result.messages[1].message, "GMV、累计观看人数 待补录");
  assert.equal(Object.hasOwn(result.messages[0], "onAction"), false);
});

test("待处理消息不会暴露历史只读数据单的候选或确认入口", async () => {
  const service = createSheetPendingMessageService({
    inputVersionRepository: {
      async listPendingAssignedInputs() {
        return [{ id: 32, sheet_type: "live", live_data_sheet_id: 9 }];
      },
    },
    liveDataSheetRepository: {
      async listNeedingReview() {
        return [{ id: 9 }];
      },
    },
    qianchuanDataSheetRepository: {
      async listNeedingReview() {
        return [];
      },
    },
    liveDataSheetService: {
      async getReview() {
        return {
          sheet: { id: 9, businessDate: "2026-08-01", status: "needs_review" },
          readOnlyReason: "历史数据只读",
          completionBlockers: [],
        };
      },
    },
  });

  assert.deepEqual(await service.list(), { messages: [], total: 0 });
});
