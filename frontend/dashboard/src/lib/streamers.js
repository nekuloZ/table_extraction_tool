import { isAbandonedStreamer } from "./streamer-status.js";

export function streamerRoomNames(streamer) {
  if (!Array.isArray(streamer?.roomNames)) return [];
  return [...new Set(streamer.roomNames.map((name) => String(name || "").trim()).filter(Boolean))];
}

export function streamerRoomIds(streamer) {
  if (!Array.isArray(streamer?.roomIds)) return [];
  return [...new Set(
    streamer.roomIds
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0)
  )];
}

export function isStreamerInRoom(streamer, roomName) {
  const rooms = streamerRoomNames(streamer);
  return rooms.length === 0 || rooms.includes(roomName);
}

export function isStreamerInRoomId(streamer, room) {
  const roomId = Number(room?.slotIndex ?? room?.slot_index ?? room);
  if (!Number.isInteger(roomId) || roomId <= 0) return false;
  const ids = streamerRoomIds(streamer);
  if (ids.length) return ids.includes(roomId);
  const names = streamerRoomNames(streamer);
  // 旧档案只保存 roomNames 时保留名字回退；两类配置都为空仍代表不限直播间。
  if (names.length) return Boolean(room?.name) && names.includes(room.name);
  return true;
}

export function isSchedulableStreamer(streamer) {
  return Boolean(streamer?.isActive && !isAbandonedStreamer(streamer));
}

export function filterStreamersForRoom(streamers, roomName, options = {}) {
  const { includeInactive = false } = options;
  return (streamers || []).filter((streamer) => {
    if (!streamer) return false;
    if (!includeInactive && !isSchedulableStreamer(streamer)) return false;
    return isStreamerInRoom(streamer, roomName);
  });
}

export function filterStreamersForRoomId(streamers, room, options = {}) {
  const { includeInactive = false } = options;
  return (streamers || []).filter((streamer) => {
    if (!streamer) return false;
    if (!includeInactive && !isSchedulableStreamer(streamer)) return false;
    return isStreamerInRoomId(streamer, room);
  });
}
