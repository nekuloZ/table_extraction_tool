const test = require("node:test");
const assert = require("node:assert/strict");

const submission = require("../extensions/qianchuan-material-capture/live-dashboard-submission.js");

const scope = { roomName: "水泵直播间", accountName: "大号" };

test("自动采集先校验页面场次，过期链接和缺少场次证据均不上传", () => {
  const sheet = { businessDate: "2026-09-24", startMinute: 9 * 60,
    endMinute: 12 * 60, roomName: "水泵直播间", accountName: "大号" };
  assert.throws(() => submission.assertSnapshotSessionForSheet({
    context: { liveRoomId: "old-room" },
    session: { liveStartTime: "2026/09/23 09:00:00",
      liveEndTime: "2026/09/23 11:00:00", status: "ended" },
  }, sheet), (error) => error.code === "PAGE_SESSION_STALE");
  assert.throws(() => submission.assertSnapshotSessionForSheet({ context: {}, session: {} }, sheet),
    (error) => error.code === "PAGE_SESSION_UNVERIFIED");
  assert.equal(submission.assertSnapshotSessionForSheet({
    context: { liveRoomId: "today-room" },
    session: { liveStartTime: "2026/09/24 09:02:00", status: "live" },
  }, sheet).liveRoomId, "today-room");
});

test("跨零点查询排班时使用上海业务日期的昨天和今天", () => {
  assert.deepEqual(submission.scheduleLookupDates("2026-07-17"), [
    "2026-07-16",
    "2026-07-17",
  ]);
  assert.deepEqual(submission.scheduleLookupDates("2026-08-01"), [
    "2026-07-31",
    "2026-08-01",
  ]);
});

test("直播大屏提交规则精确匹配跨日排班", () => {
  const entries = [
    {
      id: 41,
      scheduleDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 21 * 60,
      endMinute: 24 * 60 + 60,
    },
    {
      id: 42,
      scheduleDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "小号",
      startMinute: 21 * 60,
      endMinute: 23 * 60,
    },
  ];

  const now = new Date("2026-07-10T22:30:00+08:00");
  const current = submission.currentSchedule(entries, scope, now);
  assert.equal(current.id, 41);
  assert.equal(current.endAt.toISOString(), "2026-07-10T17:00:00.000Z");

  assert.deepEqual(
    submission.dueSchedules(entries, scope, new Date("2026-07-11T01:00:59+08:00")),
    []
  );
  assert.deepEqual(
    submission.dueSchedules(entries, scope, new Date("2026-07-11T01:01:00+08:00"))
      .map((entry) => entry.id),
    [41]
  );
});

test("自动提交只允许在排班结束后 1 至 6 分钟内执行", () => {
  const entries = [{
    id: 43,
    scheduleDate: "2026-07-10",
    roomName: "水泵直播间",
    accountName: "大号",
    startMinute: 20 * 60,
    endMinute: 22 * 60,
  }];
  assert.equal(
    submission.dueSchedules(
      entries,
      scope,
      new Date("2026-07-10T22:00:59+08:00")
    ).length,
    0
  );
  assert.deepEqual(
    submission.dueSchedules(
      entries,
      scope,
      new Date("2026-07-10T22:01:00+08:00")
    ).map((entry) => entry.id),
    [43]
  );
  assert.deepEqual(
    submission.dueSchedules(
      entries,
      scope,
      new Date("2026-07-10T22:06:00+08:00")
    ).map((entry) => entry.id),
    [43]
  );
  assert.equal(
    submission.dueSchedules(
      entries,
      scope,
      new Date("2026-07-10T22:06:01+08:00")
    ).length,
    0
  );
});

test("自动提交按实际数据单分段结束时间定位续播段", () => {
  const sheets = [
    {
      id: 81,
      segmentNo: 1,
      scheduleEntryId: 43,
      businessDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      hostName: "甲",
      startMinute: 13 * 60 + 30,
      endMinute: 14 * 60 + 20,
    },
    {
      id: 82,
      segmentNo: 2,
      scheduleEntryId: 43,
      businessDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      hostName: "甲",
      startMinute: 14 * 60 + 30,
      endMinute: 15 * 60 + 30,
    },
  ];

  assert.deepEqual(
    submission.dueDataSheets(sheets, scope, new Date("2026-07-10T14:21:00+08:00"))
      .map((sheet) => sheet.id),
    [81]
  );
  assert.deepEqual(
    submission.dueDataSheets(sheets, scope, new Date("2026-07-10T15:31:00+08:00"))
      .map((sheet) => sheet.id),
    [82]
  );
});

