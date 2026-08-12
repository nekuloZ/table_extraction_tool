const {
  daysBetween,
  minuteText,
} = require("./schedule-formatters");

function normalizeShareTarget(target) {
  if (!target) return {};
  if (typeof target === "string") {
    const chatId = target.trim();
    return chatId ? { chatId } : {};
  }
  const chatId = String(target.chatId || target.chat_id || "").trim();
  const receiveIdType = String(
    target.receiveIdType || target.receive_id_type || ""
  ).trim();
  return {
    ...(chatId ? { chatId } : {}),
    ...(receiveIdType ? { receiveIdType } : {}),
  };
}

function normalizeRoomTargetMap(targets = {}) {
  const entries =
    targets instanceof Map ? targets.entries() : Object.entries(targets || {});
  const map = new Map();
  for (const [roomName, target] of entries) {
    const normalizedRoomName = String(roomName || "").trim();
    const normalizedTarget = normalizeShareTarget(target);
    if (normalizedRoomName && normalizedTarget.chatId) {
      map.set(normalizedRoomName, normalizedTarget);
    }
  }
  return map;
}

function shareTargetKey(target = {}) {
  return `${target.receiveIdType || ""}:${target.chatId || ""}`;
}

function summarizeDeliveryOutcome(deliveries = [], successStatus = "sent") {
  const successfulCount = deliveries.filter(
    (delivery) => delivery.status === successStatus
  ).length;
  const failedCount = deliveries.length - successfulCount;
  return {
    outcome:
      successfulCount && failedCount
        ? "partial"
        : successfulCount
        ? "sent"
        : "failed",
    successfulCount,
    failedCount,
  };
}

function safeLarkDeliveryError(action = "send") {
  if (action === "revoke") {
    return {
      code: "LARK_REVOKE_FAILED",
      message: "飞书撤回失败，请确认机器人权限后重试。",
    };
  }
  return {
    code: "LARK_DELIVERY_FAILED",
    message: "飞书发送失败，请检查群配置和机器人权限后重试。",
  };
}

function visibleRangeForDate(entry, targetDate) {
  const dayOffset = daysBetween(entry.scheduleDate, targetDate);
  const startMinute = dayOffset === 0 ? Number(entry.startMinute) : 0;
  const endMinute = Math.min(
    1440,
    Number(entry.endMinute) - dayOffset * 1440
  );
  return {
    startMinute,
    endMinute,
    continuation: dayOffset > 0,
  };
}

function formatScheduleEntry(entry, targetDate) {
  const host = (entry.hostNames || []).join("、") || "未选主播";
  const parts = [
    `主播：${host}`,
    entry.accountName ? `账号：${entry.accountName}` : null,
    entry.notes ? `备注：${entry.notes}` : null,
  ].filter(Boolean);
  return `${formatScheduleEntryTime(entry, targetDate)} ${parts.join(" | ")}`;
}

function formatScheduleEntryTime(entry, targetDate) {
  const isContinuation = entry.scheduleDate !== targetDate;
  const prefix = isContinuation ? "接上日 " : "";
  return `${prefix}${minuteText(entry.startMinute)}-${minuteText(
    entry.endMinute
  )}`;
}

function sortedDayScheduleEntries(scheduleDate, entries) {
  return [...entries].sort((left, right) => {
    const byRoom = String(left.roomName || "").localeCompare(
      String(right.roomName || ""),
      "zh-Hans-CN"
    );
    if (byRoom !== 0) return byRoom;
    const leftRange = visibleRangeForDate(left, scheduleDate);
    const rightRange = visibleRangeForDate(right, scheduleDate);
    return (
      leftRange.startMinute - rightRange.startMinute ||
      String(left.scheduleDate || "").localeCompare(
        String(right.scheduleDate || "")
      ) ||
      Number(left.id || 0) - Number(right.id || 0)
    );
  });
}

