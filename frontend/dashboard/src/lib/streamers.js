import { isAbandonedStreamer } from "./streamer-status.js";

export function streamerRoomNames(streamer) {
  if (!Array.isArray(streamer?.roomNames)) return [];
  return [...new Set(streamer.roomNames.map((name) => String(name || "").trim()).filter(Boolean))];
}

export function isStreamerInRoom(streamer, roomName) {
  const rooms = streamerRoomNames(streamer);
  return rooms.length === 0 || rooms.includes(roomName);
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