test("千川子数据单没有排班号时，仍按自身实际结束时间进入自动上传窗口", () => {
  const childSheet = {
    id: 1086,
    liveDataSheetId: 1027,
    scheduleEntryId: null,
    businessDate: "2026-08-22",
    roomName: "水泵直播间",
    accountName: "小小号",
    hostName: "邓旋颖",
    startMinute: 6 * 60,
    endMinute: 10 * 60,
    status: "pending",
  };

  assert.deepEqual(submission.scheduleFromDataSheet(childSheet), {
    id: null,
    scheduleDate: "2026-08-22",
    roomName: "水泵直播间",
    accountName: "小小号",
    hostNames: ["邓旋颖"],
    startMinute: 360,
    endMinute: 600,
  });
  assert.deepEqual(
    submission.dueDataSheets(
      [childSheet],
      { roomName: "水泵直播间", accountName: "小小号" },
      new Date("2026-08-22T10:01:00+08:00")
    ).map((sheet) => sheet.id),
    [1086]
  );
});

test("自动提交跳过已标记未开播或已完成的实际数据单", () => {
  const sheets = [
    {
      id: 83,
      scheduleEntryId: 43,
      businessDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 13 * 60 + 30,
      endMinute: 14 * 60 + 20,
      status: "not_started",
    },
    {
      id: 84,
      scheduleEntryId: 43,
      businessDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 14 * 60 + 30,
      endMinute: 15 * 60 + 30,
      status: "completed",
    },
  ];

  assert.deepEqual(
    submission.dueDataSheets(sheets, scope, new Date("2026-07-10T15:31:00+08:00")),
    []
  );
});
test("手动提交按结束时间选择最近且已经开始的排班", () => {
  const entries = [
    {
      id: 61,
      scheduleDate: "2026-07-16",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 12 * 60,
      endMinute: 14 * 60,
    },
    {
      id: 62,
      scheduleDate: "2026-07-16",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 14 * 60,
      endMinute: 16 * 60,
    },
    {
      id: 63,
      scheduleDate: "2026-07-16",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 18 * 60,
      endMinute: 20 * 60,
    },
  ];

  assert.equal(
    submission.closestEndSchedule(entries, scope, new Date("2026-07-16T14:01:00+08:00")).id,
    61
  );
  assert.equal(
    submission.closestEndSchedule(entries, scope, new Date("2026-07-16T15:40:00+08:00")).id,
    62
  );
  assert.equal(
    submission.closestEndSchedule(entries, scope, new Date("2026-07-16T10:00:00+08:00")),
    null
  );
});

test("零点后手动提交选择上一业务日刚结束的跨日排班", () => {
  const entries = [
    {
      id: 70,
      scheduleDate: "2026-07-16",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 20 * 60,
      endMinute: 24 * 60,
    },
  ];

  const target = submission.closestEndSchedule(
    entries,
    scope,
    new Date("2026-07-17T00:03:30+08:00")
  );
  assert.equal(target.id, 70);
  assert.equal(target.endAt.toISOString(), "2026-07-16T16:00:00.000Z");
});

test("当前无排班时只把下一场作为辅助信息", () => {
  const entries = [
    {
      id: 51,
      scheduleDate: "2026-07-11",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 16 * 60,
      endMinute: 20 * 60,
    },
  ];
  const now = new Date("2026-07-11T01:36:00+08:00");
  assert.equal(submission.currentSchedule(entries, scope, now), null);
  const next = submission.nextSchedule(entries, scope, now);
  assert.equal(next.id, 51);
  assert.equal(next.startAt.toISOString(), "2026-07-11T08:00:00.000Z");
});test("直播大屏只提交刚同步的结构化快照", () => {
  const now = new Date("2026-07-10T22:00:00+08:00");
  assert.equal(
    submission.isSnapshotFresh({ lastSeenAt: "2026-07-10T21:56:00+08:00" }, now),
    true
  );
  assert.equal(
    submission.isSnapshotFresh({ lastSeenAt: "2026-07-10T21:54:59+08:00" }, now),
    false
  );
});

test("平台结束时间可独立标记下播，不参与当前排班时间计算", () => {
  const endedAt = submission.sessionEndedAt({
    liveEndTime: "2026/07/11 00:00:44",
    status: "ended",
  });
  assert.equal(endedAt, "2026-07-10T16:00:44.000Z");
  assert.equal(
    submission.hasSessionEnded({ liveEndTime: "2026/07/11 00:00:44" }),
    true
  );
  assert.equal(submission.hasSessionEnded({ liveEndTime: "" }), false);
});

