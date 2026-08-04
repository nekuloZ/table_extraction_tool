const {
  parseScheduleFile,
  parseScheduleText,
  splitHosts,
} = require("../domain/schedule-parser");
const { toShanghaiDate } = require("../db");
const {
  CONTROL_SHIFT_ASSIGNMENT,
  buildControlShiftReport,
  buildControlShiftReportFromShift,
  buildManualControlShiftReport,
} = require("../domain/control-shift");
const { isScheduleEntryLocked } = require("../domain/schedule-lock");
const { addDays, normalizeDate, scheduleError } = require("./schedule-core");
const {
  buildScheduleExportWorkbook,
  formatExportFilename,
  normalizeExportRange,
} = require("./schedule-export");
const {
  formatDayScheduleCard,
  formatDayScheduleMessage,
  groupDayScheduleEntries,
  normalizeRoomTargetMap,
  normalizeShareTarget,
  shareTargetKey,
} = require("./schedule-share");

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

const STREAMER_COOPERATION_STATUSES = new Set([
  "trialing",
  "full_time",
  "part_time",
]);

const LEGACY_STREAMER_COOPERATION_STATUS_MAP = new Map([
  ["trial_converted_full_time", "full_time"],
  ["trial_converted_part_time", "part_time"],
  ["trial_abandoned", "trialing"],
]);

const CONTROL_OPERATOR_OPTIONS = Object.freeze(Object.values(CONTROL_SHIFT_ASSIGNMENT));

function normalizeCooperationStatus(value) {
  const status = String(value || "full_time").trim();
  if (STREAMER_COOPERATION_STATUSES.has(status)) return status;
  return LEGACY_STREAMER_COOPERATION_STATUS_MAP.get(status) || "";
}

function isLegacyAbandonedStatus(value) {
  return String(value || "").trim() === "trial_abandoned";
}

function normalizeOptionalDate(value, fieldName) {
  if (value === undefined || value === null || value === "") return "";
  try {
    return normalizeDate(value);
  } catch {
    throw scheduleError(`${fieldName}格式应为 YYYY-MM-DD`);
  }
}

function normalizeMinute(value, name, maximum = 1440) {
  const minute = Number(value);
  if (!Number.isInteger(minute) || minute < 0 || minute > maximum) {
    throw scheduleError(`${name}无效`);
  }
  return minute;
}

function normalizeEntry(input, { source = "manual" } = {}) {
  const scheduleDate = normalizeDate(input.scheduleDate);
  const roomName = String(input.roomName || "").trim();
  const startMinute = normalizeMinute(input.startMinute, "开始时间");
  const endMinute = normalizeMinute(input.endMinute, "结束时间", 2880);
  if (!roomName) throw scheduleError("请填写直播间名称");
  if (startMinute >= 1440 || endMinute <= startMinute) {
    throw scheduleError("结束时间必须晚于开始时间");
  }
  if (endMinute - startMinute < 30) {
    throw scheduleError("单场直播至少 30 分钟");
  }
  if (endMinute - startMinute > 1440) {
    throw scheduleError("单场直播不能超过 24 小时");
  }
  const hostNames = Array.isArray(input.hostNames)
    ? [...new Set(input.hostNames.map((name) => String(name).trim()).filter(Boolean))]
    : splitHosts(input.hostNames);
  if (hostNames.length !== 1) {
    throw scheduleError("一条排班只能选择一位主播");
  }
  const accountName = String(input.accountName || "").trim();
  if (!accountName) throw scheduleError("请选择直播账号");
  return {
    scheduleDate,
    roomName,
    startMinute,
    endMinute,
    hostNames,
    accountName,
    notes: String(input.notes || "").trim(),
    source,
  };
}

function normalizeCorrectionReason(value) {
  const reason = String(value || "").trim();
  if (reason.length < 2 || reason.length > 300) {
    throw scheduleError("修正原因请填写 2 到 300 个字符");
  }
  return reason;
}

function requireEntryRevision(value) {
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw scheduleError("排班版本信息缺失，请刷新后重试", 409);
  }
  return revision;
}

function normalizeBusinessDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value || "").slice(0, 10);
}

function shanghaiDateTimeText(date = new Date()) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(date)
    .replace(/\//g, "-");
}

function controlShiftRecordDate(row) {
  return normalizeBusinessDate(row?.scheduleDate || row?.schedule_date);
}

function controlShiftFromRecord(row) {
  if (!row) return null;
  return {
    startMinute: Number(row.startMinute ?? row.start_minute),
    endMinute: Number(row.endMinute ?? row.end_minute),
    handoffMinute: Number(row.handoffMinute ?? row.handoff_minute),
    earlyOperator: String(row.earlyOperator ?? row.early_operator ?? "").trim(),
    lateOperator: String(row.lateOperator ?? row.late_operator ?? "").trim(),
  };
}

