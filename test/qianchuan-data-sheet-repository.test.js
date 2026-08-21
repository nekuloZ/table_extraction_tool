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

test("千川关联恢复只返回当前未绑定且有精确关联审计的行", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 973, live_data_sheet_id: null }] };
    },
  });

  const rows = await repository.listUnboundByLiveDataSheetLinkAuditForUpdate(1017);

  assert.deepEqual(rows, [{ id: 973, live_data_sheet_id: null }]);
  assert.match(call.text, /sheet\.live_data_sheet_id IS NULL/);
  assert.match(call.text, /version\.next_live_data_sheet_id = \$1/);
  assert.match(call.text, /FOR UPDATE OF sheet/);
  assert.deepEqual(call.params, [1017]);
});

test("千川显式关联实际直播数据单时锁定双方冲突并追加关联审计", async () => {
  const calls = [];
  const responses = [
    { rows: [{ id: 8, revision: 4, live_data_sheet_id: null }] },
    { rows: [] },
    { rows: [{ id: 8, revision: 5, live_data_sheet_id: 31 }] },
    { rows: [] },
  ];
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      calls.push({ text, params });
      return responses.shift();
    },
  });

  const result = await repository.bindLiveDataSheet({
    qianchuanDataSheetId: 8,
    liveDataSheetId: 31,
    expectedRevision: 4,
    reason: "运营核对",
    actorName: "运营",
  });

  assert.equal(result.status, "bound");
  assert.match(calls[0].text, /FOR UPDATE/);
  assert.match(calls[1].text, /live_data_sheet_id = \$1/);
  assert.match(calls[3].text, /qianchuan_live_sheet_link_versions/);
  assert.deepEqual(calls[3].params, [8, null, 31, "运营核对", null, "运营"]);
});
