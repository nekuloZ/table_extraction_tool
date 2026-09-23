const {
  parseScheduleFile,
  parseScheduleText,
  splitHosts,
} = require("../domain/schedule-parser");
const { toShanghaiDate } = require("../db");
const { normalizeStreamerBasicUpdate } = require("../domain/streamer-lifecycle");
const { normalizeWorkloadQuery, buildStreamerWorkload } = require("../domain/streamer-workload");
const { CONTROL_SHIFT_ASSIGNMENT } = require("../domain/control-shift");
const { resolveControlShift } = require("../domain/control-shift-resolver");
const { isScheduleEntryLocked } = require("../domain/schedule-lock");
const { classifySheetFact } = require("./sheet-fact-classifier");
const {
  FACTUAL_CONFLICT_CODE,
} = require("../db/repositories/schedule-projection-task-repository");
const { addDays, normalizeDate, scheduleError } = require("./schedule-core");
const {
  buildScheduleExportWorkbook,
  formatExportFilename,
  normalizeExportRange,
} = require("./schedule-export");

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
  const rawRoomId = input.roomId ?? input.room_id;
  const roomId =
    rawRoomId === undefined || rawRoomId === null || rawRoomId === ""
      ? null
      : Number(rawRoomId);
  const startMinute = normalizeMinute(input.startMinute, "开始时间");
  const endMinute = normalizeMinute(input.endMinute, "结束时间", 2880);
  if (!roomName && roomId === null) throw scheduleError("请选择直播间");
  if (roomId !== null && (!Number.isInteger(roomId) || roomId < 1 || roomId > 5)) {
    throw scheduleError("直播间标识无效");
  }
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
  const accountName = String(input.accountName || "").trim();
  const rawAccountId = input.accountId ?? input.account_id;
  const accountId =
    rawAccountId === undefined || rawAccountId === null || rawAccountId === ""
      ? null
      : Number(rawAccountId);
  if (accountId !== null && (!Number.isSafeInteger(accountId) || accountId <= 0)) {
    throw scheduleError("直播账号标识无效");
  }
  const requestedStreamerId = Number(input.streamerId ?? input.streamer_id);
  const streamerId = Number.isSafeInteger(requestedStreamerId) && requestedStreamerId > 0
    ? requestedStreamerId
    : null;
  if (hostNames.length > 1 || (!streamerId && hostNames.length !== 1)) {
    throw scheduleError("一条排班只能选择一位主播");
  }
  const hostNameSnapshot = String(
    input.hostNameSnapshot ?? input.host_name_snapshot ?? hostNames[0] ?? ""
  ).trim();
  if (!streamerId && !hostNameSnapshot) throw scheduleError("请选择一位主播");
  return {
    scheduleDate,
    roomId,
    roomName,
    roomNameSnapshot: String(
      input.roomNameSnapshot ?? input.room_name_snapshot ?? ""
    ).trim(),
    startMinute,
    endMinute,
    streamerId,
    hostNameSnapshot,
    hostNames,
    accountId,
    accountName: accountName || null,
    notes: String(input.notes || "").trim(),
    source,
  };
}

function hasStreamerId(value) {
  const id = Number(value);
  return value !== null && value !== undefined && Number.isSafeInteger(id) && id > 0;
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
    throw scheduleError(
      "排班版本信息缺失，请刷新后重试",
      409,
      "REVISION_CONFLICT"
    );
  }
  return revision;
}

const LEAVE_CANCELLATION_REASON = "请假取消";

function isScheduleEntryCancelled(entry) {
  return Boolean(entry?.cancelled_at ?? entry?.cancelledAt);
}

function cancellationFactSignals(sheet) {
  const status = String(sheet?.status || "");
  return classifySheetFact(sheet).signals.filter(
    (signal) => !(status === "not_started" && signal === "completion_record")
  );
}

function requireStreamerRevision(value) {
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw scheduleError(
      "主播档案已变化，请刷新后重试",
      409,
      "REVISION_CONFLICT"
    );
  }
  return revision;
}

function normalizeBusinessDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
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
    reports.push(resolveControlShift({
      date,
      scheduleEntries: entriesByDate.get(date) || [],
      snapshot: snapshotsByDate.get(date),
      override: overridesByDate.get(date),
    }));
  }
  return reports;
}

