import { ROOMS, OPERATORS, ACCOUNTS, getActiveStreamers } from "./common";

function pickHost(roomName, exclude = []) {
  const hosts = getActiveStreamers().filter(
    (s) =>
      !exclude.includes(s.name) &&
      (!s.roomNames.length || s.roomNames.includes(roomName))
  );
  return hosts.length ? hosts[Math.floor(Math.random() * hosts.length)].name : "林小夕";
}

function pickOperator() {
  return OPERATORS[Math.floor(Math.random() * OPERATORS.length)];
}

function pickAccount(roomName) {
  const accounts = ACCOUNTS[roomName] || ["大号"];
  return accounts[Math.floor(Math.random() * accounts.length)];
}

function shiftForDay(date, roomName, startHour, durationHours, idSeed, options = {}) {
  const startMinute = startHour * 60;
  const endMinute = startMinute + durationHours * 60;
  return {
    id: 1000 + idSeed,
    scheduleDate: date,
    roomName,
    startMinute,
    endMinute,
    hostNames: [options.hostName || pickHost(roomName)],
    accountName: options.accountName || pickAccount(roomName),
    operatorName: pickOperator(),
    operatorHandoffEnabled: false,
    operatorHandoffMinute: null,
    handoffOperatorName: "",
    notes: "",
  };
}

export function buildWeekEntries(weekStart) {
  const entries = [];
  const rooms = ROOMS.map((r) => r.name);
  let id = 1;

  for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + dayIndex);
    const dateStr = date.toISOString().slice(0, 10);

    rooms.forEach((room) => {
      // 每个直播间每天 3-5 场，覆盖早中晚
      const count = 3 + Math.floor(Math.random() * 3);
      let startHour = 6 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const duration = 2 + Math.floor(Math.random() * 3);
        const usedHosts = entries
          .filter((e) => e.scheduleDate === dateStr && e.roomName === room)
          .flatMap((e) => e.hostNames);
        entries.push(shiftForDay(dateStr, room, startHour, duration, id++, {
          hostName: pickHost(room, usedHosts),
          accountName: pickAccount(room),
        }));
        startHour += duration + Math.max(0, Math.floor(Math.random() * 2));
        if (startHour >= 23) break;
      }
    });
  }

  return entries;
}

let currentEntries = [];

export function getScheduleEntries(weekStart, roomName) {
  if (!currentEntries.length) {
    currentEntries = buildWeekEntries(weekStart);
  }
  return currentEntries.filter((e) => e.roomName === roomName);
}

export function setScheduleEntries(entries) {
  currentEntries = entries;
}

export function addScheduleEntry(entry) {
  const id = Math.max(...currentEntries.map((e) => e.id), 0) + 1;
  const created = { ...entry, id };
  currentEntries.push(created);
  return created;
}

export function updateScheduleEntry(id, patch) {
  const index = currentEntries.findIndex((e) => String(e.id) === String(id));
  if (index === -1) return null;
  currentEntries[index] = { ...currentEntries[index], ...patch, id: currentEntries[index].id };
  return currentEntries[index];
}

export function deleteScheduleEntry(id) {
  const index = currentEntries.findIndex((e) => String(e.id) === String(id));
  if (index === -1) return false;
  currentEntries.splice(index, 1);
  return true;
}