function buildExportControlShiftReports({ range, entries, snapshots, overrides }) {
  const entriesByDate = new Map();
  for (const entry of entries) {
    const date = entry.scheduleDate;
    if (!entriesByDate.has(date)) entriesByDate.set(date, []);
    entriesByDate.get(date).push(entry);
  }
  const snapshotsByDate = new Map(
    (snapshots || []).map((row) => [controlShiftRecordDate(row), row])
  );
  const overridesByDate = new Map(
    (overrides || []).map((row) => [controlShiftRecordDate(row), row])
  );
  const reports = [];
  for (let date = range.startDate; date <= range.endDate; date = addDays(date, 1)) {
    reports.push(buildControlShiftReportForDate({
      date,
      entries: entriesByDate.get(date) || [],
      snapshot: snapshotsByDate.get(date),
      override: overridesByDate.get(date),
    }));
  }
  return reports;
}

function buildControlShiftReportForDate({ date, entries = [], snapshot = null, override = null }) {
  if (override) {
    return buildManualControlShiftReport({ date, shift: controlShiftFromRecord(override) });
  }
  if (snapshot) {
    return buildControlShiftReportFromShift({ date, shift: controlShiftFromRecord(snapshot) });
  }
  return buildControlShiftReport({ date, scheduleEntries: entries });
}

function serializeActualExportSheet(row) {
  const scheduleEntryId = row.schedule_entry_id ?? row.scheduleEntryId;
  const parsedScheduleEntryId = Number(scheduleEntryId);
  return {
    scheduleEntryId: Number.isSafeInteger(parsedScheduleEntryId) ? parsedScheduleEntryId : null,
    segmentNo: Number(row.segment_no ?? row.segmentNo ?? 1),
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    status: row.status || "",
    contextOverridden: row.context_overridden ?? row.contextOverridden ?? false,
  };
}

function serializeEntry(row, { referenceTime = new Date() } = {}) {
  const entry = {
    id: Number(row.id),
    revision: Number(row.revision ?? 1),
    scheduleDate: normalizeBusinessDate(
      row.schedule_date || row.scheduleDate
    ),
    roomName: row.room_name || row.roomName || "",
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    hostNames: Array.isArray(row.host_names || row.hostNames)
      ? row.host_names || row.hostNames
      : [],
    accountName: row.account_name || row.accountName || "",
    notes: row.notes || "",
    source: row.source || "manual",
    lockedAt: row.locked_at ?? row.lockedAt ?? null,
    correctionCount: Number(row.correction_count ?? row.correctionCount ?? 0),
  };
  const isLocked = isScheduleEntryLocked(entry, referenceTime);
  return {
    ...entry,
    isCorrected: entry.correctionCount > 0,
    isLocked,
    lockReason: isLocked
      ? "已开播，排班不可修改"
      : "",
  };
}

function serializeCorrection(row) {
  return {
    id: Number(row.id),
    scheduleEntryId: Number(row.schedule_entry_id ?? row.scheduleEntryId),
    baseRevision: Number(row.base_revision ?? row.baseRevision),
    correctionRevision: Number(
      row.correction_revision ?? row.correctionRevision
    ),
    reason: String(row.reason || ""),
    before: row.before_snapshot ?? row.beforeSnapshot ?? {},
    after: row.after_snapshot ?? row.afterSnapshot ?? {},
    correctedAt: row.created_at ?? row.createdAt ?? null,
  };
}

function serializeRoom(row) {
  return {
    slotIndex: Number(row.slot_index ?? row.slotIndex),

    name: String(row.name || ""),
    larkChatId: String(row.lark_chat_id || row.larkChatId || ""),
    accountNames: normalizeAccountNames(row.account_names ?? row.accountNames),
  };
}

function normalizeAccountNames(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.reduce((names, item) => {
    const name = String(item || "").trim();
    const key = name.toLocaleLowerCase("zh-CN");
    if (!name || seen.has(key)) return names;
    if (name.length > 30) {
      throw scheduleError("账号名称不能超过 30 个字符");
    }
    seen.add(key);
    names.push(name);
    return names;
  }, []);
}

function normalizeLarkChatId(value) {
  const chatId = String(value || "").trim();
  if (chatId.length > 160) {
    throw scheduleError("飞书群 chat_id 不能超过 160 个字符");
  }
  return chatId;
}

function normalizeRoomPatch(input) {
  const patch =
    input && typeof input === "object" && !Array.isArray(input)
      ? input
      : { name: input };
  const hasName = hasOwn(patch, "name");
  const hasLarkChatId = hasOwn(patch, "larkChatId") || hasOwn(patch, "lark_chat_id");
  const hasAccountNames =
    hasOwn(patch, "accountNames") || hasOwn(patch, "account_names");
  const next = {
    hasName,
    hasLarkChatId,
    hasAccountNames,
  };
  if (hasName) {
    next.name = String(patch.name || "").trim();
    if (!next.name) throw scheduleError("直播间名称不能为空");
    if (next.name.length > 40) {
      throw scheduleError("直播间名称不能超过 40 个字符");
    }
  }
  if (hasLarkChatId) {
    next.larkChatId = normalizeLarkChatId(
      hasOwn(patch, "larkChatId") ? patch.larkChatId : patch.lark_chat_id
    );
  }
  if (hasAccountNames) {
    const accountNames = hasOwn(patch, "accountNames")
      ? patch.accountNames
      : patch.account_names;
    if (!Array.isArray(accountNames)) {
      throw scheduleError("直播间账号必须是数组");
    }
    next.accountNames = normalizeAccountNames(accountNames);
  }
  if (!hasName && !hasLarkChatId && !hasAccountNames) {
    throw scheduleError("请填写直播间名称、账号或飞书群 chat_id");
  }
  return next;
}

