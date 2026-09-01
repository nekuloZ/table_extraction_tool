const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildReport,
  compactReport,
  readOptions,
  verifyReport,
} = require("../scripts/audit-account-target-migration");

const NOW = new Date("2026-09-01T08:00:00.000Z");

function connection(overrides = {}) {
  return {
    source_type: "compass",
    room_name: "吹风机直播间",
    account_name: "小小号",
    connection_id: 101,
    account_id: 11,
    lease_device_id: "device-a",
    lease_device_label: "采集机 A",
    lease_expires_at: "2026-09-01T09:00:00.000Z",
    ...overrides,
  };
}

test("Wave 0 审计分离 legacy_only，并找出规范连接、租约和实际区间冲突", () => {
  const report = buildReport({
    now: NOW,
    connections: [
      connection(),
      connection({
        room_name: "水泵直播间",
        connection_id: 102,
        lease_device_id: "device-b",
        lease_device_label: "采集机 B",
      }),
      connection({
        room_name: "历史直播间",
        account_name: "旧号",
        connection_id: 103,
        account_id: null,
        lease_device_id: null,
        lease_expires_at: null,
      }),
    ],
    liveAccounts: [
      { id: 11, display_name: "小小号", normalized_name: "小小号", status: "confirmed" },
      { id: 12, display_name: "重复号", normalized_name: "重复号", status: "confirmed" },
      { id: 13, display_name: "重复号", normalized_name: "重复号", status: "confirmed" },
    ],
    futureUnresolvedSchedules: [
      { id: 91, room_name: "水泵直播间", account_name: "小小号" },
      { id: 92, room_name: "水泵直播间", account_name: "未建账号" },
      { id: 93, room_name: "水泵直播间", account_name: "重复号" },
    ],
    scheduleEntries: [
      {
        id: 1,
        business_date: "2026-09-01",
        account_id: 11,
        start_minute: 16 * 60,
        end_minute: 20 * 60,
      },
      {
        id: 2,
        business_date: "2026-09-01",
        account_id: 11,
        start_minute: 19 * 60,
        end_minute: 21 * 60,
      },
    ],
  });

  assert.equal(report.legacyOnlyConnections.length, 1);
  assert.equal(report.canonicalIdentityConflicts.length, 1);
  assert.equal(report.activeLeaseConflicts.length, 1);
  assert.equal(report.accountIntervalOverlaps.length, 1);
  assert.equal(report.summary.uniqueConfirmedIdentityCandidateCount, 1);
  assert.equal(report.summary.missingConfirmedIdentityCount, 1);
  assert.equal(report.summary.ambiguousConfirmedIdentityCount, 1);
  assert.deepEqual(
    verifyReport(report).map((failure) => failure.code).sort(),
    ["CANONICAL_CONNECTION_CONFLICT", "CANONICAL_LEASE_CONFLICT", "LIVE_ACCOUNT_OVERLAP"]
  );
});

test("Wave 0 审计让已确认实际时段替代其来源排班，并正确处理跨日", () => {
  const report = buildReport({
    now: NOW,
    scheduleEntries: [
      {
        id: 10,
        business_date: "2026-09-01",
        account_id: 12,
        start_minute: 20 * 60,
        end_minute: 24 * 60,
      },
      {
        id: 11,
        business_date: "2026-09-02",
        account_id: 12,
        start_minute: 60,
        end_minute: 3 * 60,
      },
    ],
    actualSheets: [
      {
        id: 201,
        business_date: "2026-09-01",
        schedule_entry_id: 10,
        account_id: 12,
        start_minute: 20 * 60,
        end_minute: 25 * 60 + 30,
        actual_interval_confirmed_at: "2026-09-01T17:00:00.000Z",
      },
    ],
  });

  assert.equal(report.accountIntervalOverlaps.length, 1);
  assert.equal(report.accountIntervalOverlaps[0].existing.id, 201);
  assert.equal(report.accountIntervalOverlaps[0].proposed.id, 11);
});

test("Wave 0 审计参数拒绝空输出路径", () => {
  assert.deepEqual(readOptions(["--verify", "--summary"]), {
    verify: true,
    summary: true,
    output: "",
  });
  assert.throws(() => readOptions(["--output"]), /--output/);
});

test("Wave 0 紧凑报告只输出门禁与人工确认所需字段", () => {
  const report = buildReport({
    now: NOW,
    activeUnresolvedSheets: [
      { id: 300, room_id: 1, room_name: "吹风机直播间", account_name: "待确认号" },
    ],
    liveAccounts: [{ id: 21, display_name: "待确认号", status: "confirmed" }],
    roomAccounts: [
      { room_id: 1, account_id: 21, display_name: "待确认号", status: "confirmed" },
    ],
  });

  assert.deepEqual(compactReport(report), {
    generatedAt: NOW.toISOString(),
    readOnly: true,
    effectiveFromDate: "2026-09-01",
    rollout: { enabled: false, enabledAt: null },
    summary: report.summary,
    canonicalIdentityConflicts: [],
    activeLeaseConflicts: [],
    accountIntervalOverlaps: [],
    accountIdentityCandidates: [
      {
        normalizedName: "待确认号",
        roomId: 1,
        roomName: "吹风机直播间",
        displayName: "待确认号",
        resolution: "unique_room_account_candidate",
        referenceCount: 1,
        confirmedAccounts: [{
          accountId: 21,
          displayName: "待确认号",
          sourceRoomId: null,
          matchBasis: "room_exact_name",
        }],
      },
    ],
  });
});

test("Wave 0 用来源直播间和旧简称生成唯一全局账号候选", () => {
  const report = buildReport({
    now: NOW,
    futureUnresolvedSchedules: [
      { id: 301, room_id: 1, room_name: "吹风机直播间", account_name: "大号" },
      { id: 302, room_id: 2, room_name: "水泵直播间", account_name: "大号" },
    ],
    roomAccounts: [
      { room_id: 1, account_id: 1, display_name: "吹风机大号", normalized_name: "吹风机大号", status: "confirmed" },
      { room_id: 2, account_id: 6, display_name: "水泵大号", normalized_name: "水泵大号", status: "confirmed" },
    ],
  });

  assert.deepEqual(
    report.accountIdentityCandidates.map((candidate) => ({
      roomId: candidate.roomId,
      resolution: candidate.resolution,
      accountId: candidate.confirmedAccounts[0]?.accountId,
      matchBasis: candidate.confirmedAccounts[0]?.matchBasis,
    })),
    [
      { roomId: 1, resolution: "unique_room_nearest_suffix_candidate", accountId: 1, matchBasis: "room_display_name_nearest_suffix" },
      { roomId: 2, resolution: "unique_room_nearest_suffix_candidate", accountId: 6, matchBasis: "room_display_name_nearest_suffix" },
    ]
  );
});
