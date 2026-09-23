const assert = require("node:assert/strict");
const test = require("node:test");

const {
  evaluateScheduleReadiness,
} = require("../src/services/schedule-readiness");
const {
  createScheduleReadinessService,
} = require("../src/services/schedule-readiness-service");

test("readiness 以稳定 key 和顺序派生账号、主播、目标与外发版本问题", () => {
  const context = {
    now: new Date("2026-08-18T01:00:00.000Z"),
    room: { product_id: 1, slot_index: 2, lark_chat_id: "" },
    roomId: 2,
    from: "2026-08-20",
    to: "2026-08-22",
    entries: [
      {
        id: 19,
        schedule_date: "2026-08-19",
        start_minute: 600,
        account_name: "",
        streamer_id: 7,
        streamer_id_resolved: 7,
        streamer_is_active: false,
        streamer_room_ids: [1],
      },
    ],
    scopeGenerations: [
      { schedule_date: "2026-08-20", generation: 4 },
      { schedule_date: "2026-08-21", generation: 1 },
    ],
    latestShares: [
      { schedule_date: "2026-08-20", scope_generation: 3 },
      { schedule_date: "2026-08-21", scope_generation: 1 },
    ],
  };

  const first = evaluateScheduleReadiness(context);
  const second = evaluateScheduleReadiness(context);

  assert.equal(first.isReady, false);
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.issues.map((issue) => issue.issueKey),
    [
      "ACCOUNT_MISSING:19",
      "STREAMER_ARCHIVED:19",
      "LARK_TARGET_MISSING:2:2026-08-20",
      "SHARE_VERSION_STALE:2:2026-08-20",
    ]
  );
  assert.equal(first.issues.at(-1).severity, "warning");
  assert.equal(first.issues[0].date, "2026-08-19");
});

test("readiness service 仅加载显式 room/date 范围并拒绝超出月概览上限", async () => {
  const calls = [];
  const service = createScheduleReadinessService({
    repository: {
      async loadContext(input) {
        calls.push(input);
        return {
          room: { product_id: 1, slot_index: input.roomId, revision: 8, lark_chat_id: "oc_room" },
          entries: [],
          scopeGenerations: [{ schedule_date: input.from, generation: 5 }],
          latestShares: [],
        };
      },
    },
  });

  const result = await service.get({ roomId: 1, date: "2026-08-20" });
  assert.equal(result.isReady, true);
  assert.equal(result.roomRevision, 8);
  assert.equal(result.scopeGeneration, 5);
  assert.equal(result.entryCount, 0);
  assert.deepEqual(calls, [{ roomId: 1, from: "2026-08-20", to: "2026-08-21" }]);
  await assert.rejects(
    service.get({ roomId: 1, from: "2026-08-01", to: "2026-09-13" }),
    (error) => error.code === "INVALID_READINESS_RANGE"
  );
});

test("readiness 按上海业务日读取 PostgreSQL DATE 解析出的 Date", () => {
  const result = evaluateScheduleReadiness({
    now: new Date("2026-08-20T01:00:00.000Z"),
    room: { product_id: 1, slot_index: 1, lark_chat_id: "oc_room" },
    from: "2026-08-21",
    to: "2026-08-22",
    entries: [
      {
        id: 9,
        streamer_id: 7,
        streamer_is_active: true,
        streamer_product_ids: [1],
        schedule_date: new Date("2026-08-20T16:00:00.000Z"),
        start_minute: 600,
        account_name: "",
      },
    ],
    scopeGenerations: [
      {
        schedule_date: new Date("2026-08-20T16:00:00.000Z"),
        generation: 2,
      },
    ],
    latestShares: [
      {
        schedule_date: new Date("2026-08-20T16:00:00.000Z"),
        scope_generation: 1,
      },
    ],
  });

  assert.deepEqual(
    result.issues.map((issue) => issue.issueKey),
    ["ACCOUNT_MISSING:9", "SHARE_VERSION_STALE:1:2026-08-21"]
  );
  assert.equal(result.issues[0].date, "2026-08-21");
});

test("readiness 忽略历史和已开始的排班，只提示尚未开始的未来场次", () => {
  const result = evaluateScheduleReadiness({
    now: new Date("2026-08-20T01:00:00.000Z"),
    room: { product_id: 1, slot_index: 1, lark_chat_id: "oc_room" },
    from: "2026-08-19",
    to: "2026-08-21",
    entries: [
      {
        id: 1,
        schedule_date: "2026-08-19",
        start_minute: 600,
        account_name: "",
        streamer_id: 5,
        streamer_id_resolved: 5,
        streamer_is_active: false,
        streamer_room_ids: [2],
      },
      {
        id: 2,
        schedule_date: "2026-08-20",
        start_minute: 480,
        account_name: "",
        streamer_id: 5,
        streamer_id_resolved: 5,
        streamer_is_active: false,
        streamer_room_ids: [2],
      },
      {
        id: 3,
        schedule_date: "2026-08-20",
        start_minute: 600,
        account_name: "",
        streamer_id: 5,
        streamer_id_resolved: 5,
        streamer_is_active: false,
        streamer_room_ids: [2],
      },
    ],
  });

  assert.deepEqual(
    result.issues.map((issue) => issue.issueKey),
    [
      "ACCOUNT_MISSING:3",
      "STREAMER_ARCHIVED:3",
    ]
  );
});


test("readiness uses product identity; missing, mismatch and cancelled states are explicit", () => {
  const base={now:new Date("2026-09-23T00:00:00Z"),from:"2099-09-23",to:"2099-09-24",
    room:{slot_index:1,product_id:2,lark_chat_id:"oc_room"}};
  const entry={id:1,schedule_date:"2099-09-23",start_minute:600,account_name:"账号",
    streamer_id:7,streamer_id_resolved:7,streamer_is_active:true,streamer_product_ids:[2],streamer_room_ids:[5]};
  assert.equal(evaluateScheduleReadiness({...base,entries:[entry]}).isReady,true);
  for(const [patch,expected] of [
    [{streamer_product_ids:[1]},"STREAMER_PRODUCT_MISMATCH"],
    [{streamer_product_ids:[]},"STREAMER_PRODUCT_MISSING"],
    [{streamer_id_resolved:null},"STREAMER_NOT_FOUND"],
    [{streamer_is_active:undefined},"STREAMER_STATE_UNKNOWN"],
  ]) {
    const result=evaluateScheduleReadiness({...base,entries:[{...entry,...patch}]});
    assert.deepEqual(result.issues.map(issue=>issue.ruleCode),[expected]);
    assert.equal(result.issues[0].action.type,"edit_schedule_entry");
  }
  assert.deepEqual(evaluateScheduleReadiness({...base,room:{...base.room,product_id:null},entries:[entry]})
    .issues.map(issue=>issue.ruleCode),["ROOM_PRODUCT_MISSING"]);
  assert.equal(evaluateScheduleReadiness({...base,entries:[{...entry,streamer_is_active:false,
    account_name:"",cancelled_at:"2026-09-23T00:00:00Z"}]}).isReady,true);
});
