import { useEffect, useState } from "react";
import {
  isHiredStreamer,
  normalizeRoomSelection,
  streamerStage,
} from "@/streamers/lib/roster";

export function useStreamerDraft(streamer, rooms) {
  const [name, setName] = useState(streamer.name);
  const [roomNames, setRoomNames] = useState(() =>
    normalizeRoomSelection(streamer, rooms)
  );
  const [cooperationStatus, setCooperationStatus] = useState(
    streamerStage(streamer)
  );
  const [notes, setNotes] = useState(streamer.notes || "");
  const [isActive, setIsActive] = useState(() => isHiredStreamer(streamer));

  useEffect(() => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(streamerStage(streamer));
    setNotes(streamer.notes || "");
    setIsActive(isHiredStreamer(streamer));
  }, [streamer, rooms]);

  const payload = () => ({
    name,
    roomNames,
    cooperationStatus,
    notes,
    isActive,
  });

  const resetDraft = () => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(streamerStage(streamer));
    setNotes(streamer.notes || "");
    setIsActive(isHiredStreamer(streamer));
  };

  const toggleRoom = (roomName) => {
    setRoomNames((prev) =>
      prev.includes(roomName)
        ? prev.filter((item) => item !== roomName)
        : [...prev, roomName]
    );
  };

  return {
    name,
    setName,
    roomNames,
    cooperationStatus,
    setCooperationStatus,
    notes,
    setNotes,
    isActive,
    setIsActive,
    payload,
    resetDraft,
    toggleRoom,
  };
}
