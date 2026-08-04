function normalizeAccountNames(values) {
  return Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    )
  );
}

export function configuredAccountNames(rooms = [], roomName = "") {
  const room = rooms.find((item) => item?.name === roomName);
  return normalizeAccountNames(room?.accountNames);
}

export function accountOptionsForRoom(rooms = [], roomName = "", currentAccountName = "") {
  const configured = configuredAccountNames(rooms, roomName);
  const current = String(currentAccountName || "").trim();
  return current && !configured.includes(current) ? [current, ...configured] : configured;
}