function serializeActualExportSheet(row) {
  const scheduleEntryId = row.schedule_entry_id ?? row.scheduleEntryId;
  const parsedScheduleEntryId = Number(scheduleEntryId);
  const actualStreamerName = [
    row.actual_streamer_name_snapshot,
    row.actualStreamerNameSnapshot,
    row.host_name,
    row.hostName,
  ]
    .map((value) => String(value ?? "").trim())
    .find(Boolean);
  return {
    scheduleEntryId: Number.isSafeInteger(parsedScheduleEntryId) ? parsedScheduleEntryId : null,
    segmentNo: Number(row.segment_no ?? row.segmentNo ?? 1),
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    roomName: String(row.room_name ?? row.roomName ?? "").trim(),
    hostName: actualStreamerName || "",
    accountName: String(row.account_name ?? row.accountName ?? "").trim(),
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
    roomName:
      row.room_name ||
      row.roomName ||
      row.room_name_snapshot ||
      row.roomNameSnapshot ||
      "",
    roomId: Number(row.room_id ?? row.roomId) || null,
    roomNameSnapshot:
      row.room_name_snapshot || row.roomNameSnapshot || row.room_name || row.roomName || "",
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    hostNames: Array.isArray(row.host_names || row.hostNames)
      ? row.host_names || row.hostNames
      : [],
    streamerId: Number(row.streamer_id ?? row.streamerId) || null,
    hostNameSnapshot: String(
      row.host_name_snapshot ?? row.hostNameSnapshot ?? row.host_names?.[0] ?? row.hostNames?.[0] ?? ""
    ),
    accountName: row.account_name || row.accountName || "",
    accountId: Number(row.account_id ?? row.accountId) || null,
    notes: row.notes || "",
    source: row.source || "manual",
    lockedAt: row.locked_at ?? row.lockedAt ?? null,
    cancelledAt: row.cancelled_at ?? row.cancelledAt ?? null,
    cancellationReason: String(
      row.cancellation_reason ?? row.cancellationReason ?? ""
    ),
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
  const liveAccounts = Array.isArray(row.live_accounts ?? row.liveAccounts)
    ? (row.live_accounts ?? row.liveAccounts).map((account) => ({
      id: Number(account.id),
      displayName: String(account.displayName ?? account.display_name ?? ""),
      status: String(account.status || "candidate"),
    }))
    : [];
  const accountNames = liveAccounts.length
    ? liveAccounts
      .filter((account) => account.status === "confirmed")
      .map((account) => account.displayName)
    : normalizeAccountNames(row.account_names ?? row.accountNames);
  return {
    slotIndex: Number(row.slot_index ?? row.slotIndex),
    displayOrder: Number(
      row.display_order ?? row.displayOrder ?? row.slot_index ?? row.slotIndex
    ),
    revision: Number(row.revision ?? 0),

    name: String(row.name || ""),
    productId: row.product_id == null && row.productId == null
      ? null : Number(row.product_id ?? row.productId),
    // Unmapped rooms retain legacy text for display only, never for eligibility.
    productName: String(row.product_id != null || row.productId != null
      ? row.product_label ?? row.productName ?? ""
      : row.product_name ?? row.productName ?? ""),
    larkChatId: String(row.lark_chat_id || row.larkChatId || ""),
    accountNames,
    accountIds: liveAccounts.map((account) => account.id),
    accounts: liveAccounts,
  };
}

function normalizeRoomDisplayOrder(input, rooms) {
  const rawSlotIndexes = input?.slotIndexes ?? input?.slot_indexes;
  if (!Array.isArray(rawSlotIndexes)) {
    throw scheduleError("直播间排序必须包含全部直播间");
  }
  const slotIndexes = rawSlotIndexes.map(Number);
  if (
    slotIndexes.some((slotIndex) => !Number.isInteger(slotIndex) || slotIndex < 1) ||
    new Set(slotIndexes).size !== slotIndexes.length
  ) {
    throw scheduleError("直播间排序包含无效或重复的直播间");
  }
  const currentSlotIndexes = rooms.map((room) => Number(room.slot_index ?? room.slotIndex));
  const expected = new Set(currentSlotIndexes);
  if (
    slotIndexes.length !== currentSlotIndexes.length ||
    slotIndexes.some((slotIndex) => !expected.has(slotIndex))
  ) {
    throw scheduleError(
      "直播间配置已变化，请刷新后重试",
      409,
      "ROOM_ORDER_STALE"
    );
  }
  return slotIndexes;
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

function normalizeLiveAccountIds(value) {
  if (!Array.isArray(value)) {
    throw scheduleError("直播间账号必须是数组");
  }
  const ids = [];
  const seen = new Set();
  for (const valueItem of value) {
    const id = Number(valueItem);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw scheduleError("直播账号标识无效");
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function normalizeProductName(value) {
  const productName = String(value || "").trim();
  if (productName.length > 80) {
    throw scheduleError("直播间品不能超过 80 个字符");
  }
  return productName;
}

function normalizeRoomPatch(input) {
  const patch =
    input && typeof input === "object" && !Array.isArray(input)
      ? input
      : { name: input };
  const hasName = hasOwn(patch, "name");
  const hasProductName = hasOwn(patch, "productName") || hasOwn(patch, "product_name");
  const hasProductId = hasOwn(patch, "productId");
  const hasAccountIds = hasOwn(patch, "accountIds") || hasOwn(patch, "account_ids");
  const next = {
    hasName,
    hasProductName,
    hasProductId,
    hasAccountIds,
  };
  if (hasName) {
    next.name = String(patch.name || "").trim();
    if (!next.name) throw scheduleError("直播间名称不能为空");
    if (next.name.length > 40) {
      throw scheduleError("直播间名称不能超过 40 个字符");
    }
  }
  if (hasProductName) {
    next.productName = normalizeProductName(
      hasOwn(patch, "productName") ? patch.productName : patch.product_name
    );
  }
  if (hasProductId) {
    if (hasProductName || (patch.productId !== null &&
      (typeof patch.productId !== "number" || !Number.isSafeInteger(patch.productId) || patch.productId < 1))) {
      throw scheduleError("请选择有效品 ID，不要同时修改品名称", 400, "STREAMER_INPUT_INVALID");
    }
    next.productId = patch.productId;
    next.expectedRevision = requireStreamerRevision(patch.expectedRevision);
  }
  if (hasAccountIds) {
    next.accountIds = normalizeLiveAccountIds(
      hasOwn(patch, "accountIds") ? patch.accountIds : patch.account_ids
    );
  }
  if (hasOwn(patch, "larkChatId") || hasOwn(patch, "lark_chat_id")) {
    throw scheduleError("飞书群已迁至“发送配置”，请在发送配置中维护");
  }
  if (hasOwn(patch, "accountNames") || hasOwn(patch, "account_names")) {
    throw scheduleError("请在账号管理中维护账号，并在直播间设置中选择可用账号");
  }
  if (!hasName && !hasProductName && !hasProductId && !hasAccountIds) {
    throw scheduleError("请填写直播间名称、品或可用账号");
  }
  return next;
}

function normalizeLiveAccountName(value) {
  const displayName = String(value || "").trim();
  if (!displayName) throw scheduleError("账号名称不能为空");
  if (displayName.length > 30) {
    throw scheduleError("账号名称不能超过 30 个字符");
  }
  return {
    displayName,
    normalizedName: displayName.toLocaleLowerCase("zh-CN"),
  };
}

function serializeLiveAccount(row) {
  const roomRefs = Array.isArray(row.room_refs ?? row.roomRefs)
    ? row.room_refs ?? row.roomRefs
    : [];
  return {
    id: Number(row.id),
    displayName: String(row.display_name ?? row.displayName ?? ""),
    status: String(row.status || "candidate"),
    sourceRoomId: row.source_room_id ?? row.sourceRoomId ?? null,
    revision: Number(row.revision ?? 0),
    roomIds: roomRefs.map((room) => Number(room.slotIndex ?? room.slot_index)),
    roomNames: roomRefs.map((room) => String(room.name || "")),
  };
}

function maskLarkChatId(value) {
  const chatId = String(value || "").trim();
  if (!chatId) return "";
  return `${chatId.slice(0, 3)}****${chatId.slice(-4)}`;
}

function serializeScheduleSendConfig(row) {
  const roomRefs = Array.isArray(row.room_refs ?? row.roomRefs)
    ? row.room_refs ?? row.roomRefs
    : [];
  return {
    id: Number(row.id),
    name: String(row.name || ""),
    chatIdMasked: maskLarkChatId(row.chat_id ?? row.chatId),
    enabled: Boolean(row.enabled),
    revision: Number(row.revision ?? 0),
    roomIds: roomRefs.map((room) => Number(room.slotIndex ?? room.slot_index)),
    rooms: roomRefs.map((room) => ({
      slotIndex: Number(room.slotIndex ?? room.slot_index),
      name: String(room.name || ""),
      productName: String(room.productName ?? room.product_name ?? ""),
      accountCount: Number(room.accountCount ?? room.account_count ?? 0),
    })),
  };
}

function normalizeSendConfigPatch(input, { creating = false } = {}) {
  const patch = input && typeof input === "object" && !Array.isArray(input)
    ? input
    : {};
  const next = {};
  if (hasOwn(patch, "name")) {
    next.name = String(patch.name || "").trim();
    if (!next.name) throw scheduleError("发送配置名称不能为空");
    if (next.name.length > 80) throw scheduleError("发送配置名称不能超过 80 个字符");
  } else if (creating) {
    throw scheduleError("请填写发送配置名称");
  }
  if (hasOwn(patch, "chatId") || hasOwn(patch, "chat_id")) {
    next.chatId = normalizeLarkChatId(
      hasOwn(patch, "chatId") ? patch.chatId : patch.chat_id
    );
    if (!next.chatId) throw scheduleError("请填写飞书群 chat_id");
  } else if (creating) {
    throw scheduleError("请填写飞书群 chat_id");
  }
  if (hasOwn(patch, "enabled")) {
    if (typeof patch.enabled !== "boolean") {
      throw scheduleError("发送配置启用状态无效");
    }
    next.enabled = patch.enabled;
  } else if (creating) {
    next.enabled = true;
  }
  if (hasOwn(patch, "roomIds") || hasOwn(patch, "room_ids")) {
    const roomIds = hasOwn(patch, "roomIds") ? patch.roomIds : patch.room_ids;
    if (!Array.isArray(roomIds)) throw scheduleError("关联直播间必须是数组");
    next.roomIds = [...new Set(roomIds.map(Number))];
    if (!next.roomIds.length || next.roomIds.some((id) => !Number.isInteger(id) || id < 1 || id > 5)) {
      throw scheduleError("请至少选择一个有效直播间");
    }
  } else if (creating) {
    throw scheduleError("请至少选择一个直播间");
  }
  if (!creating && !Object.keys(next).length) {
    throw scheduleError("请至少修改一项发送配置");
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

function normalizeRoomIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw scheduleError("主播直播间标识必须是数组");
  }
  const ids = [];
  const seen = new Set();
  for (const valueItem of value) {
    const roomId = Number(valueItem);
    if (!Number.isInteger(roomId) || roomId < 1 || roomId > 5) {
      throw scheduleError("主播直播间标识无效");
    }
    if (!seen.has(roomId)) {
      seen.add(roomId);
      ids.push(roomId);
    }
  }
  return ids;
}

function serializeStreamer(row) {
  const products = Array.isArray(row.products)
    ? row.products.map((product) => ({ id: Number(product.id), name: String(product.name) }))
    : [];
  const rawCooperationStatus =
    row.cooperation_status || row.cooperationStatus || "full_time";
  const cooperationStatus = normalizeCooperationStatus(rawCooperationStatus);
  return {
    id: Number(row.id),
    revision: Number(row.revision ?? 1),

    name: String(row.name || ""),
    roomIds: normalizeRoomIds(row.room_ids ?? row.roomIds),
    roomNames: normalizeRoomNames(row.room_names || row.roomNames),
    productIds: products.map((product) => product.id),
    products,
    cooperationStatus: cooperationStatus || "full_time",
    startedOn: normalizeBusinessDate(row.started_on || row.startedOn || ""),
    trialStartedOn: normalizeBusinessDate(
      row.trial_started_on || row.trialStartedOn || ""
    ),
    notes: String(row.notes || ""),
    aliases: normalizeRoomNames(row.aliases ?? row.alias_history ?? []),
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
    roomIds: normalizeRoomIds(input?.roomIds ?? input?.room_ids),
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

function serializeAffectedStreamerEntries(entries = []) {
  return entries.map((entry) => ({
    id: Number(entry.id),
    scheduleDate: normalizeBusinessDate(entry.schedule_date ?? entry.scheduleDate),
    roomId: Number(entry.room_id ?? entry.roomId),
  }));
}

function serializeStreamerIdentityIssue(row) {
  return {
    id: Number(row.id),
    scheduleEntryId: Number(row.schedule_entry_id ?? row.scheduleEntryId),
    scheduleDate: normalizeBusinessDate(row.schedule_date ?? row.scheduleDate),
    roomName: String(row.room_name ?? row.roomName ?? ""),
    startMinute: Number(row.start_minute ?? row.startMinute),
    endMinute: Number(row.end_minute ?? row.endMinute),
    hostNameSnapshot: String(row.host_name_snapshot ?? row.hostNameSnapshot ?? ""),
    candidateStreamerIds: Array.isArray(
      row.candidate_streamer_ids ?? row.candidateStreamerIds
    )
      ? (row.candidate_streamer_ids ?? row.candidateStreamerIds).map(Number)
      : [],
    reason: String(row.reason || ""),
    status: String(row.status || "pending"),
  };
}

function createScheduleService({
  repository,
  now = () => new Date(),
  syncDataSheets = null,
  liveDataSheetRepository = null,
  projectionRepository = repository,
  requestProjectionDrain = null,
  readinessService = null,
}) {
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
          Number(entry.room_id ?? entry.roomId) === Number(group.roomId)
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

  function supportsAtomicScheduleMutation() {
    return typeof repository.executeScheduleMutation === "function";
  }

  function requireResolvedRoom(entry) {
    if (!Number.isInteger(Number(entry.roomId))) {
      throw scheduleError("直播间标识解析失败，请刷新后重试", 503);
    }
  }

  async function resolveRoomReference(entry) {
    const roomId = Number(entry?.roomId ?? entry?.room_id);
    if (!Number.isInteger(roomId) || roomId < 1 || roomId > 5) {
      throw scheduleError("直播间标识解析失败，请刷新后重试", 503);
    }
    const room = repository.findRoomById
      ? await repository.findRoomById(roomId)
      : null;
    if (repository.findRoomById && !room) {
      throw scheduleError("直播间标识不存在，请刷新后重试", 409, "ROOM_IDENTITY_MISSING");
    }
    return {
      ...entry,
      roomId,
      roomName: String(room?.name ?? entry?.roomName ?? entry?.room_name ?? "").trim(),
      roomNameSnapshot:
        entry.roomNameSnapshot ||
        entry.room_name_snapshot ||
        String(room?.name ?? entry?.roomName ?? entry?.room_name ?? "").trim(),
    };
  }

  async function resolveConfiguredRoom(entry) {
    const requestedRoomId = Number(entry.roomId);
    let room = null;
    if (Number.isInteger(requestedRoomId) && requestedRoomId > 0) {
      if (typeof repository.findRoomById === "function") {
        room = await repository.findRoomById(requestedRoomId);
      } else if (typeof repository.listRooms === "function") {
        room = (await repository.listRooms()).find(
          (candidate) => Number(candidate.slot_index ?? candidate.slotIndex) === requestedRoomId
        );
      }
    } else {
      const roomName = String(entry.roomName || "").trim();
      room = roomName && repository.findRoomByName
        ? await repository.findRoomByName(roomName)
        : null;
      if (!room && roomName && typeof repository.listRooms === "function") {
        room = (await repository.listRooms()).find(
          (candidate) =>
            String(candidate.name || "").trim().toLowerCase() ===
            roomName.toLowerCase()
        );
      }
    }
    if (!room) {
      throw scheduleError("请选择已配置的直播间", 409, "ROOM_IDENTITY_MISSING");
    }
    entry.roomId = Number(room.slot_index ?? room.slotIndex);
    entry.roomName = String(room.name || "").trim();
    entry.roomNameSnapshot = entry.roomName;
    if (
      (entry.accountId || entry.accountName) &&
      typeof repository.resolveConfirmedRoomAccount === "function"
    ) {
      const account = await repository.resolveConfirmedRoomAccount({
        roomId: entry.roomId,
        accountId: entry.accountId,
        accountName: entry.accountName,
      });
      if (!account) {
        throw scheduleError(
          "账号未确认或不属于当前直播间，请先在账号管理中确认",
          409,
          "LIVE_ACCOUNT_UNRESOLVED"
        );
      }
      entry.accountId = Number(account.id);
      entry.accountName = String(account.display_name || account.displayName || "").trim();
    }
  }

  function projectionCode(status) {
    if (status === "pending") return "PROJECTION_PENDING";
    if (status === "claimed" || status === "retrying") return "PROJECTION_RETRYING";
    if (status === "failed") return "PROJECTION_FAILED";
    if (status === "blocked") return "PROJECTION_BLOCKED";
    return "PROJECTION_SUCCEEDED";
  }

  function serializeProjectionTask(task) {
    const status = String(task.status || "pending");
    return {
      businessDate: normalizeBusinessDate(task.business_date ?? task.businessDate),
      projectionType: String(task.projection_type ?? task.projectionType ?? ""),
      generation: Number(task.generation ?? 1),
      status,
      code: projectionCode(status),
      attemptCount: Number(task.attempt_count ?? task.attemptCount ?? 0),
      ...(task.next_attempt_at ?? task.nextAttemptAt
        ? { nextAttemptAt: task.next_attempt_at ?? task.nextAttemptAt }
        : {}),
      ...(task.last_error ?? task.lastError
        ? { lastError: task.last_error ?? task.lastError }
        : {}),
      ...(task.last_error_code ?? task.lastErrorCode
        ? { lastErrorCode: task.last_error_code ?? task.lastErrorCode }
        : {}),
      ...(task.last_error_details ?? task.lastErrorDetails
        ? { lastErrorDetails: task.last_error_details ?? task.lastErrorDetails }
        : {}),
      ...(task.archivedLiveSheetIds
        ? { archivedLiveSheetIds: task.archivedLiveSheetIds }
        : {}),
      ...(task.preservedQianchuanSheetIds
        ? { preservedQianchuanSheetIds: task.preservedQianchuanSheetIds }
        : {}),
    };
  }

  function triggerProjectionDrain() {
    if (typeof requestProjectionDrain !== "function") return;
    try {
      Promise.resolve(requestProjectionDrain()).catch(() => {});
    } catch {
      // 投影触发只是事实提交后的 best-effort；绝不能反向影响已保存的排班。
    }
  }

  function projectionPending(tasks) {
    triggerProjectionDrain();
    return {
      status: "pending",
      code: "PROJECTION_PENDING",
      tasks: tasks.map(serializeProjectionTask),
    };
  }

  function requireProjectionRepository(method) {
    if (typeof projectionRepository?.[method] !== "function") {
      throw scheduleError("当前存储层不支持排班数据单投影恢复", 503, "PROJECTION_UNAVAILABLE");
    }
  }

  function normalizeProjectionType(value) {
    const projectionType = String(value || "").trim();
    if (projectionType !== "data_sheets") {
      throw scheduleError("数据单投影类型无效", 400);
    }
    return projectionType;
  }

  async function listProjectionStatus({ start, end, date } = {}) {
    requireProjectionRepository("listProjectionTasks");
    const rangeStart = date ? normalizeDate(date) : (start ? normalizeDate(start) : null);
    const rangeEnd = date ? rangeStart : (end ? normalizeDate(end) : null);
    if (rangeStart && rangeEnd && rangeStart > rangeEnd) {
      throw scheduleError("投影查询开始日期不能晚于结束日期");
    }
    const tasks = await projectionRepository.listProjectionTasks({
      start: rangeStart,
      end: rangeEnd,
    });
    return tasks.map(serializeProjectionTask);
  }

  async function retryProjection({ date, projectionType, generation } = {}) {
    requireProjectionRepository("getProjectionTask");
    const businessDate = normalizeDate(date);
    const type = normalizeProjectionType(projectionType);
    const current = await projectionRepository.getProjectionTask({
      businessDate,
      projectionType: type,
    });
    if (!current) {
      throw scheduleError("数据单投影任务不存在", 404, "PROJECTION_NOT_FOUND");
    }
    if (current.status === "succeeded") {
      throw scheduleError("该数据单投影已成功，无需重试", 409, "PROJECTION_NOT_RETRYABLE");
    }
    if (current.status === "claimed") {
      throw scheduleError("数据单投影正在处理", 409, "PROJECTION_RETRY_IN_PROGRESS");
    }
    if (current.status === "blocked") {
      const currentErrorCode = String(current.lastErrorCode ?? current.last_error_code ?? "");
      if (currentErrorCode !== FACTUAL_CONFLICT_CODE) {
        throw scheduleError("该数据单投影状态已变化，请刷新后确认", 409, "PROJECTION_NOT_RETRYABLE");
      }
      const expectedGeneration = Number(generation);
      if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1) {
        throw scheduleError("投影版本已变化，请刷新后重试", 409, "PROJECTION_RETRY_STALE");
      }
      requireProjectionRepository("retryBlockedFactualProjectionTask");
      const retried = await projectionRepository.retryBlockedFactualProjectionTask({
        businessDate,
        projectionType: type,
        generation: expectedGeneration,
        now: now(),
      });
      if (!retried) {
        throw scheduleError("投影版本已变化，请刷新后重试", 409, "PROJECTION_RETRY_STALE");
      }
      triggerProjectionDrain();
      return serializeProjectionTask(retried);
    }
    requireProjectionRepository("retryProjectionTask");
    const retried = await projectionRepository.retryProjectionTask({
      businessDate,
      projectionType: type,
      now: now(),
    });
    if (!retried) {
      throw scheduleError(
        "数据单投影状态已变化，请刷新后重试",
        409,
        "PROJECTION_RETRY_IN_PROGRESS"
      );
    }
    triggerProjectionDrain();
    return serializeProjectionTask(retried);
  }

  function fullDayScope(roomId, scheduleDate) {
    return {
      roomId,
      scheduleDate,
      startMinute: 0,
      endMinute: 2880,
    };
  }

  async function allRoomDayScopes(scheduleDates) {
    if (typeof repository.listRooms !== "function") {
      throw scheduleError("当前存储层不支持直播间范围锁", 503);
    }
    const rooms = await repository.listRooms();
    const scopes = [];
    for (const room of rooms) {
      const roomId = Number(room.slot_index ?? room.slotIndex);
      if (!Number.isInteger(roomId) || roomId < 1) continue;
      for (const scheduleDate of scheduleDates) {
        scopes.push(fullDayScope(roomId, scheduleDate));
      }
    }
    if (!scopes.length) {
      throw scheduleError("没有可用于排班写入的直播间", 503);
    }
    return scopes;
  }

  function copyEntryToDate(row, scheduleDate) {
    const entry = {
      scheduleDate,
      roomId: Number(row.room_id ?? row.roomId),
      roomName: String(row.room_name ?? row.roomName ?? "").trim(),
      roomNameSnapshot: String(
        row.room_name_snapshot ??
          row.roomNameSnapshot ??
          row.room_name ??
          row.roomName ??
          ""
      ).trim(),
      startMinute: Number(row.start_minute ?? row.startMinute),
      endMinute: Number(row.end_minute ?? row.endMinute),
      hostNames: row.host_names ?? row.hostNames ?? [],
      streamerId: Number(row.streamer_id ?? row.streamerId) || null,
      hostNameSnapshot: String(
        row.host_name_snapshot ?? row.hostNameSnapshot ?? row.host_names?.[0] ?? row.hostNames?.[0] ?? ""
      ),
      accountName: row.account_name ?? row.accountName ?? "",
      accountId: Number(row.account_id ?? row.accountId) || null,
      operatorName: row.operator_name ?? row.operatorName ?? null,
      operatorHandoffMinute:
        row.operator_handoff_minute ?? row.operatorHandoffMinute ?? null,
      handoffOperatorName:
        row.handoff_operator_name ?? row.handoffOperatorName ?? null,
      notes: row.notes ?? "",
      source: "manual",
    };
    requireResolvedRoom(entry);
    return entry;
  }

  function lifecycleActor(employee) {
    if (!employee || typeof employee.id !== 'string' || !/^[1-9][0-9]*$/.test(employee.id) ||
        typeof employee.name !== 'string') {
      throw scheduleError('请重新登录',401,'EMPLOYEE_SESSION_INVALID');
    }
    return {id:employee.id,name:employee.name.slice(0,200)};
  }

  function serializeLifecycleResult(result) {
    return {...result,streamer:serializeStreamer(result.streamer),
      affectedEntries:serializeAffectedStreamerEntries(result.affectedEntries)};
  }

  function validateStreamerReferences(
    entry,
    streamers,
    { allowedInactiveNames = [], allowedInactiveStreamerIds = [] } = {}
  ) {
    const snapshot = String(entry.hostNameSnapshot || entry.hostNames?.[0] || "").trim();
    if (!snapshot && !hasStreamerId(entry.streamerId)) {
      throw scheduleError("排班缺少主播身份", 409, "AMBIGUOUS_IDENTITY");
    }
    const allowedNames = new Set(
      allowedInactiveNames.map((name) => String(name).toLowerCase())
    );
    const allowedIds = new Set(
      allowedInactiveStreamerIds.map(Number).filter(Number.isSafeInteger)
    );
    const matches = hasStreamerId(entry.streamerId)
      ? streamers.filter((streamer) => Number(streamer.id) === Number(entry.streamerId))
      : streamers.filter((streamer) => {
          const names = [streamer.name, ...(streamer.aliases || [])]
            .map((name) => String(name || "").trim().toLowerCase());
          return names.includes(snapshot.toLowerCase());
        });
    if (matches.length !== 1) {
      throw scheduleError(
        matches.length
          ? `主播身份存在歧义：${snapshot}`
          : `主播未录入或未录用/已归档：${snapshot}`,
        409,
        "AMBIGUOUS_IDENTITY",
        {
          hostNameSnapshot: snapshot,
          candidateStreamerIds: matches.map((streamer) => Number(streamer.id)),
        }
      );
    }
    const streamer = matches[0];
    const submittedHostNames = [...new Set((entry.hostNames || []).map((name) => String(name).trim()).filter(Boolean))];
    const acceptedHostNames = new Set(
      [streamer.name, ...(streamer.aliases || [])]
        .map((name) => String(name || "").trim().toLowerCase())
        .filter(Boolean)
    );
    if (
      hasStreamerId(entry.streamerId) &&
      submittedHostNames.some((name) => !acceptedHostNames.has(name.toLowerCase()))
    ) {
      throw scheduleError(
        "主播身份已变化，请刷新后重新选择主播",
        409,
        "SCHEDULE_STREAMER_IDENTITY_CONFLICT",
        {
          streamerId: Number(streamer.id),
          submittedHostNames,
          canonicalName: String(streamer.name || "").trim(),
        }
      );
    }
    const isAllowedInactive =
      allowedIds.has(Number(streamer.id)) ||
      allowedNames.has(snapshot.toLowerCase());
    const isActive =
      (streamer.is_active ?? streamer.isActive) &&
      !isLegacyAbandonedStatus(
        streamer.cooperation_status ?? streamer.cooperationStatus
      );
    if (!isActive && !isAllowedInactive) {
      throw scheduleError(`主播未录入或未录用/已归档：${snapshot}`, 409, "AMBIGUOUS_IDENTITY");
    }
    // Product eligibility is re-read on the transaction client at the write
    // boundary. Old roomIds must not reject a same-product room before that.
    // 排班的主播身份只由稳定 ID 决定；名称字段全部由服务端派生，
    // 防止陈旧页面把“新名称 + 旧 ID”写成看似成功的错误排班。
    entry.streamerId = Number(streamer.id);
    entry.hostNameSnapshot = String(streamer.name || "").trim();
    entry.hostNames = [entry.hostNameSnapshot];
  }

  async function validateReferences(
    entry,
    { allowedInactiveNames = [], allowedInactiveStreamerIds = [] } = {}
  ) {
    if (repository.findRoomById || repository.findRoomByName || repository.listRooms) {
      await resolveConfiguredRoom(entry);
    }
    const canResolveStreamer =
      typeof repository.findStreamersByIds === "function" ||
      typeof repository.findStreamersByNames === "function";
    let streamers = [];
    if (hasStreamerId(entry.streamerId) && repository.findStreamersByIds) {
      streamers = await repository.findStreamersByIds([entry.streamerId]);
    } else if (repository.findStreamersByNames) {
      streamers = await repository.findStreamersByNames([
        entry.hostNameSnapshot || entry.hostNames?.[0],
      ]);
    }
    if (streamers.length) {
      validateStreamerReferences(
        entry,
        streamers,
        { allowedInactiveNames, allowedInactiveStreamerIds }
      );
    } else if (canResolveStreamer && (entry.hostNameSnapshot || entry.hostNames?.length)) {
      throw scheduleError(
        `主播未录入或未录用/已归档：${entry.hostNameSnapshot || entry.hostNames[0]}`,
        409,
        "AMBIGUOUS_IDENTITY"
      );
    }
  }

  async function validateImportGroupReferences(groups) {
    if (typeof repository.listRooms !== "function") {
      for (const group of groups) {
        for (const entry of group.entries) {
          await validateReferences(entry);
        }
      }
      return;
    }

    const roomsByName = new Map(
      (await repository.listRooms()).map((room) => [
        String(room.name || "").toLowerCase(),
        room,
      ])
    );
    for (const group of groups) {
      const room = roomsByName.get(group.roomName.toLowerCase());
      if (!room) throw scheduleError("请选择已配置的直播间");
      const roomId = Number(room.slot_index ?? room.slotIndex);
      group.roomId = roomId;
      group.roomName = String(room.name || group.roomName);
      for (const entry of group.entries) {
        entry.roomId = roomId;
        entry.roomName = String(room.name || entry.roomName);
        entry.roomNameSnapshot = entry.roomName;
      }
    }

    const entries = groups.flatMap((group) => group.entries);
    if (
      typeof repository.findStreamersByIds !== "function" &&
      typeof repository.findStreamersByNames !== "function"
    ) {
      return;
    }
    const ids = [
      ...new Set(entries.map((entry) => Number(entry.streamerId)).filter((id) => id > 0)),
    ];
    const names = [
      ...new Set(
        entries
          .filter((entry) => !hasStreamerId(entry.streamerId))
          .map((entry) => entry.hostNameSnapshot || entry.hostNames?.[0])
          .filter(Boolean)
      ),
    ];
    const [byId, byName] = await Promise.all([
      ids.length && typeof repository.findStreamersByIds === "function"
        ? repository.findStreamersByIds(ids)
        : [],
      names.length && typeof repository.findStreamersByNames === "function"
        ? repository.findStreamersByNames(names)
        : [],
    ]);
    const streamers = [...new Map([...byId, ...byName].map((streamer) => [streamer.id, streamer])).values()];
    for (const group of groups) {
      for (const entry of group.entries) {
        validateStreamerReferences(entry, streamers);
      }
    }
  }

  return {
    async listRooms() {
      return (await repository.listRooms()).map(serializeRoom);
    },

    async reorderRooms(input) {
      if (typeof repository.reorderRooms !== "function") {
        throw scheduleError("当前存储层不支持直播间排序", 503);
      }
      const rooms = await repository.listRooms();
      const slotIndexes = normalizeRoomDisplayOrder(input, rooms);
      const currentOrder = rooms.map((room) => Number(room.slot_index ?? room.slotIndex));
      if (currentOrder.every((slotIndex, index) => slotIndex === slotIndexes[index])) {
        return rooms.map(serializeRoom);
      }
      await repository.reorderRooms(slotIndexes);
      return (await repository.listRooms()).map(serializeRoom);
    },

    async listLiveAccounts() {
      if (typeof repository.listLiveAccounts !== "function") {
        throw scheduleError("当前存储层不支持直播账号管理", 503);
      }
      return (await repository.listLiveAccounts()).map(serializeLiveAccount);
    },

    async createLiveAccount(input) {
      if (typeof repository.createLiveAccount !== "function") {
        throw scheduleError("当前存储层不支持直播账号管理", 503);
      }
      const { displayName, normalizedName } = normalizeLiveAccountName(input?.displayName);
      return serializeLiveAccount(
        await repository.createLiveAccount({
          displayName,
          normalizedName,
          status: "confirmed",
        })
      );
    },

    async confirmLiveAccount(id) {
      if (typeof repository.updateLiveAccountStatus !== "function") {
        throw scheduleError("当前存储层不支持直播账号管理", 503);
      }
      const accountId = Number(id);
      if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        throw scheduleError("直播账号标识无效");
      }
      const account = await repository.updateLiveAccountStatus(accountId, "confirmed");
      if (!account) throw scheduleError("直播账号不存在或已合并", 404);
      return serializeLiveAccount(account);
    },

    async renameLiveAccount(id, input) {
      if (typeof repository.renameLiveAccount !== "function") {
        throw scheduleError("当前存储层不支持直播账号管理", 503);
      }
      const accountId = Number(id);
      if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        throw scheduleError("直播账号标识无效");
      }
      const { displayName, normalizedName } = normalizeLiveAccountName(input?.displayName);
      const account = await repository.renameLiveAccount({
        accountId,
        displayName,
        normalizedName,
      });
      if (!account) throw scheduleError("直播账号不存在或已合并", 404);
      return serializeLiveAccount(account);
    },

    async mergeLiveAccount(id, input) {
      if (typeof repository.mergeLiveAccountInto !== "function") {
        throw scheduleError("当前存储层不支持直播账号管理", 503);
      }
      const sourceAccountId = Number(id);
      const targetAccountId = Number(input?.targetAccountId ?? input?.target_account_id);
      if (
        !Number.isSafeInteger(sourceAccountId) || sourceAccountId <= 0 ||
        !Number.isSafeInteger(targetAccountId) || targetAccountId <= 0 ||
        sourceAccountId === targetAccountId
      ) {
        throw scheduleError("请选择另一个已确认账号作为合并目标");
      }
      const merged = await repository.mergeLiveAccountInto({
        sourceAccountId,
        targetAccountId,
      });
      if (!merged) throw scheduleError("直播账号不存在、已合并或状态已变化", 409);
      return serializeLiveAccount(merged);
    },

    async listSendConfigs() {
      if (typeof repository.listScheduleSendConfigs !== "function") {
        throw scheduleError("当前存储层不支持发送配置", 503);
      }
      return (await repository.listScheduleSendConfigs()).map(serializeScheduleSendConfig);
    },

    async createSendConfig(input) {
      if (typeof repository.createScheduleSendConfig !== "function") {
        throw scheduleError("当前存储层不支持发送配置", 503);
      }
      const patch = normalizeSendConfigPatch(input, { creating: true });
      const rooms = await repository.listRooms();
      const knownRoomIds = new Set(rooms.map((room) => Number(room.slot_index ?? room.slotIndex)));
      if (patch.roomIds.some((roomId) => !knownRoomIds.has(roomId))) {
        throw scheduleError("选择的直播间不存在，请刷新后重试", 409);
      }
      const created = await repository.createScheduleSendConfig(patch);
      const all = await repository.listScheduleSendConfigs();
      const complete = all.find((item) => Number(item.id) === Number(created.id)) || created;
      return serializeScheduleSendConfig(complete);
    },

    async updateSendConfig(id, input) {
      if (typeof repository.updateScheduleSendConfig !== "function") {
        throw scheduleError("当前存储层不支持发送配置", 503);
      }
      const configId = Number(id);
      if (!Number.isSafeInteger(configId) || configId <= 0) {
        throw scheduleError("发送配置标识无效");
      }
      const patch = normalizeSendConfigPatch(input);
      if (patch.roomIds) {
        const rooms = await repository.listRooms();
        const knownRoomIds = new Set(rooms.map((room) => Number(room.slot_index ?? room.slotIndex)));
        if (patch.roomIds.some((roomId) => !knownRoomIds.has(roomId))) {
          throw scheduleError("选择的直播间不存在，请刷新后重试", 409);
        }
      }
      const config = await repository.updateScheduleSendConfig(configId, patch);
      if (!config) throw scheduleError("发送配置不存在", 404);
      const all = await repository.listScheduleSendConfigs();
      const complete = all.find((item) => Number(item.id) === configId) || config;
      return serializeScheduleSendConfig(complete);
    },

    listProjectionStatus,
    retryProjection,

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
      if (patch.hasProductName) update.productName = patch.productName;
      if (patch.hasProductId) {
        update.productId = patch.productId;
        update.expectedRevision = patch.expectedRevision;
      }
      if (patch.hasAccountIds) update.accountIds = patch.accountIds;
      const room = repository.updateRoom
        ? await repository.updateRoom(slotIndex, update, {
          futureFrom: now(),
        })
        : await repository.renameRoom(slotIndex, patch.name);
      if (!room) throw scheduleError("直播间不存在", 404);
      return serializeRoom(room);
    },

    async listReadiness(input = {}) {
      if (!readinessService?.get) {
        throw scheduleError("当前服务未启用排班就绪性检查", 503, "READINESS_UNAVAILABLE");
      }
      return readinessService.get(input);
    },

    async listStreamers() {
      return (await repository.listStreamers()).map(serializeStreamer);
    },

    async getStreamerLifecycleDetail(id) {
      const result=await repository.getStreamerLifecycleDetail(id);
      const open=result.cooperationPeriods.filter(period=>period.state==='open');
      return {streamer:serializeStreamer(result.streamer),cooperationPeriods:result.cooperationPeriods,
        stagePeriods:result.stagePeriods,historyIssues:result.historyIssues,
        currentCooperationId:open.length===1?open[0].id:null,
        lifecycleOperations:result.lifecycleOperations.map(operation=>({
          operationId:operation.operationId,action:operation.action,
          beforeRevision:Number(operation.beforeRevision),afterRevision:Number(operation.afterRevision),
          reason:operation.reason,createdAt:operation.createdAt,
          actor:operation.actor?.type==='employee'?{type:'employee',id:operation.actor.id,name:operation.actor.name}:null,
        }))};
    },

    async getStreamerWorkload(id, input) {
      const query = normalizeWorkloadQuery(id, input);
      const rows = await repository.readStreamerWorkloadSources(query.streamerId);
      return buildStreamerWorkload(query, rows, now().toISOString());
    },

    async listStreamerIdentityIssues() {
      if (typeof repository.listStreamerIdentityIssues !== "function") {
        throw scheduleError("当前存储层不支持主播历史身份检查", 503, "IDENTITY_REVIEW_UNAVAILABLE");
      }
      return (await repository.listStreamerIdentityIssues()).map(
        serializeStreamerIdentityIssue
      );
    },

    async listOperators() {
      return CONTROL_OPERATOR_OPTIONS;
    },

    // Employee comes only from the server authentication middleware, never input.
    async transitionStreamerLifecycle(id, input, {employee} = {}) {
      return serializeLifecycleResult(await repository.transitionStreamerLifecycle(id,input,{
        futureFrom:now(),actor:lifecycleActor(employee),
      }));
    },

    async createStreamer(input, {employee} = {}) {
      return serializeLifecycleResult(await repository.createStreamer(input,{actor:lifecycleActor(employee)}));
    },

    async updateStreamer(id, input) {
      const existing = await repository.getStreamer(id);
      if (!existing) throw scheduleError("主播不存在", 404);
      const expectedRevision = requireStreamerRevision(
        input?.expectedRevision ?? input?.revision
      );
      if (Number(existing.revision) !== expectedRevision) {
        throw scheduleError(
          "主播档案已被其他人更新，请刷新后重试",
          409,
          "REVISION_CONFLICT"
        );
      }
      const streamer = normalizeStreamerBasicUpdate(input, serializeStreamer(existing));
      const duplicate = await repository.findStreamerByName(streamer.name);
      if (duplicate && Number(duplicate.id) !== Number(id)) {
        throw scheduleError("主播名称已存在");
      }
      const updated = await repository.updateStreamer(
        id,
        input, // Preserve supplied compatibility fields for the locked recheck.
        expectedRevision,
        { futureFrom: now() }
      );
      if (!updated) {
        throw scheduleError(
          "主播档案已被其他人更新，请刷新后重试",
          409,
          "REVISION_CONFLICT"
        );
      }
      return serializeStreamer(updated);
    },

    async archiveStreamer(id, input, {employee} = {}) {
      return serializeLifecycleResult(await repository.archiveStreamer(id,input,{
        futureFrom:now(),actor:lifecycleActor(employee),
      }));
    },

    async previewArchiveStreamer(id, input) {
      const result=await repository.previewArchiveStreamer(id,input,{futureFrom:now()});
      return {...result,affectedEntries:serializeAffectedStreamerEntries(result.affectedEntries)};
    },

    async restoreStreamer(id, input, {employee} = {}) {
      return serializeLifecycleResult(await repository.restoreStreamer(id,input,{
        futureFrom:now(),actor:lifecycleActor(employee),
      }));
    },

    async removeStreamer(id, input = {}) {
      const expectedRevision = requireStreamerRevision(
        input?.expectedRevision ?? input?.revision
      );
      if (await repository.isStreamerUsed(id)) {
        throw scheduleError("主播已用于排班，请归档而不是删除", 409, "STREAMER_IN_USE");
      }
      let removed;
      try {
        removed = await repository.deleteStreamer(id, expectedRevision);
      } catch (error) {
        if (error?.code === "23503") {
          throw scheduleError("主播已用于排班，请归档而不是删除", 409, "STREAMER_IN_USE");
        }
        throw error;
      }
      if (!removed) {
        throw scheduleError(
          "主播档案已被其他人更新，请刷新后重试",
          409,
          "REVISION_CONFLICT"
        );
      }
      return { id: Number(removed.id) };
    },

    async listDay(scheduleDate = toShanghaiDate(now())) {
      const date = normalizeDate(scheduleDate);
      const referenceTime = now();
      return (await repository.listEntries(date)).map((entry) =>
        serializeEntry(entry, { referenceTime })
      );
    },

    async exportExcel(input = {}) {
      const current = now();
      const range = normalizeExportRange(input, current);
      const roomReference = range.roomName
        ? { roomName: range.roomName }
        : null;
      if (roomReference) {
        await resolveConfiguredRoom(roomReference);
        range.roomName = roomReference.roomName;
      }
      if (!repository.listEntriesRange) {
        throw scheduleError("当前存储层不支持排班导出", 503);
      }
      const scopedEntriesRequest = repository.listEntriesRange(
        range.startDate,
        range.endExclusiveDate,
        roomReference?.roomId || null
      );
      const allEntriesRequest = range.roomName
        ? repository.listEntriesRange(range.startDate, range.endExclusiveDate, null)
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
      const roomReference =
        roomValue && typeof roomValue === "object"
          ? {
              roomId: roomValue.roomId ?? roomValue.room_id,
              roomName: roomValue.roomName ?? roomValue.room_name ?? roomValue.room,
            }
          : { roomName: String(roomValue || "").trim() };
      if (!roomReference.roomId && !roomReference.roomName) {
        throw scheduleError("请选择直播间");
      }
      await resolveConfiguredRoom(roomReference);
      const endDate = addDays(startDate, 7);
      const referenceTime = now();
      return (
        await repository.listWeekEntries(startDate, endDate, roomReference.roomId)
      ).map((entry) => serializeEntry(entry, { referenceTime }));
    },

    async listRange(startValue, endValue, roomValue) {
      const startDate = normalizeDate(startValue);
      const endDate = normalizeDate(endValue);
      const roomReference =
        roomValue && typeof roomValue === "object"
          ? {
              roomId: roomValue.roomId ?? roomValue.room_id,
              roomName: roomValue.roomName ?? roomValue.room_name ?? roomValue.room,
            }
          : { roomName: String(roomValue || "").trim() };
      if (!roomReference.roomId && !roomReference.roomName) {
        throw scheduleError("请选择直播间");
      }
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
      if (!repository.listWeekEntries) {
        throw scheduleError("当前存储层不支持排班范围读取", 503);
      }
      await resolveConfiguredRoom(roomReference);
      const referenceTime = now();
      return (
        await repository.listWeekEntries(startDate, endDate, roomReference.roomId)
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
      await validateImportGroupReferences(validatedGroups);
      for (const group of validatedGroups) {
        group.roomId = Number(group.entries[0]?.roomId);
      }

      if (supportsAtomicScheduleMutation()) {
        for (const group of validatedGroups) {
          requireResolvedRoom(group);
          for (const entry of group.entries) requireResolvedRoom(entry);
        }
        const lockEntries = [
          ...validatedGroups.flatMap((group) => group.entries),
          ...validatedGroups.map((group) =>
            fullDayScope(group.roomId, group.scheduleDate)
          ),
        ];
        const result = await repository.executeScheduleMutation(
          { entries: lockEntries },
          async (commands) => {
            const imported = [];
            const affectedEntries = [];
            for (const group of validatedGroups) {
              const existing = (await commands.listEntries(group.scheduleDate)).filter(
                (entry) => Number(entry.room_id ?? entry.roomId) === group.roomId
              );
              assertScheduleEntriesEditable([...existing, ...group.entries]);
              const replaced = await commands.replaceGroup(group);
              affectedEntries.push(...existing, ...replaced.rows);
              imported.push(importGroupSummary(group, replaced.rows));
            }
            const tasks = await commands.enqueueProjectionTasks(affectedEntries);
            return { imported, tasks };
          }
        );
        return result.imported;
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
        [...previousRows, ...normalizedUpdates]
      );

      if (supportsAtomicScheduleMutation()) {
        for (const entry of [...normalizedUpdates, ...normalizedCreates]) {
          requireResolvedRoom(entry);
        }
        const previousScopes = await Promise.all(
          previousRows.map((row) => resolveRoomReference(row))
        );
        for (const entry of previousScopes) requireResolvedRoom(entry);
        const affectedIds = [
          ...new Set([
            ...normalizedUpdates.map((item) => item.id),
            ...normalizedDeletes.map((item) => item.id),
          ]),
        ];
        const result = await repository.executeScheduleMutation(
          {
            entries: [
              ...previousScopes,
              ...normalizedUpdates,
              ...normalizedCreates,
            ],
            entryIds: affectedIds,
          },
          async (commands) => {
            const currentById = new Map();
            for (const affectedId of affectedIds) {
              const current = await commands.getEntry(affectedId);
              if (!current) throw scheduleError("排班记录不存在", 404);
              currentById.set(affectedId, current);
            }
            assertScheduleEntriesEditable([
              ...currentById.values(),
              ...normalizedUpdates,
            ]);

            const updated = [];
            for (const entry of normalizedUpdates) {
              const row = await commands.updateEntry(entry.id, entry, entry.revision);
              if (!row) {
                throw scheduleError(
                  "排班已被其他人更新，请刷新后重试",
                  409,
                  "REVISION_CONFLICT"
                );
              }
              updated.push(row);
            }

            const created = [];
            for (const entry of normalizedCreates) {
              created.push(await commands.createEntry(entry));
            }

            const deleted = [];
            for (const entry of normalizedDeletes) {
              const row = await commands.deleteEntry(entry.id, entry.revision);
              if (!row) {
                throw scheduleError(
                  "排班已被其他人更新，请刷新后重试",
                  409,
                  "REVISION_CONFLICT"
                );
              }
              deleted.push(row);
            }
            const tasks = await commands.enqueueProjectionTasks([
              ...currentById.values(),
              ...updated,
              ...created,
              ...deleted,
            ]);
            return { updated, created, deleted, tasks };
          }
        );
        return {
          updated: result.updated.map(serializeEntry),
          created: result.created.map(serializeEntry),
          deleted: result.deleted.map(serializeEntry),
          projection: projectionPending(result.tasks),
        };
      }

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
      if (supportsAtomicScheduleMutation()) {
        requireResolvedRoom(entry);
        const result = await repository.executeScheduleMutation(
          { entries: [entry] },
          async (commands) => {
            const overlap = await commands.findOverlap(entry);
            if (overlap) {
              throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
            }
            const created = await commands.createEntry(entry);
            const tasks = await commands.enqueueProjectionTasks([created]);
            return { created, tasks };
          }
        );
        return {
          ...serializeEntry(result.created),
          projection: projectionPending(result.tasks),
        };
      }
      const overlap = await repository.findOverlap(entry);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
      }
      const created = serializeEntry(await repository.createEntry(entry));
      await synchronizeDataSheets([created]);
      return created;
    },

    async update(id, input) {
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      if (isScheduleEntryCancelled(existing)) {
        throw scheduleError("该排班已取消", 409, "SCHEDULE_CANCELLED");
      }
      const revision = requireEntryRevision(input?.revision);
      const entry = normalizeEntry(input);
      await validateReferences(entry, {
        allowedInactiveNames: serializeEntry(existing).hostNames,
        allowedInactiveStreamerIds: [serializeEntry(existing).streamerId],
      });
      if (supportsAtomicScheduleMutation()) {
        requireResolvedRoom(entry);
        const existingScope = await resolveRoomReference(existing);
        requireResolvedRoom(existingScope);
        const result = await repository.executeScheduleMutation(
          { entries: [existingScope, entry], entryIds: [id] },
          async (commands) => {
            const current = await commands.getEntry(id);
            if (!current) throw scheduleError("排班记录不存在", 404);
            // 删除是最高优先级；关联数据单会在同一事务转为只读审计历史。
            const overlap = await commands.findOverlap(entry, id);
            if (overlap) {
              throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
            }
            const updated = await commands.updateEntry(id, entry, revision);
            if (!updated) {
              throw scheduleError(
                "排班已被其他人更新，请刷新后重试",
                409,
                "REVISION_CONFLICT"
              );
            }
            const tasks = await commands.enqueueProjectionTasks([current, updated]);
            return { updated, tasks };
          }
        );
        return {
          ...serializeEntry(result.updated),
          projection: projectionPending(result.tasks),
        };
      }
      assertScheduleEntriesEditable([existing, entry]);
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
      }
      const updated = serializeEntry(await repository.updateEntry(id, entry));
      await synchronizeDataSheets([existing, updated]);
      return updated;
    },

    async correct(id, input) {
      if (
        typeof repository.correctEntry !== "function" &&
        !supportsAtomicScheduleMutation()
      ) {
        throw scheduleError("当前存储层不支持排班修正", 503);
      }
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      if (isScheduleEntryCancelled(existing)) {
        throw scheduleError("该排班已取消", 409, "SCHEDULE_CANCELLED");
      }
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
        allowedInactiveStreamerIds: [serializeEntry(existing).streamerId],
      });
      if (supportsAtomicScheduleMutation()) {
        requireResolvedRoom(entry);
        const existingScope = await resolveRoomReference(existing);
        requireResolvedRoom(existingScope);
        const result = await repository.executeScheduleMutation(
          { entries: [existingScope, entry], entryIds: [id] },
          async (commands) => {
            const current = await commands.getEntry(id);
            if (!current) throw scheduleError("排班记录不存在", 404);
            if (!isScheduleEntryLocked(current, now())) {
              throw scheduleError("未开播的排班请使用普通编辑", 409, "SCHEDULE_LOCKED");
            }
            const overlap = await commands.findOverlap(entry, id);
            if (overlap) {
              throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
            }
            const snapshotDate = normalizeBusinessDate(
              current.schedule_date || current.scheduleDate
            );
            const snapshotEntries = await commands.listEntries(snapshotDate);
            const snapshotReport = resolveControlShift({
              date: snapshotDate,
              scheduleEntries: snapshotEntries,
            });
            const corrected = await commands.correctEntry(id, {
              entry,
              revision,
              reason,
              snapshot:
                snapshotReport.status === "scheduled"
                  ? { date: snapshotDate, ...snapshotReport.shift }
                  : null,
            });
            if (!corrected) {
              throw scheduleError(
                "排班已被其他人更新，请刷新后重试",
                409,
                "REVISION_CONFLICT"
              );
            }
            return corrected;
          }
        );
        return {
          entry: serializeEntry(result.entry, { referenceTime: now() }),
          correction: serializeCorrection(result.correction),
        };
      }
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班", 409, "SCHEDULE_OVERLAP");
      }

      const snapshotDate = normalizeBusinessDate(
        existing.schedule_date || existing.scheduleDate
      );
      const snapshotEntries = await repository.listEntries(snapshotDate);
      const snapshotReport = resolveControlShift({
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

    async remove(id, input = {}) {
      const revision = requireEntryRevision(input?.revision);
      const existing = repository.getEntry
        ? await repository.getEntry(id)
        : null;
      if (isScheduleEntryCancelled(existing)) {
        throw scheduleError("该排班已取消", 409, "SCHEDULE_CANCELLED");
      }
      if (supportsAtomicScheduleMutation()) {
        if (!existing) throw scheduleError("排班记录不存在", 404);
        const existingScope = await resolveRoomReference(existing);
        requireResolvedRoom(existingScope);
        const result = await repository.executeScheduleMutation(
          { entries: [existingScope], entryIds: [id] },
          async (commands) => {
            const current = await commands.getEntry(id);
            if (!current) throw scheduleError("排班记录不存在", 404);
            assertScheduleEntriesEditable([current]);
            const removed = await commands.deleteEntry(id, revision);
            if (!removed) {
              throw scheduleError(
                "排班已被其他人更新，请刷新后重试",
                409,
                "REVISION_CONFLICT"
              );
            }
            const tasks = await commands.enqueueProjectionTasks([removed]);
            return { removed, tasks };
          }
        );
        return {
          id: Number(result.removed.id),
          projection: projectionPending(result.tasks),
        };
      }
      if (existing) assertScheduleEntriesEditable([existing]);
      const removed = await repository.deleteEntry(id);
      if (!removed) throw scheduleError("排班记录不存在", 404);
      await synchronizeDataSheets([existing, removed]);
      return { id: Number(removed.id) };
    },

    async cancel(id, input = {}) {
      if (!supportsAtomicScheduleMutation()) {
        throw scheduleError("当前存储层不支持请假取消排班", 503, "SCHEDULE_CANCELLATION_UNAVAILABLE");
      }
      const revision = requireEntryRevision(input?.revision);
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      if (isScheduleEntryCancelled(existing)) {
        throw scheduleError("该排班已取消", 409, "SCHEDULE_CANCELLED");
      }
      if (!isScheduleEntryLocked(existing, now())) {
        throw scheduleError(
          "未开播的排班请使用普通删除",
          409,
          "SCHEDULE_CANCEL_ONLY_LOCKED"
        );
      }
      const existingScope = await resolveRoomReference(existing);
      requireResolvedRoom(existingScope);
      const result = await repository.executeScheduleMutation(
        { entries: [existingScope], entryIds: [id] },
        async (commands) => {
          const current = await commands.getEntry(id);
          if (!current) throw scheduleError("排班记录不存在", 404);
          if (isScheduleEntryCancelled(current)) {
            throw scheduleError("该排班已取消", 409, "SCHEDULE_CANCELLED");
          }
          if (!isScheduleEntryLocked(current, now())) {
            throw scheduleError(
              "未开播的排班请使用普通删除",
              409,
              "SCHEDULE_CANCEL_ONLY_LOCKED"
            );
          }
          if (typeof commands.cancelEntry !== "function") {
            throw scheduleError(
              "当前存储层不支持请假取消排班",
              503,
              "SCHEDULE_CANCELLATION_UNAVAILABLE"
            );
          }
          // 排班取消与删除同样是最高优先级：关联数据单仅转为审计历史，
          // 保留事实版本和截图，但不再阻塞排班操作。
          const cancelled = await commands.cancelEntry(
            id,
            revision,
            LEAVE_CANCELLATION_REASON
          );
          if (!cancelled) {
            throw scheduleError(
              "排班已被其他人更新，请刷新后重试",
              409,
              "REVISION_CONFLICT"
            );
          }
          const tasks = await commands.enqueueProjectionTasks([
            current,
            cancelled.entry,
          ]);
          return { ...cancelled, tasks };
        }
      );
      return {
        entry: serializeEntry(result.entry, { referenceTime: now() }),
        reason: LEAVE_CANCELLATION_REASON,
        liveSheetIds: result.liveSheetIds,
        qianchuanSheetIds: result.qianchuanSheetIds,
        projection: projectionPending(result.tasks),
      };
    },

    async copyDay(input) {
      const sourceDate = normalizeDate(input?.sourceDate);
      const targetDate = normalizeDate(input?.targetDate);
      if (sourceDate === targetDate) {
        throw scheduleError("来源日期和目标日期不能相同");
      }
      if (supportsAtomicScheduleMutation()) {
        const lockEntries = await allRoomDayScopes([sourceDate, targetDate]);
        const result = await repository.executeScheduleMutation(
          { entries: lockEntries },
          async (commands) => {
            const sourceRows = await commands.listEntries(sourceDate);
            if (!sourceRows.length) return null;
            const targetRows = await commands.listEntries(targetDate);
            const copiedEntries = sourceRows.map((row) =>
              copyEntryToDate(row, targetDate)
            );
            assertScheduleEntriesEditable(targetRows);
            assertScheduleEntriesEditable(copiedEntries);
            const removed = await commands.deleteEntriesForDate(targetDate);
            const created = [];
            for (const entry of copiedEntries) {
              created.push(await commands.createEntry(entry));
            }
            const tasks = await commands.enqueueProjectionTasks([
              ...removed,
              ...created,
            ]);
            return { created, tasks };
          }
        );
        if (!result) {
          throw scheduleError("来源日期没有可复制的排班");
        }
        const entries = result.created.map(serializeEntry);
        return {
          sourceDate,
          targetDate,
          count: entries.length,
          entries,
          projection: projectionPending(result.tasks),
        };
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
      if (supportsAtomicScheduleMutation()) {
        const sourceDates = Array.from({ length: 7 }, (_, offset) =>
          addDays(sourceStart, offset)
        );
        const targetDates = Array.from({ length: 7 }, (_, offset) =>
          addDays(targetStart, offset)
        );
        const lockEntries = await allRoomDayScopes([...sourceDates, ...targetDates]);
        const result = await repository.executeScheduleMutation(
          { entries: lockEntries },
          async (commands) => {
            const sourceRowsByDate = [];
            const targetRowsByDate = [];
            for (let offset = 0; offset < 7; offset += 1) {
              sourceRowsByDate.push(await commands.listEntries(sourceDates[offset]));
              targetRowsByDate.push(await commands.listEntries(targetDates[offset]));
            }
            const sourceRows = sourceRowsByDate.flat();
            if (!sourceRows.length) return null;
            const copiedEntries = sourceRowsByDate.flatMap((rows, offset) =>
              rows.map((row) => copyEntryToDate(row, targetDates[offset]))
            );
            assertScheduleEntriesEditable(targetRowsByDate.flat());
            assertScheduleEntriesEditable(copiedEntries);
            const removed = [];
            for (const targetDate of targetDates) {
              removed.push(...(await commands.deleteEntriesForDate(targetDate)));
            }
            const created = [];
            for (const entry of copiedEntries) {
              created.push(await commands.createEntry(entry));
            }
            const tasks = await commands.enqueueProjectionTasks([
              ...removed,
              ...created,
            ]);
            return { created, tasks };
          }
        );
        if (!result) {
          throw scheduleError("上一周没有可复制的排班");
        }
        const entries = result.created.map(serializeEntry);
        return {
          sourceStart,
          targetStart,
          count: entries.length,
          entries,
          projection: projectionPending(result.tasks),
        };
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
  serializeStreamerIdentityIssue,
  STREAMER_COOPERATION_STATUSES,
  validateGroup,
};
