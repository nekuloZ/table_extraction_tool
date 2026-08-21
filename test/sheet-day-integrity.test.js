const assert = require("node:assert/strict");
const test = require("node:test");

const { buildDayIntegrity } = require("../src/services/sheet-day-integrity");
const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");
const {
  createQianchuanDataSheetService,
} = require("../src/services/qianchuan-data-sheet-service");

test("日完整性按领域批量读取输入事实，并将真实零值识别为已到达输入", async () => {
  const calls = [];
  const integrity = await buildDayIntegrity({
    sheetType: "live",
    sheets: [
      { id: 11, status: "pending" },
      { id: 12, status: "needs_review" },
      { id: 13, status: "waiting_predecessor" },
    ],
    inputVersionRepository: {
      async listInputsForSheets(input) {
        calls.push(input);
        return [
          {
            id: 91,
            live_data_sheet_id: 11,
            source_type: "plugin_auto",
            base_patch: { liveRevenue: { value: 0 } },
          },
          {
            id: 92,
            live_data_sheet_id: 12,
            source_type: "ocr_manual",
          },
        ];
      },
    },
  });

  assert.deepEqual(calls, [{ sheetType: "live", sheetIds: [11, 12, 13] }]);
  assert.equal(integrity.state, "partial");
  assert.deepEqual(integrity.counts, {
    missingInput: 1,
    pendingCandidate: 2,
    needsReview: 1,
    waitingPredecessor: 1,
  });
  assert.deepEqual(integrity.items[0], {
    sheetId: 11,
    inputState: "received",
    latestSourceType: "plugin_auto",
    pendingCandidateCount: 1,
    adoptedInputVersionId: null,
    waitingPredecessor: false,
    needsReview: false,
  });
  assert.equal(integrity.items[2].inputState, "missing");
});

test("日完整性不跨领域读取输入，读取失败明确返回不可用而不是零值", async () => {
  const unavailable = await buildDayIntegrity({
    sheetType: "qianchuan",
    sheets: [{ id: 21, status: "pending" }],
    inputVersionRepository: {
      async listInputsForSheets(input) {
        assert.deepEqual(input, { sheetType: "qianchuan", sheetIds: [21] });
        throw new Error("database unavailable");
      },
    },
  });

  assert.deepEqual(unavailable, {
    state: "unavailable",
    reasonCode: "INPUT_VERSION_READ_FAILED",
    items: [],
    counts: null,
  });
});

test("已确认数据单在没有旧输入版本时仍是已确认，不误报为待输入", async () => {
  const integrity = await buildDayIntegrity({
    sheetType: "live",
    sheets: [{ id: 31, status: "completed" }],
    inputVersionRepository: { async listInputsForSheets() { return []; } },
  });

  assert.equal(integrity.state, "complete");
  assert.equal(integrity.items[0].inputState, "confirmed");
  assert.equal(integrity.counts.missingInput, 0);
});

test("直播和千川日接口都暴露同一只读 integrity 合同", async () => {
  const inputVersionRepository = {
    async listInputsForSheets({ sheetType, sheetIds }) {
      return sheetIds.map((sheetId) => ({
        id: sheetId + 100,
        source_type: "plugin_auto",
        ...(sheetType === "live"
          ? { live_data_sheet_id: sheetId }
          : { qianchuan_data_sheet_id: sheetId }),
      }));
    },
  };
  const live = createLiveDataSheetService({
    repository: {
      async listByBusinessDate() {
        return [
          {
            id: 41,
            schedule_entry_id: 401,
            business_date: "2026-08-15",
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 720,
            status: "pending",
          },
        ];
      },
    },
    inputVersionRepository,
  });
  const qianchuan = createQianchuanDataSheetService({
    repository: {
      async listByBusinessDate() {
        return [
          {
            id: 51,
            live_data_sheet_id: 61,
            business_date: "2026-08-15",
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 720,
            status: "pending",
          },
        ];
      },
    },
    liveDataSheetRepository: {
      async listByIds(ids) {
        return ids.map((id) => ({
          id,
          schedule_entry_id: 501,
          has_actual_input: true,
          occurrence_state: "recorded",
        }));
      },
    },
    inputVersionRepository,
  });

  const [liveDay, qianchuanDay] = await Promise.all([
    live.listDay("2026-08-15"),
    qianchuan.listDay("2026-08-15"),
  ]);

  for (const day of [liveDay, qianchuanDay]) {
    assert.equal(day.integrity.state, "partial");
    assert.equal(day.integrity.items.length, 1);
    assert.equal(day.integrity.items[0].inputState, "received");
    assert.equal(day.integrity.counts.missingInput, 0);
  }
});
