const {
  parseScheduleFile,
  parseScheduleText,
  splitHosts,
} = require("../domain/schedule-parser");
const { toShanghaiDate } = require("../db");

function scheduleError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw scheduleError("排班日期格式应为 YYYY-MM-DD");
  }
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== text) {
    throw scheduleError("排班日期无效");
  }
  return text;
}

function normalizeMinute(value, name) {
  const minute = Number(value);
  if (!Number.isInteger(minute) || minute < 0 || minute > 1440) {
    throw scheduleError(`${name}无效`);
  }
  return minute;
}

function normalizeEntry(input, { source = "manual" } = {}) {
  const scheduleDate = normalizeDate(input.scheduleDate);
  const roomName = String(input.roomName || "").trim();
  const startMinute = normalizeMinute(input.startMinute, "开始时间");
  const endMinute = normalizeMinute(input.endMinute, "结束时间");
  if (!roomName) throw scheduleError("请填写直播间名称");
  if (startMinute >= 1440 || endMinute <= startMinute) {
    throw scheduleError("结束时间必须晚于开始时间");
  }
  if (endMinute - startMinute < 30) {
    throw scheduleError("单场直播至少 30 分钟");
  }
  const hostNames = Array.isArray(input.hostNames)
    ? [...new Set(input.hostNames.map((name) => String(name).trim()).filter(Boolean))]
    : splitHosts(input.hostNames);

  return {
    scheduleDate,
    roomName,
    startMinute,
    endMinute,
    hostNames,
    accountName: String(input.accountName || "").trim(),
    operatorName: String(input.operatorName || "").trim(),
    notes: String(input.notes || "").trim(),
    source,
  };
}

function normalizeBusinessDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value || "").slice(0, 10);
}

function serializeEntry(row) {
  return {
    id: Number(row.id),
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
    operatorName: row.operator_name || row.operatorName || "",
    notes: row.notes || "",
    source: row.source || "manual",
  };
}

function serializeRoom(row) {
  return {
    slotIndex: Number(row.slot_index ?? row.slotIndex),
    name: String(row.name || ""),
  };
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

function createScheduleService({ repository, now = () => new Date() }) {
  return {
    async listRooms() {
      return (await repository.listRooms()).map(serializeRoom);
    },

    async renameRoom(slotValue, nameValue) {
      const slotIndex = Number(slotValue);
      const name = String(nameValue || "").trim();
      if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > 5) {
        throw scheduleError("直播间序号无效");
      }
      if (!name) throw scheduleError("直播间名称不能为空");
      if (name.length > 40) {
        throw scheduleError("直播间名称不能超过 40 个字符");
      }
      const existing = await repository.findRoomByName(name);
      if (existing && Number(existing.slot_index) !== slotIndex) {
        throw scheduleError("该直播间名称已被使用");
      }
      const room = await repository.renameRoom(slotIndex, name);
      if (!room) throw scheduleError("直播间不存在", 404);
      return serializeRoom(room);
    },

    async listDay(scheduleDate = toShanghaiDate(now())) {
      const date = normalizeDate(scheduleDate);
      return (await repository.listEntries(date)).map(serializeEntry);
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
      const imported = [];
      for (const group of groups.map(validateGroup)) {
        const rows = await repository.replaceGroup(group);
        imported.push({
          scheduleDate: group.scheduleDate,
          roomName: group.roomName,
          count: rows.length,
        });
      }
      return imported;
    },

    async create(input) {
      const entry = normalizeEntry(input);
      const overlap = await repository.findOverlap(entry);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      return serializeEntry(await repository.createEntry(entry));
    },

    async update(id, input) {
      const existing = await repository.getEntry(id);
      if (!existing) throw scheduleError("排班记录不存在", 404);
      const entry = normalizeEntry(input);
      const overlap = await repository.findOverlap(entry, id);
      if (overlap) {
        throw scheduleError("该直播间已有重叠排班");
      }
      return serializeEntry(await repository.updateEntry(id, entry));
    },

    async remove(id) {
      const removed = await repository.deleteEntry(id);
      if (!removed) throw scheduleError("排班记录不存在", 404);
      return { id: Number(removed.id) };
    },
  };
}

module.exports = {
  createScheduleService,
  normalizeEntry,
  scheduleError,
  serializeEntry,
  serializeRoom,
  validateGroup,
};