function normalizeRoomNames(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.map((name) => String(name || "").trim()).filter(Boolean)
    ),
  ];
}

function serializeStreamer(row) {
  const rawCooperationStatus =
    row.cooperation_status || row.cooperationStatus || "full_time";
  const cooperationStatus = normalizeCooperationStatus(rawCooperationStatus);
  return {
    id: Number(row.id),

    name: String(row.name || ""),
    roomNames: normalizeRoomNames(row.room_names || row.roomNames),
    cooperationStatus: cooperationStatus || "full_time",
    startedOn: normalizeBusinessDate(row.started_on || row.startedOn || ""),
    trialStartedOn: normalizeBusinessDate(
      row.trial_started_on || row.trialStartedOn || ""
    ),
    notes: String(row.notes || ""),
    isActive: isLegacyAbandonedStatus(rawCooperationStatus)
      ? false
      : Boolean(row.is_active ?? row.isActive),
  };
}

function normalizeStreamer(input, { defaultActive = true } = {}) {
  const name = String(input?.name || "").trim();
  if (!name) throw scheduleError("主播名称不能为空");
  if (name.length > 40) {
    throw scheduleError("主播名称不能超过 40 个字符");
  }
  const rawCooperationStatus = String(
    input?.cooperationStatus || "full_time"
  ).trim();
  const cooperationStatus = normalizeCooperationStatus(rawCooperationStatus);
  if (!cooperationStatus) {
    throw scheduleError("主播合作阶段无效");
  }
  const notes = String(input?.notes || "").trim();
  if (notes.length > 200) {
    throw scheduleError("主播备注不能超过 200 个字符");
  }
  const isLegacyAbandoned = isLegacyAbandonedStatus(rawCooperationStatus);
  return {
    name,
    roomNames: normalizeRoomNames(input?.roomNames),
    cooperationStatus,
    startedOn: normalizeOptionalDate(input?.startedOn, "合作开始日期"),
    trialStartedOn: normalizeOptionalDate(input?.trialStartedOn, "试播日期"),
    notes,
    isActive: isLegacyAbandoned
      ? false
      : input?.isActive === undefined
        ? defaultActive
        : Boolean(input.isActive),
  };
}

function roomNameSet(rows) {
  return new Set(
    (rows || []).map((row) => String(row.name || "").trim()).filter(Boolean)
  );
}

function validateGroup(group) {
  const scheduleDate = normalizeDate(group.scheduleDate);
  const roomName = String(group.roomName || "").trim();
  if (!roomName) throw scheduleError("导入数据缺少直播间名称");
  const entries = (group.entries || [])
    .map((entry) =>
      normalizeEntry(
        {
          ...entry,
          scheduleDate,
          roomName,
        },
        { source: "import" }
      )
    )
    .sort((a, b) => a.startMinute - b.startMinute);
  if (!entries.length) throw scheduleError("导入数据没有有效排班");
  for (let index = 1; index < entries.length; index += 1) {
    if (entries[index].startMinute < entries[index - 1].endMinute) {
      throw scheduleError(
        `${roomName} 存在重叠时段，请先修正导入预览`
      );
    }
  }
  return { scheduleDate, roomName, entries };
}

function importGroupSummary(group, rows = []) {
  return {
    scheduleDate: group.scheduleDate,
    roomName: group.roomName,
    count: rows.length,
  };
}

function normalizeRecallDeliveries(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw scheduleError("缺少本次发送的飞书消息，无法撤回");
  }

  const messageIds = new Set();
  const deliveries = [];
  for (const delivery of value) {
    const messageId = String(delivery?.messageId || "").trim();
    if (!messageId || messageIds.has(messageId)) continue;
    messageIds.add(messageId);
    deliveries.push({
      messageId,
      rooms: Array.isArray(delivery?.rooms)
        ? delivery.rooms.map((room) => String(room || "").trim()).filter(Boolean)
        : [],
      target: {
        chatId: String(delivery?.target?.chatId || "").trim() || null,
        receiveIdType:
          String(delivery?.target?.receiveIdType || "").trim() || null,
      },
    });
  }

  if (!deliveries.length) {
    throw scheduleError("本次发送未返回可撤回的飞书消息");
  }
  return deliveries;
}