test("直播大屏指标映射保持原始值，在线人数使用实时在线字段", () => {
  const metrics = submission.mapLiveDashboardMetrics({
    liveRevenue: { value: 1680 },
    dealPeople: { value: 12 },
    averageOnlineUsers: { value: 86 },
    exposureCount: { value: "not-a-number" },
  });

  assert.deepEqual(metrics.liveRevenue, { value: 1680, source: "compass_dom" });
  assert.deepEqual(metrics.dealPeople, { value: 12, source: "compass_dom" });
  assert.deepEqual(metrics.onlineViewers, { value: 86, source: "compass_dom" });
  assert.equal(metrics.exposureCount, undefined);
});

test("同一排班、房间和开播时间生成稳定的提交防重键", () => {
  const input = {
    scheduleEntryId: 41,
    liveRoomId: "7660867778835958571",
    liveStartTime: "2026/7/10 19:59:00",
  };
  assert.equal(
    submission.submissionKey(input),
    submission.submissionKey({ ...input })
  );
  assert.notEqual(
    submission.submissionKey(input),
    submission.submissionKey({ ...input, scheduleEntryId: 42 })
  );
});

test("结构化导入只携带可校验的浏览器容器上下文", () => {
  const payload = submission.buildStructuredImportPayload({
    metrics: { liveRevenue: { value: 1680, source: "compass_dom" } },
    captureContext: {
      installationId: "install-a",
      containerId: "container-a",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      cookie: "must-not-leak",
      profilePath: "C:\\private-profile",
    },
  });

  assert.deepEqual(payload, {
    metrics: { liveRevenue: { value: 1680, source: "compass_dom" } },
    productName: "",
    captureContext: {
      installationId: "install-a",
      containerId: "container-a",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
    },
  });
});
test("结构化导入可携带场次防重键而不影响旧调用", () => {
  const payload = submission.buildStructuredImportPayload({
    metrics: { liveRevenue: { value: 1680, source: "compass_dom" } },
    source: "compass_dashboard",
    submissionKey: "41|room-1|2026-07-10T12:00:00.000Z",
    forceOverwrite: true,
  });

  assert.equal(payload.source, "compass_dashboard");
  assert.equal(payload.submissionKey, "41|room-1|2026-07-10T12:00:00.000Z");
  assert.equal(payload.forceOverwrite, true);
});
test("手动数据单保留当前和上一业务日同直播间同账号，并以最近业务日优先", () => {
  const sheets = submission.recentDataSheets([
    {
      sheets: [
        { id: 3, scheduleEntryId: 103, businessDate: "2026-07-18", roomName: "水泵直播间", accountName: "大号", hostName: "乙", startMinute: 14 * 60, endMinute: 16 * 60 },
        { id: 1, scheduleEntryId: 101, businessDate: "2026-07-18", roomName: "水泵直播间", accountName: "大号", hostName: "甲", startMinute: 10 * 60, endMinute: 12 * 60 },
        { id: 2, scheduleEntryId: 102, businessDate: "2026-07-18", roomName: "水泵直播间", accountName: "小号", hostName: "甲", startMinute: 12 * 60, endMinute: 14 * 60 },
      ],
    },
    {
      sheets: [
        { id: 4, scheduleEntryId: 104, businessDate: "2026-07-17", roomName: "水泵直播间", accountName: "大号", hostName: "丙", startMinute: 16 * 60, endMinute: 18 * 60 },
      ],
    },
  ], { roomName: "水泵直播间", accountName: "大号" });

  assert.deepEqual(sheets.map((sheet) => sheet.id), [1, 3, 4]);
  assert.deepEqual(submission.scheduleFromDataSheet(sheets[0]), {
    id: 101,
    scheduleDate: "2026-07-18",
    roomName: "水泵直播间",
    accountName: "大号",
    hostNames: ["甲"],
    startMinute: 600,
    endMinute: 720,
  });
});

test("自动上传按执行器和实际数据单生成稳定 key，不受快照指纹影响", () => {
  assert.equal(
    submission.autoSubmissionKey({ executorInstanceId: "executor-1", targetSheetId: 81 }),
    "auto:executor-1:sheet:81"
  );
  assert.notEqual(
    submission.autoSubmissionKey({ executorInstanceId: "executor-1", targetSheetId: 81 }),
    submission.autoSubmissionKey({ executorInstanceId: "executor-1", targetSheetId: 82 })
  );
  assert.equal(
    submission.autoUploadScopeKey({
      profileId: "compass_live_dashboard",
      roomName: "水泵直播间",
      accountName: "小小号",
      accountId: 45,
    }),
    '["compass_live_dashboard","account",45]'
  );
});

