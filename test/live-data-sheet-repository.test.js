const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");

function createRepositoryWithRoomLookup() {
  const calls = [];
  const repository = createLiveDataSheetRepository({
    async query(text, params) {
      calls.push({ text, params });
      if (/SELECT slot_index/.test(text)) {
        return { rows: [{ slot_index: 4 }] };
      }
      return { rows: [{ id: 8 }] };
    },
  });
  return { repository, calls };
}

test("上下文更新把直播间解析为稳定 room_id，并保存 actual_context", async () => {
  const { repository, calls } = createRepositoryWithRoomLookup();

  await repository.updateContext(8, {
    room_name: "计划直播间",
    host_name: "主播",
    account_name: "账号",
    start_minute: 600,
    end_minute: 720,
    expected_revision: 3,
    actual_context: { room_name: "实际直播间" },
  });

  const update = calls.at(-1);
  assert.match(update.text, /actual_context = \$9::jsonb/);
  assert.match(update.text, /room_id = COALESCE/);
  assert.match(update.text, /has_actual_input = TRUE/);
  assert.match(update.text, /actual_streamer_id = CASE/);
  assert.deepEqual(JSON.parse(update.params[8]), {
    room_name: "实际直播间",
    room_id: 4,
  });
  assert.equal(update.params[10], 3);
});

test("上下文更新为空时清除实际覆盖标记，而不伪造实际字段", async () => {
  const { repository, calls } = createRepositoryWithRoomLookup();

  await repository.updateContext(8, {
    room_name: "计划直播间",
    host_name: "主播",
    account_name: "账号",
    start_minute: 600,
    end_minute: 720,
    expected_revision: 3,
    actual_context: {},
  });

  assert.equal(calls.length, 1);
  const update = calls[0];
  assert.match(update.text, /actual_context = \$9::jsonb/);
  assert.match(update.text, /context_overridden = \(\$9::jsonb <> '\{\}'::jsonb\)/);
  assert.match(update.text, /has_actual_input = TRUE/);
  assert.equal(update.params[8], "{}");
  assert.equal(update.params[10], 3);
});

test("创建审核候选时可单独递增数据单 revision", async () => {
  const { repository, calls } = createRepositoryWithRoomLookup();

  await repository.touchReviewRevision(8);

  const update = calls.at(-1);
  assert.match(update.text, /UPDATE live_data_sheets/);
  assert.match(update.text, /has_actual_input = TRUE/);
  assert.match(update.text, /revision = revision \+ 1/);
  assert.deepEqual(update.params, [8]);
});
