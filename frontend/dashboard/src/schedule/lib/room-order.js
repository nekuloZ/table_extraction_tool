export function reorderRoomsBySlot(rooms, sourceSlotIndex, targetSlotIndex) {
  const sourceIndex = rooms.findIndex(
    (room) => Number(room.slotIndex) === Number(sourceSlotIndex)
  );
  const targetIndex = rooms.findIndex(
    (room) => Number(room.slotIndex) === Number(targetSlotIndex)
  );
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
    return rooms;
  }
  const nextRooms = [...rooms];
  const [movedRoom] = nextRooms.splice(sourceIndex, 1);
  const nextTargetIndex = nextRooms.findIndex(
    (room) => Number(room.slotIndex) === Number(targetSlotIndex)
  );
  nextRooms.splice(nextTargetIndex, 0, movedRoom);
  return nextRooms;
}