function groupDayScheduleEntries(scheduleDate, entries) {
  const sorted = sortedDayScheduleEntries(scheduleDate, entries);
  const groups = [];
  let current = null;
  for (const entry of sorted) {
    if (!current || current.roomName !== entry.roomName) {
      current = {
        roomName: entry.roomName || "未命名直播间",
        entries: [],
      };
      groups.push(current);
    }
    current.entries.push(entry);
  }
  return groups;
}

function controlShiftSummary(controlShift) {
  const shift = controlShift?.shift;
  if (!shift) return "";
  const earlyOperator = String(shift.earlyOperator || "").trim() || "待安排";
  const lateOperator = String(shift.lateOperator || "").trim() || "待安排";
  const start = minuteText(shift.startMinute);
  const handoff = minuteText(shift.handoffMinute);
  const end = minuteText(shift.endMinute);
  return `早班 ${earlyOperator} · ${start}-${handoff}\n晚班 ${lateOperator} · ${handoff}-${end}`;
}

function formatDayScheduleMessage(scheduleDate, entries, { controlShift = null } = {}) {
  const groups = groupDayScheduleEntries(scheduleDate, entries);
  const lines = [`${scheduleDate} 直播排班`];
  const controlSummary = controlShiftSummary(controlShift);
  if (controlSummary) lines.push("", `中控值班：${controlSummary.replace("\n", "；")}`);
  if (!groups.length) {
    lines.push("", "暂无排班。");
    return lines.join("\n");
  }

  for (const group of groups) {
    lines.push("", `【${group.roomName}】`);
    for (const entry of group.entries) {
      lines.push(formatScheduleEntry(entry, scheduleDate));
    }
  }
  return lines.join("\n");
}

function scheduleEntryCardCells(entry, targetDate) {
  return [
    formatScheduleEntryTime(entry, targetDate),
    (entry.hostNames || []).join("、") || "未选主播",
    entry.accountName || "-",
    entry.notes || "-",
  ];
}

function scheduleTableCell(content, weight) {
  return {
    tag: "column",
    width: "weighted",
    weight,
    vertical_align: "top",
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: String(content || "-"),
        },
      },
    ],
  };
}

function scheduleTableRow(cells, { header = false } = {}) {
  const weights = [4, 3, 2, 3];
  return {
    tag: "column_set",
    flex_mode: "none",
    background_style: header ? "grey" : "default",
    columns: cells.map((cell, index) =>
      scheduleTableCell(header ? `**${cell}**` : cell, weights[index] || 1)
    ),
  };
}

function formatDayScheduleCard(scheduleDate, entries, { controlShift = null } = {}) {
  const groups = groupDayScheduleEntries(scheduleDate, entries);
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const elements = [
    {
      tag: "div",
      text: {
        tag: "lark_md",
        content: `**共 ${count} 场 · ${groups.length} 个直播间**`,
      },
    },
  ];
  const controlSummary = controlShiftSummary(controlShift);
  if (controlSummary) {
    elements.push({
      tag: "div",
      text: {
        tag: "lark_md",
        content: `**中控值班**\n${controlSummary}`,
      },
    });
  }

  if (!groups.length) {
    elements.push({
      tag: "div",
      text: {
        tag: "lark_md",
        content: "今日暂无直播排班。",
      },
    });
  }

  for (const group of groups) {
    elements.push({ tag: "hr" });
    elements.push({
      tag: "div",
      text: {
        tag: "lark_md",
        content: `**${group.roomName}**`,
      },
    });
    elements.push(
      scheduleTableRow(["时段", "主播", "账号", "备注"], {
        header: true,
      })
    );
    for (const entry of group.entries) {
      elements.push(scheduleTableRow(scheduleEntryCardCells(entry, scheduleDate)));
    }
  }

  return {
    config: {
      wide_screen_mode: true,
    },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `${scheduleDate} 直播排班`,
      },
    },
    elements,
  };
}

module.exports = {
  formatDayScheduleCard,
  formatDayScheduleMessage,
  groupDayScheduleEntries,
  normalizeRoomTargetMap,
  normalizeShareTarget,
  safeLarkDeliveryError,
  shareTargetKey,
  summarizeDeliveryOutcome,
};
