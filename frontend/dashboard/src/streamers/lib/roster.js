import { streamerRoomNames, isStreamerInRoom } from "../../lib/streamers.js";
import {
  isAbandonedStreamer,
  normalizeStreamerStatus,
  streamerStatusLabel,
} from "../../lib/streamer-status.js";

export function streamerId(streamer) {
  return String(streamer.id);
}

export function isHiredStreamer(streamer) {
  return Boolean(streamer?.isActive && !isAbandonedStreamer(streamer));
}

export function isArchivedStreamer(streamer) {
  return !isHiredStreamer(streamer);
}

export function rosterStateLabel(streamer) {
  return isHiredStreamer(streamer) ? "已录用" : "已归档";
}

export function streamerStage(streamer) {
  return normalizeStreamerStatus(streamer?.cooperationStatus);
}

export function attentionReasons(streamer) {
  const reasons = [];
  const stage = streamerStage(streamer);
  const hired = isHiredStreamer(streamer);

  if (hired && stage === "trialing") {
    reasons.push("试播待处理");
  }
  if (!streamerRoomNames(streamer).length) {
    reasons.push("默认全直播间");
  }

  return reasons;
}

export function roomNamesFromRooms(rooms) {
  return (rooms || []).map((room) => room.name).filter(Boolean);
}

export function normalizeRoomSelection(streamer, rooms) {
  const allowedRooms = new Set(roomNamesFromRooms(rooms));
  const savedRooms = streamerRoomNames(streamer).filter((name) =>
    allowedRooms.has(name)
  );
  return savedRooms.length ? savedRooms : roomNamesFromRooms(rooms);
}

export function roomSummary(streamer, rooms) {
  const names = streamerRoomNames(streamer);
  if (!names.length) return "全部直播间";
  if (rooms.length && names.length === rooms.length) return `全部 ${names.length} 个`;
  if (names.length === 1) return names[0];
  return `${names[0]} +${names.length - 1}`;
}

export function streamerSearchText(streamer) {
  return [
    streamer.name,
    streamerStatusLabel(streamer.cooperationStatus),
    rosterStateLabel(streamer),
    streamer.notes,
    ...streamerRoomNames(streamer),
  ]
    .join(" ")
    .toLowerCase();
}

export function buildStreamerRosterStats(streamers) {
  const items = streamers || [];
  const hiredCount = items.filter(isHiredStreamer).length;
  const trialCount = items.filter(
    (streamer) => isHiredStreamer(streamer) && streamerStage(streamer) === "trialing"
  ).length;

  return {
    hiredCount,
    attentionCount: items.filter((streamer) => attentionReasons(streamer).length > 0)
      .length,
    trialCount,
    formalCount: items.filter(
      (streamer) =>
        isHiredStreamer(streamer) &&
        ["full_time", "part_time"].includes(streamerStage(streamer))
    ).length,
    archivedCount: items.filter(isArchivedStreamer).length,
  };
}

export function hasStreamerRosterFilters({
  roomFilter = "",
  query = "",
  rosterFilter = "hired",
  stageFilter = "",
} = {}) {
  return Boolean(
    roomFilter || String(query).trim() || rosterFilter !== "hired" || stageFilter
  );
}

export function filterAndSortStreamers(
  streamers,
  { roomFilter = "", rosterFilter = "hired", stageFilter = "", query = "" } = {}
) {
  const keyword = String(query || "").trim().toLowerCase();

  return [...(streamers || [])]
    .filter((streamer) => !roomFilter || isStreamerInRoom(streamer, roomFilter))
    .filter((streamer) => {
      if (rosterFilter === "all") return true;
      if (rosterFilter === "attention") {
        return attentionReasons(streamer).length > 0;
      }
      return rosterFilter === "hired"
        ? isHiredStreamer(streamer)
        : isArchivedStreamer(streamer);
    })
    .filter((streamer) => !stageFilter || streamerStage(streamer) === stageFilter)
    .filter((streamer) => !keyword || streamerSearchText(streamer).includes(keyword))
    .sort(
      (left, right) =>
        Number(isHiredStreamer(right)) - Number(isHiredStreamer(left)) ||
        String(left.cooperationStatus || "").localeCompare(
          String(right.cooperationStatus || "")
        ) ||
        left.name.localeCompare(right.name, "zh-CN")
    );
}
