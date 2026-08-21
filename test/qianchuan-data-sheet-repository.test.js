const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createQianchuanDataSheetRepository,
} = require("../src/db/repositories/qianchuan-data-sheet-repository");

test("千川 OCR 保存按 optimistic revision 绑定全部 SQL 参数", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 8 }] };
    },
  });

  await repository.saveRecognition(8, {
    current_snapshot_id: 21,
    raw_metrics: {},
    normalized_metrics: {},
    final_metrics: {},
    manual_overrides: {},
    calculation_warnings: [],
    status: "needs_review",
    expected_revision: 3,
  });

  assert.match(call.text, /\$9::bigint/);
  assert.equal(call.params.length, 9);
  assert.equal(call.params.at(-1), 3);
});

test("千川审核候选可单独递增数据单 revision", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 8, revision: 4 }] };
    },
  });

  await repository.touchReviewRevision(8);

  assert.match(call.text, /UPDATE qianchuan_data_sheets/);
  assert.match(call.text, /revision = revision \+ 1/);
  assert.deepEqual(call.params, [8]);
});

test("直播实际信息同步只更新千川场次上下文，不写入来源指标", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 8 }] };
    },
  });

  await repository.syncLiveDataSheetContext(8, {
    business_date: "2026-08-21",
    room_id: 2,
    room_name: "实际直播间",
    host_name: "实际主播",
    account_name: "实际账号",
    operator_name: "实际运营",
    start_minute: 600,
    end_minute: 720,
    actual_context: { room_id: 2, start_minute: 600, end_minute: 720 },
  });

  assert.match(call.text, /actual_context = \$9::jsonb/);
  assert.doesNotMatch(call.text, /raw_metrics\s*=/);
  assert.deepEqual(call.params, [
    "2026-08-21",
    2,
    "实际直播间",
    "实际主播",
    "实际账号",
    "实际运营",
    600,
    720,
    JSON.stringify({ room_id: 2, start_minute: 600, end_minute: 720 }),
    8,
  ]);
});

test("历史迁移只把唯一可证明的旧排班引用转为直播父单，不改来源指标", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 8, live_data_sheet_id: 101 }] };
    },
  });

  await repository.migrateLegacyScheduleChildToLive({
    qianchuanDataSheetId: 8,
    liveDataSheetId: 101,
    expectedScheduleEntryId: 55,
  });

  assert.match(call.text, /live_data_sheet_id = \$2/);
  assert.match(call.text, /schedule_entry_id = NULL/);
  assert.match(call.text, /legacy\.live_data_sheet_id IS NULL/);
  assert.doesNotMatch(call.text, /raw_metrics\s*=/);
  assert.deepEqual(call.params, [8, 101, 55]);
});

test("千川仓储不提供按排班号查单或人工重绑直播单方法", () => {
  const repository = createQianchuanDataSheetRepository({
    async query() { return { rows: [] }; },
  });

  assert.equal(typeof repository.getByScheduleEntryId, "undefined");
  assert.equal(typeof repository.getByScheduleEntryIdForUpdate, "undefined");
  assert.equal(typeof repository.bindLiveDataSheet, "undefined");
  assert.equal(typeof repository.listUnboundByLiveDataSheetLinkAudit, "undefined");
  assert.equal(typeof repository.updateContext, "undefined");
});
