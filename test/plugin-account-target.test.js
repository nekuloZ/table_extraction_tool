const assert = require("node:assert/strict");
const test = require("node:test");

const {
  assertPageSessionForCandidate,
  candidatesForAccount,
  targetDecision,
} = require("../src/domain/plugin-account-target");
const {
  issuePluginAccountTargetToken,
  verifyPluginAccountTargetToken,
} = require("../src/services/plugin-account-target-token");

function sheet(input = {}) {
  return {
    id: 11,
    revision: 3,
    room_id: 7,
    room_name: "吹风机直播间",
    account_id: 41,
    account_name: "小小号",
    business_date: "2026-09-01",
    start_minute: 18 * 60,
    end_minute: 20 * 60,
    segment_no: 1,
    ...input,
  };
}

test("旧直播链接的场次不允许写进今日数据单，缺少场次证明也不能替第二会话放行", () => {
  const candidate = candidatesForAccount({ accountId: 41, sheets: [sheet()] })[0];
  assert.throws(() => assertPageSessionForCandidate({
    liveRoomId: "old-room", liveStartTime: "2026/08/31 18:00:00",
    liveEndTime: "2026/08/31 19:00:00", status: "ended",
  }, candidate, { required: true }), (error) => error.code === "PAGE_SESSION_STALE");
  assert.throws(() => assertPageSessionForCandidate(null, candidate, { required: true }),
    (error) => error.code === "PAGE_SESSION_UNVERIFIED");
  assert.doesNotThrow(() => assertPageSessionForCandidate({
    liveRoomId: "today-room", liveStartTime: "2026/09/01 18:01:00",
    status: "live",
  }, candidate, { required: true }));
});

test("插件目标只按确认账号和采集时刻命中唯一直播数据单", () => {
  const result = targetDecision({
    accountId: 41,
    capturedAt: "2026-09-01T10:15:00.000Z", // 上海 18:15
    sheets: [sheet(), sheet({ id: 12, account_id: 42 })],
  });

  assert.equal(result.status, "auto_targeted");
  assert.equal(result.target.sheetId, 11);
  assert.equal(result.target.matchBasis, "schedule_projection");
});

test("同一账号的重叠时段必须返回人工选择，跨日分钟值也正常计算", () => {
  const result = targetDecision({
    accountId: 41,
    capturedAt: "2026-09-01T16:10:00.000Z", // 上海次日 00:10
    sheets: [
      sheet({ id: 11, start_minute: 20 * 60, end_minute: 24 * 60 + 30 }),
      sheet({ id: 13, start_minute: 24 * 60, end_minute: 25 * 60 }),
    ],
  });

  assert.equal(result.status, "manual_required");
  assert.deepEqual(result.candidates.map((candidate) => candidate.sheetId), [11, 13]);
});

test("账号可用候选保留排班条目，供结束后自动任务和人工兜底复验", () => {
  const candidates = candidatesForAccount({
    accountId: 41,
    sheets: [sheet({ schedule_entry_id: 71 }), sheet({ id: 12, account_id: 42 })],
  });

  assert.deepEqual(candidates.map((candidate) => ({
    sheetId: candidate.sheetId,
    scheduleEntryId: candidate.scheduleEntryId,
  })), [{ sheetId: 11, scheduleEntryId: 71 }]);
});

test("PostgreSQL DATE 解析为 Date 对象时仍保留账号目标候选", () => {
  const candidates = candidatesForAccount({
    accountId: 41,
    sheets: [sheet({ business_date: new Date("2026-09-01T00:00:00.000Z") })],
  });

  assert.deepEqual(candidates.map((candidate) => ({
    sheetId: candidate.sheetId,
    businessDate: candidate.businessDate,
    startsAt: candidate.startsAt,
  })), [{
    sheetId: 11,
    businessDate: "2026-09-01",
    startsAt: "2026-09-01T10:00:00.000Z",
  }]);
});

test("实际时段已确认时令牌保留 actual_confirmed 并绑定账号、连接和版本", () => {
  const fixedNow = Date.parse("2026-09-01T10:20:00.000Z");
  const token = issuePluginAccountTargetToken({
    accountId: 41,
    connectionId: 9,
    captureId: "44444444-4444-4444-8444-444444444444",
    capturedAt: "2026-09-01T10:15:00.000Z",
    sheetId: 11,
    revision: 3,
    matchBasis: "actual_confirmed",
  }, {
    secret: "test-secret",
    now: () => fixedNow,
  });

  assert.deepEqual(verifyPluginAccountTargetToken(token, {
    secret: "test-secret",
    now: () => fixedNow + 1000,
  }), {
    v: 2,
    accountId: 41,
    connectionId: 9,
    capturedAt: "2026-09-01T10:15:00.000Z",
    sheetId: 11,
    revision: 3,
    matchBasis: "actual_confirmed",
    captureId: "44444444-4444-4444-8444-444444444444",
    expiresAt: "2026-09-01T10:25:00.000Z",
  });
});
