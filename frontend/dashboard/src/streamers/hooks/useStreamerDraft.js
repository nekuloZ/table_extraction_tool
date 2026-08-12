import { useEffect, useRef, useState } from "react";
import {
  normalizeRoomSelection,
  streamerStage,
} from "@/streamers/lib/roster";

function roomIdsFromStreamer(streamer, rooms) {
  const configuredIds = Array.isArray(streamer?.roomIds)
    ? streamer.roomIds.map(Number).filter(Number.isSafeInteger)
    : [];
  if (configuredIds.length) return [...new Set(configuredIds)];
  const names = new Set(normalizeRoomSelection(streamer, rooms));
  return rooms
    .filter((room) => names.has(room.name))
    .map((room) => Number(room.slotIndex))
    .filter(Number.isSafeInteger);
}

function draftFingerprint({ name, roomIds, cooperationStatus, notes }) {
  return JSON.stringify({
    name: String(name || ""),
    roomIds: [...roomIds].map(Number).sort((left, right) => left - right),
    cooperationStatus: String(cooperationStatus || ""),
    notes: String(notes || ""),
  });
}

export function useStreamerDraft(streamer, rooms) {
  const [name, setName] = useState(streamer.name);
  const [roomIds, setRoomIds] = useState(() => roomIdsFromStreamer(streamer, rooms));
  const [cooperationStatus, setCooperationStatus] = useState(
    streamerStage(streamer)
  );
  const [notes, setNotes] = useState(streamer.notes || "");
  const initialDraftRef = useRef(null);

  const resetToStreamer = () => {
    const nextDraft = {
      name: streamer.name,
      roomIds: roomIdsFromStreamer(streamer, rooms),
      cooperationStatus: streamerStage(streamer),
      notes: streamer.notes || "",
    };
    setName(nextDraft.name);
    setRoomIds(nextDraft.roomIds);
    setCooperationStatus(nextDraft.cooperationStatus);
    setNotes(nextDraft.notes);
    initialDraftRef.current = draftFingerprint(nextDraft);
  };

  useEffect(() => {
    resetToStreamer();
  }, [streamer?.id]);

  const payload = () => ({
    expectedRevision: streamer.revision,
    name,
    roomIds,
    cooperationStatus,
    notes,
  });

  const resetDraft = resetToStreamer;
  const markSaved = () => {
    initialDraftRef.current = draftFingerprint({
      name,
      roomIds,
      cooperationStatus,
      notes,
    });
  };
  const isDirty =
    initialDraftRef.current !== null &&
    initialDraftRef.current !==
      draftFingerprint({ name, roomIds, cooperationStatus, notes });

  const toggleRoom = (roomId) => {
    const normalizedId = Number(roomId);
    setRoomIds((prev) =>
      prev.includes(normalizedId)
        ? prev.filter((item) => item !== normalizedId)
        : [...prev, normalizedId]
    );
  };

  return {
    name,
    setName,
    roomIds,
    setRoomIds,
    cooperationStatus,
    setCooperationStatus,
    notes,
    setNotes,
    payload,
    resetDraft,
    markSaved,
    isDirty,
    toggleRoom,
  };
}