function createScheduleService({
  repository,
  now = () => new Date(),
  larkMessenger = null,
  scheduleRoomTargets = {},
  syncDataSheets = null,
  liveDataSheetRepository = null,
}) {
  const roomTargetMap = normalizeRoomTargetMap(scheduleRoomTargets);

  function lockedEntryLabel(entry) {
    const value = serializeEntry(entry);
    const hour = String(Math.floor(value.startMinute / 60)).padStart(2, "0");
    const minute = String(value.startMinute % 60).padStart(2, "0");
    return `${value.scheduleDate} ${value.roomName} ${hour}:${minute}`;
  }

  function assertScheduleEntriesEditable(entries, referenceTime = now()) {
    const locked = (entries || []).filter((entry) =>
      isScheduleEntryLocked(entry, referenceTime)
    );
    if (!locked.length) return;

    const labels = [...new Set(locked.map(lockedEntryLabel))];
    throw scheduleError(
      `以下场次已开播，排班不可修改：${labels.join("、")}`,
      409
    );
  }

  async function assertImportGroupsEditable(groups) {
    const referenceTime = now();
    assertScheduleEntriesEditable(
      groups.flatMap((group) => group.entries),
      referenceTime
    );
    if (!repository.listEntries) return;

    for (const group of groups) {
      const existing = await repository.listEntries(group.scheduleDate);
      const matchingRoom = existing.filter(
        (entry) =>
          String(entry.room_name || entry.roomName || "").trim() === group.roomName
      );
      assertScheduleEntriesEditable(matchingRoom, referenceTime);
    }
  }

  async function assertCopyDayEditable(sourceDate, targetDate) {
    if (!repository.listEntries) return;
    const referenceTime = now();
    const [sourceEntries, targetEntries] = await Promise.all([
      repository.listEntries(sourceDate),
      repository.listEntries(targetDate),
    ]);
    assertScheduleEntriesEditable(targetEntries, referenceTime);
    assertScheduleEntriesEditable(
      sourceEntries.map((entry) => ({
        ...entry,
        scheduleDate: targetDate,
        schedule_date: targetDate,
      })),
      referenceTime
    );
  }

  async function assertCopyWeekEditable(sourceStart, targetStart) {
    if (!repository.listEntries) return;
    const referenceTime = now();
    for (let offset = 0; offset < 7; offset += 1) {
      const sourceDate = addDays(sourceStart, offset);
      const targetDate = addDays(targetStart, offset);
      const [sourceEntries, targetEntries] = await Promise.all([
        repository.listEntries(sourceDate),
        repository.listEntries(targetDate),
      ]);
      assertScheduleEntriesEditable(targetEntries, referenceTime);
      assertScheduleEntriesEditable(
        sourceEntries.map((entry) => ({
          ...entry,
          scheduleDate: targetDate,
          schedule_date: targetDate,
        })),
        referenceTime
      );
    }
  }

  async function synchronizeDataSheets(values = []) {
    if (typeof syncDataSheets !== "function") return;
    const dates = [
      ...new Set(
        values
          .map((value) =>
            normalizeBusinessDate(
              typeof value === "string"
                ? value
                : value?.schedule_date || value?.scheduleDate
            )
          )
          .filter(Boolean)
      ),
    ].sort();
    if (dates.length) await syncDataSheets(dates);
  }

  async function resolveDayControlShift(date, entries) {
    const endExclusiveDate = addDays(date, 1);
    const [snapshots, overrides] = await Promise.all([
      repository.listControlShiftSnapshots
        ? repository.listControlShiftSnapshots(date, endExclusiveDate)
        : Promise.resolve([]),
      repository.listControlShiftOverrides
        ? repository.listControlShiftOverrides(date, endExclusiveDate)
        : Promise.resolve([]),
    ]);
    return buildControlShiftReportForDate({
      date,
      entries,
      snapshot: snapshots[0] || null,
      override: overrides[0] || null,
    });
  }

  async function prepareStreamer(input, options = {}) {
    const streamer = normalizeStreamer(input, options);
    if (!repository.listRooms) return streamer;

    const rooms = await repository.listRooms();
    const allowedRooms = roomNameSet(rooms);
    if (!streamer.roomNames.length) {
      streamer.roomNames = [...allowedRooms];
    }
    const invalidRooms = streamer.roomNames.filter(
      (roomName) => !allowedRooms.has(roomName)
    );
    if (invalidRooms.length) {
      throw scheduleError(`直播间不存在：${invalidRooms.join("、")}`);
    }
    return streamer;
  }

  async function validateReferences(entry, { allowedInactiveNames = [] } = {}) {
    if (repository.findRoomByName) {
      const room = await repository.findRoomByName(entry.roomName);
      if (!room) {
        throw scheduleError("请选择已配置的直播间");
      }
    }
    if (entry.hostNames.length && repository.findStreamersByNames) {
      const streamers = await repository.findStreamersByNames(entry.hostNames);
      const activeStreamers = streamers.filter(
        (streamer) =>
          (streamer.is_active ?? streamer.isActive) &&
          !isLegacyAbandonedStatus(
            streamer.cooperation_status ?? streamer.cooperationStatus
          )
      );
      const activeNames = new Set(
        activeStreamers.map((streamer) => String(streamer.name).toLowerCase())
      );
      const allowedNames = new Set(
        allowedInactiveNames.map((name) => String(name).toLowerCase())
      );
      const invalidNames = entry.hostNames.filter(
        (name) =>
          !activeNames.has(name.toLowerCase()) &&
          !allowedNames.has(name.toLowerCase())
      );
      if (invalidNames.length) {
        throw scheduleError(
          `主播未录入或未录用/已归档：${invalidNames.join("、")}`
        );
      }
      const roomMatchedNames = new Set(
        activeStreamers
          .filter((streamer) => {
            const roomNames = normalizeRoomNames(
              streamer.room_names || streamer.roomNames
            );
            return (
              roomNames.length === 0 ||
              roomNames.includes(entry.roomName) ||
              allowedNames.has(String(streamer.name).toLowerCase())
            );
          })
          .map((streamer) => String(streamer.name).toLowerCase())
      );
      const roomMismatchNames = entry.hostNames.filter(
        (name) =>
          !roomMatchedNames.has(name.toLowerCase()) &&
          !allowedNames.has(name.toLowerCase())
      );
      if (roomMismatchNames.length) {
        throw scheduleError(
          `主播不属于当前直播间：${roomMismatchNames.join("、")}`
        );
      }
    }
  }

  return {
    async listRooms() {
      return (await repository.listRooms()).map(serializeRoom);
    },

    async renameRoom(slotValue, roomPatch) {
      const slotIndex = Number(slotValue);
      if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 5) {
        throw scheduleError("直播间序号无效");
      }
      const patch = normalizeRoomPatch(roomPatch);
      if (patch.hasName) {
        const existing = await repository.findRoomByName(patch.name);
        if (existing && Number(existing.slot_index) !== slotIndex) {
          throw scheduleError("该直播间名称已被使用");
        }
      }
      const update = {};
      if (patch.hasName) update.name = patch.name;
      if (patch.hasLarkChatId) update.larkChatId = patch.larkChatId;
      if (patch.hasAccountNames) update.accountNames = patch.accountNames;
      const room = repository.updateRoom
        ? await repository.updateRoom(slotIndex, update)
        : await repository.renameRoom(slotIndex, patch.name);
      if (!room) throw scheduleError("直播间不存在", 404);
      return serializeRoom(room);
    },

    async listStreamers() {
      return (await repository.listStreamers()).map(serializeStreamer);
    },

    async listOperators() {
      return CONTROL_OPERATOR_OPTIONS;
    },

    async createStreamer(input) {
      const streamer = await prepareStreamer(input);
      const existing = await repository.findStreamerByName(streamer.name);
      if (existing) throw scheduleError("主播名称已存在");
      return serializeStreamer(await repository.createStreamer(streamer));
    },

    async updateStreamer(id, input) {
      const existing = await repository.getStreamer(id);
      if (!existing) throw scheduleError("主播不存在", 404);
      const streamer = await prepareStreamer(input, {
        defaultActive: Boolean(existing.is_active ?? existing.isActive),
      });
      const duplicate = await repository.findStreamerByName(streamer.name);
      if (duplicate && Number(duplicate.id) !== Number(id)) {
        throw scheduleError("主播名称已存在");
      }
      const updated = await repository.updateStreamer(
        id,
        streamer,
        existing.name
      );
      if (!updated) throw scheduleError("主播不存在", 404);
      return serializeStreamer(updated);
    },

    async removeStreamer(id) {
      if (await repository.isStreamerUsed(id)) {
        throw scheduleError("主播已用于排班，请归档而不是删除");
      }
      const removed = await repository.deleteStreamer(id);
      if (!removed) throw scheduleError("主播不存在", 404);
      return { id: Number(removed.id) };
    },

    async listDay(scheduleDate = toShanghaiDate(now())) {
      const date = normalizeDate(scheduleDate);
      const referenceTime = now();
      return (await repository.listEntries(date)).map((entry) =>
        serializeEntry(entry, { referenceTime })
      );
    },

    async shareDay(input = {}) {
      const date = normalizeDate(input?.date || toShanghaiDate(now()));
      const roomName = String(input?.roomName || input?.room_name || "").trim();
      if (
        !larkMessenger?.sendInteractiveMessage &&
        !larkMessenger?.sendTextMessage
      ) {
        throw scheduleError("未配置飞书发送服务", 503);
      }
      const rows = await repository.listEntries(date);
      const controlShift = await resolveDayControlShift(date, rows);
      const referenceTime = now();
      const entries = rows
        .map((entry) => serializeEntry(entry, { referenceTime }))
        .filter((entry) => !roomName || entry.roomName === roomName);
      const manualTarget = normalizeShareTarget(input?.target);
      const buckets = [];

      if (manualTarget.chatId || !entries.length) {
        buckets.push({
          entries,
          rooms: groupDayScheduleEntries(date, entries).map(
            (group) => group.roomName
          ),
          target: manualTarget,
        });
      } else {
        const bucketMap = new Map();
        for (const group of groupDayScheduleEntries(date, entries)) {
          const target = roomTargetMap.get(group.roomName) || {};
          const key = shareTargetKey(target);
          if (!bucketMap.has(key)) {
            bucketMap.set(key, {
              entries: [],
              rooms: [],
              target,
            });
          }
          const bucket = bucketMap.get(key);
          bucket.entries.push(...group.entries);
          bucket.rooms.push(group.roomName);
        }
        buckets.push(...bucketMap.values());
      }

      const deliveries = [];
      for (const bucket of buckets) {
        const text = formatDayScheduleMessage(date, bucket.entries, { controlShift });
        const card = formatDayScheduleCard(date, bucket.entries, { controlShift });
        const sent = larkMessenger.sendInteractiveMessage
          ? await larkMessenger.sendInteractiveMessage({
              chatId: bucket.target.chatId,
              receiveIdType: bucket.target.receiveIdType,
              card,
            })
          : await larkMessenger.sendTextMessage({
              chatId: bucket.target.chatId,
              receiveIdType: bucket.target.receiveIdType,
              text,
            });
        deliveries.push({
          count: bucket.entries.length,
          rooms: bucket.rooms,
          text,
          card,
          target: {
            type: "feishu",
            chatId: sent.chatId || bucket.target.chatId || null,
            receiveIdType:
              sent.receiveIdType || bucket.target.receiveIdType || "chat_id",
          },
          messageId: sent.messageId || null,
        });
      }
      const primaryDelivery = deliveries[0] || {};
      return {
        date,
        roomName: roomName || null,
        count: entries.length,
        sentCount: deliveries.length,
        controlShift,
        text: primaryDelivery.text || formatDayScheduleMessage(date, entries, { controlShift }),
        card: primaryDelivery.card || formatDayScheduleCard(date, entries, { controlShift }),
        target: primaryDelivery.target || null,
        messageId: primaryDelivery.messageId || null,
        deliveries,
      };
    },

    async revokeSharedDay(input = {}) {
      if (!larkMessenger?.revokeMessage) {
        throw scheduleError("未配置飞书撤回服务", 503);
      }
      const deliveries = normalizeRecallDeliveries(input?.deliveries);
      const results = [];

      for (const delivery of deliveries) {
        try {
          await larkMessenger.revokeMessage({ messageId: delivery.messageId });
          results.push({ ...delivery, status: "revoked", error: null });
        } catch (error) {
          results.push({
            ...delivery,
            status: "failed",
            error: error?.message || "飞书消息撤回失败，请稍后重试",
          });
        }
      }

      const revokedCount = results.filter(
        (delivery) => delivery.status === "revoked"
      ).length;
      return {
        requestedCount: results.length,
        revokedCount,
        failedCount: results.length - revokedCount,
        deliveries: results,
      };
    },

    async exportExcel(input = {}) {
      const current = now();
      const range = normalizeExportRange(input, current);
      if (
        range.roomName &&
        repository.findRoomByName &&
        !(await repository.findRoomByName(range.roomName))
      ) {
        throw scheduleError("请选择已配置的直播间");
      }
      if (!repository.listEntriesRange) {
        throw scheduleError("当前存储层不支持排班导出", 503);
      }
      const scopedEntriesRequest = repository.listEntriesRange(
        range.startDate,
        range.endExclusiveDate,
        range.roomName
      );
      const allEntriesRequest = range.roomName
        ? repository.listEntriesRange(range.startDate, range.endExclusiveDate, "")
        : scopedEntriesRequest;
      const actualSheetsRequest = liveDataSheetRepository?.listByDateRange
        ? liveDataSheetRepository.listByDateRange(range.startDate, range.endDate)
        : Promise.resolve([]);
      const snapshotsRequest = repository.listControlShiftSnapshots
        ? repository.listControlShiftSnapshots(range.startDate, range.endExclusiveDate)
        : Promise.resolve([]);
      const overridesRequest = repository.listControlShiftOverrides
        ? repository.listControlShiftOverrides(range.startDate, range.endExclusiveDate)
        : Promise.resolve([]);
      const [scopedRows, allRows, actualSheetRows, snapshots, overrides] = await Promise.all([
        scopedEntriesRequest,
        allEntriesRequest,
        actualSheetsRequest,
        snapshotsRequest,
        overridesRequest,
      ]);
      const entries = scopedRows.map((entry) => serializeEntry(entry, { referenceTime: current }));
      const allEntries = (range.roomName ? allRows : scopedRows).map((entry) =>
        serializeEntry(entry, { referenceTime: current })
      );
      const buffer = await buildScheduleExportWorkbook(entries, range, {
        generatedAt: shanghaiDateTimeText(current),
        actualSheets: actualSheetRows.map(serializeActualExportSheet),
        controlShifts: buildExportControlShiftReports({
          range,
          entries: allEntries,
          snapshots,
          overrides,
        }),
      });
      return {
        filename: formatExportFilename(range),
        buffer,
        count: entries.length,
        range,
      };
    },

    async listWeek(startValue, roomValue) {
      const startDate = normalizeDate(startValue);
      const roomName = String(roomValue || "").trim();
      if (!roomName) throw scheduleError("请选择直播间");
      if (repository.findRoomByName && !(await repository.findRoomByName(roomName))) {
        throw scheduleError("请选择已配置的直播间");
      }
      const endDate = addDays(startDate, 7);
      const referenceTime = now();
      return (
        await repository.listWeekEntries(startDate, endDate, roomName)
      ).map((entry) => serializeEntry(entry, { referenceTime }));
    },

    async listRange(startValue, endValue, roomValue) {
      const startDate = normalizeDate(startValue);
      const endDate = normalizeDate(endValue);
      const roomName = String(roomValue || "").trim();
      if (!roomName) throw scheduleError("请选择直播间");
      if (endDate <= startDate) {
        throw scheduleError("排班范围结束日期必须晚于开始日期");
      }
      if (
        new Date(`${endDate}T12:00:00Z`) -
          new Date(`${startDate}T12:00:00Z`) >
        42 * 24 * 60 * 60 * 1000
      ) {
        throw scheduleError("月视图最多读取 42 天排班");
      }
      if (repository.findRoomByName && !(await repository.findRoomByName(roomName))) {
        throw scheduleError("请选择已配置的直播间");
      }
      if (!repository.listWeekEntries) {
        throw scheduleError("当前存储层不支持排班范围读取", 503);
      }
      const referenceTime = now();
      return (
        await repository.listWeekEntries(startDate, endDate, roomName)
      ).map((entry) => serializeEntry(entry, { referenceTime }));
    },

    previewText(text) {
      if (!String(text || "").trim()) {
        throw scheduleError("请粘贴排班表内容");
      }
      return parseScheduleText(text);
    },

    previewFile(file) {
      return parseScheduleFile(file);
    },

    async importGroups(groups) {
      if (!Array.isArray(groups) || !groups.length) {
        throw scheduleError("没有可导入的排班数据");
      }
      const validatedGroups = groups.map(validateGroup);
      for (const group of validatedGroups) {
        for (const entry of group.entries) {
          await validateReferences(entry);
        }
      }
      await assertImportGroupsEditable(validatedGroups);

      let imported;
      if (repository.replaceGroups) {
        const replacedGroups = await repository.replaceGroups(validatedGroups);
        imported = validatedGroups.map((group, index) => {
          const replaced = replacedGroups[index] || {};
          return importGroupSummary(group, replaced.rows || []);
        });
      } else {
        imported = [];
        for (const group of validatedGroups) {
          const rows = await repository.replaceGroup(group);
          imported.push(importGroupSummary(group, rows));
        }
      }

      await synchronizeDataSheets(validatedGroups);
      return imported;
    },

    async applyOperations(input = {}) {
      const updates = Array.isArray(input.updates) ? input.updates : [];
      const creates = Array.isArray(input.creates) ? input.creates : [];
      const deletes = Array.isArray(input.deletes) ? input.deletes : [];
      if (!updates.length && !creates.length && !deletes.length) {
        throw scheduleError("没有需要保存的排班操作");
      }

      const normalizedUpdates = [];
      for (const item of updates) {
        if (!Number.isInteger(Number(item?.id)) || !Number.isInteger(Number(item?.revision))) {
          throw scheduleError("排班版本信息缺失，请刷新后重试", 409);
        }
        const entry = normalizeEntry(item, { source: item.source || "manual" });
        await validateReferences(entry);
        normalizedUpdates.push({ ...entry, id: Number(item.id), revision: Number(item.revision) });
      }

      const normalizedCreates = [];
      for (const item of creates) {
        const entry = normalizeEntry(item, { source: item.source || "manual" });
        await validateReferences(entry);
        normalizedCreates.push(entry);
      }

      const normalizedDeletes = deletes.map((item) => {
        if (!Number.isInteger(Number(item?.id)) || !Number.isInteger(Number(item?.revision))) {
          throw scheduleError("排班版本信息缺失，请刷新后重试", 409);
        }
        return { id: Number(item.id), revision: Number(item.revision) };
      });

      const previousRows = [];
      if (repository.getEntry) {
        const affectedIds = [
          ...new Set([
            ...normalizedUpdates.map((item) => item.id),
            ...normalizedDeletes.map((item) => item.id),
          ]),
        ];
        for (const affectedId of affectedIds) {
          const previous = await repository.getEntry(affectedId);
          if (previous) previousRows.push(previous);
        }
      }
      assertScheduleEntriesEditable(
        [...previousRows, ...normalizedUpdates, ...normalizedCreates]
      );

      const result = await repository.applyOperations({
        updates: normalizedUpdates,
        creates: normalizedCreates,
        deletes: normalizedDeletes,
      });
      const serialized = {
        updated: result.updated.map(serializeEntry),
        created: result.created.map(serializeEntry),
        deleted: result.deleted.map(serializeEntry),
      };
      await synchronizeDataSheets([
        ...previousRows,
        ...serialized.updated,
        ...serialized.created,
        ...serialized.deleted,
      ]);
      return serialized;
    },
    async create(input) {
      const entry = normalizeEntry(input);
      await validateReferences(entry);
      assertScheduleEntriesEditable([entry]);
      const overlap = await repository.findOverlap(entry);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      const created = serializeEntry(await repository.createEntry(entry));
      await synchronizeDataSheets([created]);
      return created;
    },

    async update(id, input) {
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      assertScheduleEntriesEditable([existing]);
      const entry = normalizeEntry(input);
      assertScheduleEntriesEditable([entry]);
      await validateReferences(entry, {
        allowedInactiveNames: serializeEntry(existing).hostNames,
      });
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      const updated = serializeEntry(await repository.updateEntry(id, entry));
      await synchronizeDataSheets([existing, updated]);
      return updated;
    },

    async correct(id, input) {
      if (typeof repository.correctEntry !== "function") {
        throw scheduleError("当前存储层不支持排班修正", 503);
      }
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      if (!isScheduleEntryLocked(existing, now())) {
        throw scheduleError("未开播的排班请使用普通编辑", 409);
      }

      const revision = requireEntryRevision(input?.revision);
      const reason = normalizeCorrectionReason(input?.reason);
      const entry = normalizeEntry(input, {
        source: existing.source || "manual",
      });
      await validateReferences(entry, {
        allowedInactiveNames: serializeEntry(existing).hostNames,
      });
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }

      const snapshotDate = normalizeBusinessDate(
        existing.schedule_date || existing.scheduleDate
      );
      const snapshotEntries = await repository.listEntries(snapshotDate);
      const snapshotReport = buildControlShiftReport({
        date: snapshotDate,
        scheduleEntries: snapshotEntries,
      });
      const result = await repository.correctEntry(id, {
        entry,
        revision,
        reason,
        snapshot:
          snapshotReport.status === "scheduled"
            ? { date: snapshotDate, ...snapshotReport.shift }
            : null,
      });
      if (!result) throw scheduleError("排班记录不存在", 404);

      return {
        entry: serializeEntry(result.entry, { referenceTime: now() }),
        correction: serializeCorrection(result.correction),
      };
    },

    async listCorrections(id) {
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      if (typeof repository.listCorrections !== "function") {
        throw scheduleError("当前存储层不支持修订记录查询", 503);
      }
      return (await repository.listCorrections(id)).map(serializeCorrection);
    },

    async remove(id) {
      const existing = repository.getEntry
        ? await repository.getEntry(id)
        : null;
      if (existing) assertScheduleEntriesEditable([existing]);
      const removed = await repository.deleteEntry(id);
      if (!removed) throw scheduleError("排班记录不存在", 404);
      await synchronizeDataSheets([existing, removed]);
      return { id: Number(removed.id) };
    },

    async copyDay(input) {
      const sourceDate = normalizeDate(input?.sourceDate);
      const targetDate = normalizeDate(input?.targetDate);
      if (sourceDate === targetDate) {
        throw scheduleError("来源日期和目标日期不能相同");
      }
      await assertCopyDayEditable(sourceDate, targetDate);
      const rows = await repository.copyDay(sourceDate, targetDate);
      if (!rows.length) {
        throw scheduleError("来源日期没有可复制的排班");
      }
      const entries = rows.map(serializeEntry);
      await synchronizeDataSheets([targetDate]);
      return {
        sourceDate,
        targetDate,
        count: entries.length,
        entries,
      };
    },

    async copyWeek(input) {
      const sourceStart = normalizeDate(input?.sourceStart);
      const targetStart = normalizeDate(input?.targetStart);
      if (sourceStart === targetStart) {
        throw scheduleError("来源周和目标周不能相同");
      }
      if (targetStart !== addDays(sourceStart, 7)) {
        throw scheduleError("目标周必须紧接来源周");
      }
      await assertCopyWeekEditable(sourceStart, targetStart);
      const rows = await repository.copyWeek(sourceStart, targetStart);
      if (!rows.length) {
        throw scheduleError("上一周没有可复制的排班");
      }
      const entries = rows.map(serializeEntry);
      await synchronizeDataSheets(entries);
      return {
        sourceStart,
        targetStart,
        count: rows.length,
        entries,
      };
    },
  };
}

module.exports = {
  createScheduleService,
  normalizeEntry,
  normalizeCorrectionReason,
  scheduleError,
  serializeEntry,
  serializeCorrection,
  serializeRoom,
  serializeStreamer,
  STREAMER_COOPERATION_STATUSES,
  validateGroup,
};
