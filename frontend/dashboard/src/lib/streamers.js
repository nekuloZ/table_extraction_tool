import { isAbandonedStreamer } from "@/lib/streamer-status";

export function streamerRoomNames(streamer) {
  if (!Array.isArray(streamer?.roomNames)) return [];
  return [...new Set(streamer.roomNames.map((name) => String(name || "").trim()).filter(Boolean))];
}

export function isStreamerInRoom(streamer, roomName) {
  const rooms = streamerRoomNames(streamer);
  return rooms.length === 0 || rooms.includes(roomName);
}

export function filterStreamersForRoom(streamers, roomName, options = {}) {
  const { includeInactive = false } = options;
  return (streamers || []).filter((streamer) => {
    if (!includeInactive && isAbandonedStreamer(streamer)) return false;
    if (!includeInactive && !streamer.isActive) return false;
    return isStreamerInRoom(streamer, roomName);
  });
}