test("已重绑账号按 accountId 汇集跨直播间数据单，不再按名称和房间猜测", () => {
  const scope = {
    profileId: "compass_live_dashboard",
    roomName: "吹风机直播间",
    accountName: "共用小号",
    accountId: 45,
  };
  const sheets = submission.matchingDataSheets([
    { id: 1, accountId: 45, roomName: "吹风机直播间", accountName: "共用小号", startMinute: 600, endMinute: 720 },
    { id: 2, accountId: 45, roomName: "水泵直播间", accountName: "共用小号", startMinute: 720, endMinute: 840 },
    { id: 3, accountId: 46, roomName: "吹风机直播间", accountName: "共用小号", startMinute: 840, endMinute: 960 },
    { id: 4, roomName: "吹风机直播间", accountName: "共用小号", startMinute: 960, endMinute: 1080 },
  ], scope);

  assert.deepEqual(sheets.map((sheet) => sheet.id), [1, 2]);
  assert.equal(
    submission.autoUploadScopeKey({ ...scope, roomName: "水泵直播间" }),
    submission.autoUploadScopeKey(scope)
  );
});

test("自动上传规划器以实际数据单结束时刻计算跨日目标，并在窗口外转人工处理", () => {
  const executor = {
    id: "executor-1",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
  };
  const sheets = [{
    id: 91,
    segmentNo: 2,
    scheduleEntryId: 43,
    businessDate: "2026-07-10",
    roomName: "水泵直播间",
    accountName: "大号",
    hostName: "甲",
    startMinute: 23 * 60,
    endMinute: 24 * 60 + 10,
    status: "pending",
  }];
  const scheduled = submission.planAutoUpload({
    executor,
    sheets,
    delayMinutes: 3,
    now: new Date("2026-07-11T00:11:00+08:00"),
  });
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.current.targetAt, "2026-07-10T16:13:00.000Z");
  assert.equal(scheduled.current.segmentNo, 2);

  const expired = submission.planAutoUpload({
    executor,
    sheets,
    delayMinutes: 3,
    now: new Date("2026-07-11T00:19:00+08:00"),
  });
  assert.equal(expired.status, "attention");
  assert.equal(expired.queue.attentionCount, 1);
});


test("手动补救会终止同一数据单的自动重试，并保留恢复状态", () => {
  const executor = {
    id: "executor-recovery",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "小号",
    accountId: 7,
  };
  const planned = submission.planAutoUpload({
    executor,
    sheets: [{
      id: 1186,
      segmentNo: 1,
      scheduleEntryId: 1292,
      businessDate: "2026-09-02",
      roomName: "水泵直播间",
      accountName: "小号",
      accountId: 7,
      startMinute: 13 * 60,
      endMinute: 16 * 60,
      status: "pending",
    }],
    records: {
      records: {
        "auto:executor-recovery:sheet:1186": {
          autoSubmissionKey: "auto:executor-recovery:sheet:1186",
          profileId: "compass_live_dashboard",
          roomName: "水泵直播间",
          accountName: "小号",
          accountId: 7,
          targetSheetId: 1186,
          phase: "recovered_manually",
          recoveryMode: "manual",
          updatedAt: "2026-09-02T08:34:59.827Z",
        },
      },
    },
    now: new Date("2026-09-02T16:06:00+08:00"),
  });

  assert.equal(planned.status, "idle");
  assert.equal(planned.latestResult.phase, "recovered_manually");
  assert.equal(planned.latestResult.recoveryMode, "manual");
});
test("自动上传规划器优先最早需处理的数据单，旧记录不阻止续播段", () => {
  const executor = {
    id: "executor-1",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
  };
  const sheets = [
    { id: 100, segmentNo: 1, scheduleEntryId: 43, businessDate: "2026-07-10", roomName: "水泵直播间", accountName: "大号", startMinute: 10 * 60, endMinute: 11 * 60, status: "pending" },
    { id: 101, segmentNo: 2, scheduleEntryId: 43, businessDate: "2026-07-10", roomName: "水泵直播间", accountName: "大号", startMinute: 11 * 60 + 10, endMinute: 12 * 60, status: "pending" },
  ];
  const records = {
    records: {
      "auto:executor-1:sheet:100": {
        autoSubmissionKey: "auto:executor-1:sheet:100",
        profileId: "compass_live_dashboard",
        roomName: "水泵直播间",
        accountName: "大号",
        targetSheetId: 100,
        phase: "submitted",
        updatedAt: "2026-07-10T03:01:00.000Z",
      },
    },
  };
  const planned = submission.planAutoUpload({
    executor,
    sheets,
    records,
    now: new Date("2026-07-10T12:07:00+08:00"),
  });
  assert.equal(planned.current.sheetId, 101);
  assert.equal(planned.current.status, "attention");
  assert.equal(planned.latestResult.targetSheetId, 100);
});

test("自动上传规划器接受 0 到 15 分钟的边界延迟", () => {
  const executor = {
    id: "executor-1",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
  };
  const sheets = [{
    id: 102,
    segmentNo: 1,
    scheduleEntryId: 44,
    businessDate: "2026-07-10",
    roomName: "水泵直播间",
    accountName: "大号",
    startMinute: 60,
    endMinute: 120,
    status: "pending",
  }];
  const now = new Date("2026-07-10T02:00:00+08:00");

  const zeroDelay = submission.planAutoUpload({ executor, sheets, delayMinutes: 0, now });
  const fifteenDelay = submission.planAutoUpload({ executor, sheets, delayMinutes: 15, now });
  const invalidDelay = submission.planAutoUpload({ executor, sheets, delayMinutes: 16, now });

  assert.equal(zeroDelay.policy.delayMinutes, 0);
  assert.equal(zeroDelay.current.status, "due_now");
  assert.equal(fifteenDelay.policy.delayMinutes, 15);
  assert.equal(fifteenDelay.current.status, "scheduled");
  assert.equal(fifteenDelay.current.targetAt, "2026-07-09T18:15:00.000Z");
  assert.equal(invalidDelay.policy.delayMinutes, 1);
  assert.equal(invalidDelay.policy.source, "default");
});

test("上传中的数据单使用短租约，扩展重载后不会永久卡住", () => {
  const executor = {
    id: "executor-1",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
  };
  const sheets = [{
    id: 103,
    segmentNo: 1,
    scheduleEntryId: 44,
    businessDate: "2026-07-10",
    roomName: "水泵直播间",
    accountName: "大号",
    startMinute: 60,
    endMinute: 120,
    status: "pending",
  }];
  const records = {
    records: {
      "auto:executor-1:sheet:103": {
        autoSubmissionKey: "auto:executor-1:sheet:103",
        profileId: "compass_live_dashboard",
        roomName: "水泵直播间",
        accountName: "大号",
        targetSheetId: 103,
        phase: "submitting",
        attemptedAt: "2026-07-09T18:01:00.000Z",
        leaseExpiresAt: "2026-07-09T18:04:00.000Z",
      },
    },
  };

  const active = submission.planAutoUpload({
    executor, sheets, records, now: new Date("2026-07-10T02:03:00+08:00"),
  });
  const expired = submission.planAutoUpload({
    executor, sheets, records: {
      records: {
        ...records.records,
        "auto:executor-1:sheet:103": {
          ...records.records["auto:executor-1:sheet:103"],
          leaseExpiresAt: "2026-07-09T18:02:00.000Z",
        },
      },
    }, now: new Date("2026-07-10T02:03:00+08:00"),
  });

  assert.equal(active.current.status, "submitting");
  assert.equal(expired.current.status, "retrying");
});

test("自动上传状态按平台、直播间和账号隔离，不串最近结果", () => {
  const executor = {
    id: "executor-a",
    profileId: "compass_live_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
  };
  const records = {
    records: {
      "auto:executor-a:sheet:104": {
        autoSubmissionKey: "auto:executor-a:sheet:104",
        profileId: "compass_live_dashboard",
        roomName: "水泵直播间",
        accountName: "大号",
        targetSheetId: 104,
        phase: "submitted",
        updatedAt: "2026-07-09T18:10:00.000Z",
      },
      "auto:executor-b:sheet:105": {
        autoSubmissionKey: "auto:executor-b:sheet:105",
        profileId: "compass_live_dashboard",
        roomName: "水泵直播间",
        accountName: "小号",
        targetSheetId: 105,
        phase: "failed",
        updatedAt: "2026-07-09T18:12:00.000Z",
      },
    },
  };
  const planned = submission.planAutoUpload({
    executor,
    sheets: [{
      id: 104,
      businessDate: "2026-07-10",
      roomName: "水泵直播间",
      accountName: "大号",
      startMinute: 60,
      endMinute: 120,
      status: "pending",
    }],
    records,
    now: new Date("2026-07-10T02:15:00+08:00"),
  });

  assert.equal(planned.status, "idle");
  assert.equal(planned.latestResult.targetSheetId, 104);
  assert.equal(planned.latestResult.phase, "submitted");
});
