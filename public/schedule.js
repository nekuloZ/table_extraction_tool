const $ = (id) => document.getElementById(id);
const timeline = window.ScheduleTimeline;

const state = {
  rooms: [],
  streamers: [],
  entries: [],
  previewGroups: [],
  previewHasErrors: false,
  drag: null,
  creation: null,
  initialScrollDone: false,
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
}

function shanghaiDate() {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function shanghaiMinute() {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return Number(values.hour) * 60 + Number(values.minute);
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function minuteToTime(value) {
  const minute = Number(value);
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function timeToMinute(value) {
  const match = String(value || "")
    .trim()
    .replace(/[：﹕]/g, ":")
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error("时间格式应为 HH:MM");
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    hour < 0 ||
    hour > 24 ||
    minute < 0 ||
    minute > 59 ||
    (hour === 24 && minute !== 0)
  ) {
    throw new Error("时间无效");
  }
  return hour * 60 + minute;
}

function entryPayload(entry) {
  return {
    scheduleDate: entry.scheduleDate,
    roomName: entry.roomName,
    startMinute: entry.startMinute,
    endMinute: entry.endMinute,
    hostNames: entry.hostNames || [],
    accountName: entry.accountName || "",
    operatorName: entry.operatorName || "",
    notes: entry.notes || "",
  };
}

let feedbackTimer;
function setFeedback(message, mode = "") {
  clearTimeout(feedbackTimer);
  const target = $("scheduleFeedback");
  target.className = `inline-feedback schedule-feedback${mode ? ` is-${mode}` : ""}`;
  target.textContent = message;
  if (mode === "success") {
    feedbackTimer = setTimeout(() => {
      target.textContent = "";
      target.className = "inline-feedback schedule-feedback";
    }, 2400);
  }
}

function renderDateLabel() {
  const date = new Date(`${$("scheduleDate").value}T12:00:00`);
  $("dateWeekday").textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function renderTimeAxis() {
  $("timeAxis").innerHTML = Array.from({ length: 97 }, (_, index) => {
    const minute = index * 15;
    const isHour = minute % 60 === 0;
    const isHalfHour = minute % 30 === 0 && !isHour;
    const type = isHour ? "is-hour" : isHalfHour ? "is-half-hour" : "is-quarter";
    const label =
      minute % 30 === 0
        ? `<span>${minuteToTime(minute)}</span>`
        : "";
    return `
      <div class="time-tick ${type}" style="top:${(minute / 1440) * 100}%">
        ${label}
      </div>
    `;
  }).join("");
}

function renderRoomHeaders() {
  $("roomHeaders").innerHTML = state.rooms
    .map(
      (room) => `
        <section class="room-header" data-room-slot="${room.slotIndex}">
          <div class="room-name-display">
            <div>
              <span>直播间 ${room.slotIndex}</span>
              <strong>${escapeHtml(room.name)}</strong>
            </div>
            <button
              class="room-rename-button"
              type="button"
              data-action="rename-room"
              data-slot="${room.slotIndex}"
              aria-label="修改${escapeHtml(room.name)}名称"
            >改名</button>
          </div>
          <form class="room-rename-form" data-slot="${room.slotIndex}" hidden>
            <input
              name="roomName"
              value="${escapeHtml(room.name)}"
              maxlength="40"
              aria-label="直播间新名称"
              required
            />
            <button type="submit">保存</button>
            <button type="button" data-action="cancel-rename">取消</button>
          </form>
        </section>
      `
    )
    .join("");
}

function renderRoomOptions(selectedName = "") {
  $("entryRoom").innerHTML = state.rooms
    .map(
      (room) =>
        `<option value="${escapeHtml(room.name)}"${room.name === selectedName ? " selected" : ""}>${escapeHtml(room.name)}</option>`
    )
    .join("");
}

function orderedStreamers(selectedNames = []) {
  const selected = new Set(selectedNames);
  const byName = new Map(state.streamers.map((streamer) => [streamer.name, streamer]));
  return [
    ...selectedNames.map(
      (name) =>
        byName.get(name) || {
          id: `historical-${name}`,
          name,
          isActive: false,
        }
    ),
    ...state.streamers.filter((streamer) => !selected.has(streamer.name)),
  ];
}

function renderHostPicker(selectedNames = []) {
  const selected = new Set(selectedNames);
  $("entryHosts").innerHTML = orderedStreamers(selectedNames)
    .map(
      (streamer) => `
        <label class="${streamer.isActive ? "" : "is-inactive"}">
          <input
            type="checkbox"
            value="${escapeHtml(streamer.name)}"
            ${selected.has(streamer.name) ? "checked" : ""}
            ${streamer.isActive || selected.has(streamer.name) ? "" : "disabled"}
          />
          <span>${escapeHtml(streamer.name)}</span>
          ${streamer.isActive ? "" : "<small>已停用</small>"}
        </label>
      `
    )
    .join("");
  updateHostPickerLabel();
  $("entryHostPicker").open = false;
}

function selectedHostNames() {
  return [...$("entryHosts").querySelectorAll('input[type="checkbox"]:checked')].map(
    (input) => input.value
  );
}

function updateHostPickerLabel() {
  const names = selectedHostNames();
  $("entryHostsLabel").textContent = names.length
    ? names.join(" → ")
    : "选择主播";
}

function currentTimeMarker() {
  if ($("scheduleDate").value !== shanghaiDate()) return "";
  const minute = shanghaiMinute();
  return `
    <div class="current-time-line-vertical" style="top:${(minute / 1440) * 100}%">
      <span>${minuteToTime(minute)}</span>
    </div>
  `;
}

function renderCard(entry, roomIndex) {
  const layout = timeline.entryLayout(entry);
  const duration = entry.endMinute - entry.startMinute;
  const hosts = entry.hostNames?.length
    ? entry.hostNames.join(" → ")
    : "待安排主播";
  const meta = [entry.accountName, entry.operatorName].filter(Boolean).join(" · ");
  return `
    <article
      class="schedule-card schedule-card-vertical tone-${roomIndex % 4}${duration <= 45 ? " is-compact" : ""}"
      data-entry-id="${entry.id}"
      tabindex="0"
      style="top:${layout.topPercent}%;height:${layout.heightPercent}%"
      aria-label="${escapeHtml(`${minuteToTime(entry.startMinute)} 至 ${minuteToTime(entry.endMinute)}，${hosts}`)}"
    >
      <button class="resize-handle resize-start" type="button" data-resize="start" aria-label="调整开始时间"></button>
      <div class="schedule-card-content">
        <span class="schedule-card-time">${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)}</span>
        <strong>${escapeHtml(hosts)}</strong>
        ${meta ? `<span class="schedule-card-meta">${escapeHtml(meta)}</span>` : ""}
      </div>
      <div class="schedule-card-actions">
        <button type="button" data-action="delete" data-id="${entry.id}">删除</button>
      </div>
      <button class="resize-handle resize-end" type="button" data-resize="end" aria-label="调整结束时间"></button>
    </article>
  `;
}

function renderColumns() {
  const configuredNames = new Set(state.rooms.map((room) => room.name));
  const visibleEntries = state.entries.filter((entry) =>
    configuredNames.has(entry.roomName)
  );
  const unmatchedCount = state.entries.length - visibleEntries.length;
  const hostCount = new Set(
    visibleEntries.flatMap((entry) => entry.hostNames || [])
  ).size;
  const totalMinutes = visibleEntries.reduce(
    (sum, entry) => sum + entry.endMinute - entry.startMinute,
    0
  );
  $("scheduleSummary").textContent =
    `${visibleEntries.length} 个班次 · ${hostCount} 位主播 · 共 ${Math.round((totalMinutes / 60) * 10) / 10} 小时` +
    (unmatchedCount ? ` · ${unmatchedCount} 条排班未匹配当前直播间名称` : "");

  const marker = currentTimeMarker();
  $("roomColumns").innerHTML = state.rooms
    .map((room, roomIndex) => {
      const roomEntries = visibleEntries
        .filter((entry) => entry.roomName === room.name)
        .sort((a, b) => a.startMinute - b.startMinute);
      return `
        <div
          class="room-column"
          data-room-slot="${room.slotIndex}"
          data-room="${escapeHtml(room.name)}"
          aria-label="${escapeHtml(room.name)}排班列"
        >
          ${marker}
          ${roomEntries.map((entry) => renderCard(entry, roomIndex)).join("")}
        </div>
      `;
    })
    .join("");
}

function renderSchedule() {
  renderRoomHeaders();
  renderRoomOptions();
  renderColumns();
}

function scrollTimelineToUsefulTime() {
  if (state.initialScrollDone) return;
  const firstMinute = state.entries.length
    ? Math.min(...state.entries.map((entry) => entry.startMinute))
    : 540;
  const targetMinute =
    $("scheduleDate").value === shanghaiDate()
      ? Math.min(firstMinute, shanghaiMinute())
      : firstMinute;
  const canvas = document.querySelector(".room-column");
  if (canvas) {
    const target =
      canvas.getBoundingClientRect().top +
      window.scrollY +
      (targetMinute / 1440) * canvas.offsetHeight -
      180;
    window.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
  }
  state.initialScrollDone = true;
}

async function loadSchedule() {
  renderDateLabel();
  setFeedback("正在读取排班…");
  closeEditor();
  try {
    const [rooms, streamers, entries] = await Promise.all([
      api("/api/schedules/rooms"),
      api("/api/schedules/streamers"),
      api(`/api/schedules?date=${encodeURIComponent($("scheduleDate").value)}`),
    ]);
    state.rooms = rooms;
    state.streamers = streamers;
    state.entries = entries;
    renderSchedule();
    scrollTimelineToUsefulTime();
    setFeedback("");
  } catch (error) {
    setFeedback(error.message, "error");
    $("roomHeaders").innerHTML = "";
    $("roomColumns").innerHTML = `
      <div class="timeline-empty is-error">
        <strong>排班读取失败</strong>
        <span>${escapeHtml(error.message)}，请稍后重试。</span>
      </div>
    `;
  }
}

function startRoomRename(slotIndex) {
  const header = document.querySelector(`[data-room-slot="${slotIndex}"].room-header`);
  if (!header) return;
  header.querySelector(".room-name-display").hidden = true;
  const form = header.querySelector(".room-rename-form");
  form.hidden = false;
  const input = form.elements.roomName;
  input.focus();
  input.select();
}

function cancelRoomRename(form) {
  form.hidden = true;
  form.closest(".room-header").querySelector(".room-name-display").hidden = false;
}

async function renameRoom(form) {
  const slotIndex = Number(form.dataset.slot);
  const room = state.rooms.find((item) => item.slotIndex === slotIndex);
  const name = form.elements.roomName.value.trim();
  if (!room || name === room.name) {
    cancelRoomRename(form);
    return;
  }
  const submit = form.querySelector('button[type="submit"]');
  try {
    submit.disabled = true;
    const updated = await api(`/api/schedules/rooms/${slotIndex}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    state.entries.forEach((entry) => {
      if (entry.roomName === room.name) entry.roomName = updated.name;
    });
    room.name = updated.name;
    renderSchedule();
    setFeedback(`直播间已改名为“${updated.name}”`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
    submit.disabled = false;
  }
}

function setStreamerFeedback(message, mode = "") {
  const target = $("streamerFeedback");
  target.className = `inline-feedback streamer-feedback${mode ? ` is-${mode}` : ""}`;
  target.textContent = message;
}

function renderStreamerList() {
  $("streamerList").innerHTML = state.streamers.length
    ? state.streamers
        .map(
          (streamer) => `
            <form class="streamer-row" data-streamer-id="${streamer.id}">
              <label>
                <span class="sr-only">主播姓名</span>
                <input
                  name="name"
                  value="${escapeHtml(streamer.name)}"
                  maxlength="40"
                  required
                />
              </label>
              <label class="streamer-status">
                <input
                  name="isActive"
                  type="checkbox"
                  ${streamer.isActive ? "checked" : ""}
                />
                <span>${streamer.isActive ? "已启用" : "已停用"}</span>
              </label>
              <div class="streamer-row-actions">
                <button class="text-button" type="submit">保存</button>
                <button
                  class="text-button danger-action"
                  type="button"
                  data-action="delete-streamer"
                >删除</button>
              </div>
            </form>
          `
        )
        .join("")
    : `
      <div class="empty-state">
        <strong>还没有主播</strong>
        <span>在上方输入姓名后新增，随后即可用于排班。</span>
      </div>
    `;
}

async function createStreamer(event) {
  event.preventDefault();
  const button = event.submitter;
  try {
    button.disabled = true;
    const streamer = await api("/api/schedules/streamers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: $("streamerName").value }),
    });
    state.streamers.push(streamer);
    state.streamers.sort(
      (left, right) =>
        Number(right.isActive) - Number(left.isActive) ||
        left.name.localeCompare(right.name, "zh-CN")
    );
    $("streamerForm").reset();
    renderStreamerList();
    setStreamerFeedback(`已新增主播“${streamer.name}”`, "success");
  } catch (error) {
    setStreamerFeedback(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function updateStreamer(form) {
  const id = Number(form.dataset.streamerId);
  const button = form.querySelector('button[type="submit"]');
  try {
    button.disabled = true;
    const streamer = await api(`/api/schedules/streamers/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.elements.name.value,
        isActive: form.elements.isActive.checked,
      }),
    });
    const index = state.streamers.findIndex((item) => item.id === id);
    if (index >= 0) state.streamers[index] = streamer;
    await loadSchedule();
    renderStreamerList();
    setStreamerFeedback(`已更新主播“${streamer.name}”`, "success");
  } catch (error) {
    setStreamerFeedback(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function deleteStreamer(form) {
  const id = Number(form.dataset.streamerId);
  const streamer = state.streamers.find((item) => item.id === id);
  if (!streamer || !window.confirm(`删除主播“${streamer.name}”？`)) return;
  try {
    await api(`/api/schedules/streamers/${id}`, { method: "DELETE" });
    state.streamers = state.streamers.filter((item) => item.id !== id);
    renderStreamerList();
    setStreamerFeedback(`已删除主播“${streamer.name}”`, "success");
  } catch (error) {
    setStreamerFeedback(error.message, "error");
  }
}

function openStreamerManager() {
  renderStreamerList();
  setStreamerFeedback("");
  $("streamerDialog").showModal();
  setTimeout(() => $("streamerName").focus(), 0);
}

async function copyPreviousDay() {
  const targetDate = $("scheduleDate").value;
  const sourceDate = addDays(targetDate, -1);
  if (
    state.entries.length &&
    !window.confirm(
      `${targetDate} 已有 ${state.entries.length} 个班次。复制后会整体替换，是否继续？`
    )
  ) {
    return;
  }
  const button = $("copyPreviousDayButton");
  const originalText = button.textContent;
  try {
    button.disabled = true;
    button.textContent = "复制中…";
    const result = await api("/api/schedules/copy-day", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceDate, targetDate }),
    });
    state.initialScrollDone = false;
    await loadSchedule();
    setFeedback(
      `已从 ${sourceDate} 复制 ${result.count} 个班次，可继续微调`,
      "success"
    );
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function showEditor() {
  $("quickEditor").classList.add("is-open");
  $("quickEditor").setAttribute("aria-hidden", "false");
  $("quickEditor").removeAttribute("inert");
  $("editorScrim").classList.add("is-visible");
}

function closeEditor() {
  $("quickEditor").classList.remove("is-open");
  $("quickEditor").setAttribute("aria-hidden", "true");
  $("quickEditor").setAttribute("inert", "");
  $("editorScrim").classList.remove("is-visible");
  $("entryError").textContent = "";
}

function openEntryEditor(entry = null) {
  const isExisting = Boolean(entry?.id);
  const selectedRoom = entry?.roomName || state.rooms[0]?.name || "";
  $("entryEditorTitle").textContent = isExisting ? "编辑班次" : "新增班次";
  $("entryId").value = entry?.id || "";
  $("entryDate").value = entry?.scheduleDate || $("scheduleDate").value;
  renderRoomOptions(selectedRoom);
  $("entryStart").value = minuteToTime(entry?.startMinute ?? 540);
  $("entryEnd").value = minuteToTime(entry?.endMinute ?? 600);
  renderHostPicker(entry?.hostNames || []);
  $("entryAccount").value = entry?.accountName || "";
  $("entryOperator").value = entry?.operatorName || "";
  $("entryNotes").value = entry?.notes || "";
  $("entryError").textContent = "";
  $("deleteEntryButton").hidden = !isExisting;
  showEditor();
  setTimeout(() => $("entryHostPicker").focus(), 180);
}

function createDraftAt(roomName, startMinute, endMinute = null) {
  const start = Math.min(timeline.snapMinute(startMinute), 1410);
  const end = endMinute
    ? timeline.snapMinute(endMinute)
    : Math.min(1440, start + 60);
  openEntryEditor({
    scheduleDate: $("scheduleDate").value,
    roomName: roomName || state.rooms[0]?.name || "",
    startMinute: start,
    endMinute: Math.max(Math.min(end, 1440), start + 30),
    hostNames: [],
    accountName: "",
    operatorName: "",
    notes: "",
  });
}

function editorPayload() {
  const startMinute = timeToMinute($("entryStart").value);
  const endMinute = timeToMinute($("entryEnd").value);
  if (endMinute - startMinute < 30) {
    throw new Error("单场直播至少 30 分钟");
  }
  return {
    scheduleDate: $("entryDate").value,
    roomName: $("entryRoom").value,
    startMinute,
    endMinute,
    hostNames: selectedHostNames(),
    accountName: $("entryAccount").value,
    operatorName: $("entryOperator").value,
    notes: $("entryNotes").value,
  };
}

async function saveEntry(event) {
  event.preventDefault();
  const id = $("entryId").value;
  const submitButton = event.submitter;
  try {
    submitButton.disabled = true;
    submitButton.textContent = "保存中…";
    const saved = await api(id ? `/api/schedules/${id}` : "/api/schedules", {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editorPayload()),
    });
    closeEditor();
    $("scheduleDate").value = saved.scheduleDate;
    state.initialScrollDone = true;
    await loadSchedule();
    setFeedback(id ? "班次已更新" : "班次已创建", "success");
  } catch (error) {
    $("entryError").textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "保存";
  }
}

async function deleteEntry(entry) {
  if (
    !entry ||
    !window.confirm(
      `删除 ${entry.roomName} ${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)} 的班次？`
    )
  ) {
    return;
  }
  try {
    await api(`/api/schedules/${entry.id}`, { method: "DELETE" });
    closeEditor();
    await loadSchedule();
    setFeedback("班次已删除", "success");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

function updateCardVisual(entry) {
  const card = document.querySelector(`[data-entry-id="${entry.id}"]`);
  if (!card) return;
  const layout = timeline.entryLayout(entry);
  card.style.top = `${layout.topPercent}%`;
  card.style.height = `${layout.heightPercent}%`;
  card.classList.toggle(
    "is-compact",
    entry.endMinute - entry.startMinute <= 45
  );
  const time = card.querySelector(".schedule-card-time");
  if (time) {
    time.textContent = `${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)}`;
  }
}

function startCardDrag(event, card) {
  const entry = state.entries.find(
    (item) => item.id === Number(card.dataset.entryId)
  );
  if (!entry) return;
  const column = card.closest(".room-column");
  const resize = event.target.closest("[data-resize]")?.dataset.resize;
  state.drag = {
    id: entry.id,
    mode: resize ? `resize-${resize}` : "move",
    startY: event.clientY,
    startMinute: timeline.pointerMinute(
      event.clientY,
      column.getBoundingClientRect()
    ),
    columnRect: column.getBoundingClientRect(),
    original: { ...entry, hostNames: [...(entry.hostNames || [])] },
    moved: false,
  };
  card.classList.add("is-dragging");
  event.preventDefault();
}

function startColumnSelection(event, column) {
  const startMinute = timeline.pointerMinute(
    event.clientY,
    column.getBoundingClientRect()
  );
  state.creation = {
    roomName: column.dataset.room,
    startY: event.clientY,
    startMinute,
    currentMinute: startMinute,
    columnRect: column.getBoundingClientRect(),
    moved: false,
  };
  const draft = document.createElement("div");
  draft.className = "timeline-selection timeline-selection-vertical";
  draft.id = "timelineSelection";
  column.append(draft);
  updateSelectionVisual();
  event.preventDefault();
}

function updateSelectionVisual() {
  const selection = state.creation;
  const element = $("timelineSelection");
  if (!selection || !element) return;
  const start = Math.min(selection.startMinute, selection.currentMinute);
  const rawEnd = Math.max(selection.startMinute, selection.currentMinute);
  const end = Math.min(1440, Math.max(start + 30, rawEnd));
  element.style.top = `${(start / 1440) * 100}%`;
  element.style.height = `${((end - start) / 1440) * 100}%`;
  element.textContent = `${minuteToTime(start)}–${minuteToTime(end)}`;
}

function handlePointerMove(event) {
  if (state.drag) {
    const drag = state.drag;
    const current = timeline.pointerMinute(event.clientY, drag.columnRect);
    const delta = current - drag.startMinute;
    drag.moved ||= Math.abs(event.clientY - drag.startY) > 4;
    const index = state.entries.findIndex((entry) => entry.id === drag.id);
    if (index < 0) return;
    const next =
      drag.mode === "move"
        ? timeline.moveEntry(drag.original, delta)
        : timeline.resizeEntry(
            drag.original,
            drag.mode === "resize-start" ? "start" : "end",
            current
          );
    state.entries[index] = next;
    updateCardVisual(next);
    return;
  }

  if (state.creation) {
    state.creation.currentMinute = timeline.pointerMinute(
      event.clientY,
      state.creation.columnRect
    );
    state.creation.moved ||=
      Math.abs(event.clientY - state.creation.startY) > 4;
    updateSelectionVisual();
  }
}

async function finishCardDrag() {
  const drag = state.drag;
  if (!drag) return;
  state.drag = null;
  const entry = state.entries.find((item) => item.id === drag.id);
  document
    .querySelector(`[data-entry-id="${drag.id}"]`)
    ?.classList.remove("is-dragging");
  if (!drag.moved) {
    openEntryEditor(entry);
    return;
  }
  try {
    await api(`/api/schedules/${entry.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entryPayload(entry)),
    });
    setFeedback("时间已更新", "success");
  } catch (error) {
    const index = state.entries.findIndex((item) => item.id === drag.id);
    if (index >= 0) state.entries[index] = drag.original;
    renderColumns();
    setFeedback(`${error.message}，已恢复原时间`, "error");
  }
}

async function finishColumnSelection() {
  const selection = state.creation;
  if (!selection) return;
  state.creation = null;
  $("timelineSelection")?.remove();
  const start = Math.min(selection.startMinute, selection.currentMinute);
  const end = selection.moved
    ? Math.max(start + 30, Math.max(selection.startMinute, selection.currentMinute))
    : Math.min(1440, start + 60);
  createDraftAt(selection.roomName, start, Math.min(end, 1440));
}

async function handlePointerUp() {
  if (state.drag) {
    await finishCardDrag();
  } else if (state.creation) {
    await finishColumnSelection();
  }
}

function renderImportMessages(result) {
  const messages = [
    ...(result.errors || []).map(
      (message) => `<div class="import-error">${escapeHtml(message)}</div>`
    ),
    ...(result.warnings || []).map(
      (message) => `<div class="import-warning">${escapeHtml(message)}</div>`
    ),
  ];
  $("importMessages").innerHTML = messages.join("");
}

function importRoomOptions(selectedName) {
  const matched = state.rooms.some((room) => room.name === selectedName);
  return [
    matched
      ? ""
      : `<option value="" selected>请选择（识别到：${escapeHtml(selectedName || "未知")}）</option>`,
    ...state.rooms.map(
      (room) =>
        `<option value="${escapeHtml(room.name)}"${room.name === selectedName ? " selected" : ""}>${escapeHtml(room.name)}</option>`
    ),
  ].join("");
}

function importHostOptions(selectedNames = []) {
  const selected = new Set(selectedNames);
  const known = new Set(state.streamers.map((streamer) => streamer.name));
  return orderedStreamers(selectedNames)
    .filter((streamer) => streamer.isActive || selected.has(streamer.name))
    .map((streamer) => {
      const unknown = !known.has(streamer.name);
      return `
        <label>
          <input
            type="checkbox"
            value="${escapeHtml(streamer.name)}"
            ${selected.has(streamer.name) ? "checked" : ""}
            ${unknown ? 'data-unknown="true"' : ""}
          />
          <span>${escapeHtml(streamer.name)}${unknown ? "（未录入）" : ""}</span>
        </label>
      `;
    })
    .join("");
}

function updateImportHostLabel(picker) {
  const names = [
    ...picker.querySelectorAll('input[type="checkbox"]:checked'),
  ].map((input) => input.value);
  picker.querySelector("summary span").textContent = names.length
    ? names.join(" → ")
    : "选择主播";
}

function syncImportConfirmState() {
  const hasGroups = document.querySelectorAll(".preview-group").length > 0;
  const hasMissingRoom = [...document.querySelectorAll(
    '.preview-group select[data-field="roomName"]'
  )].some((select) => !select.value);
  const hasUnknownHost = [...document.querySelectorAll(
    '.preview-group [data-field="hosts"] input[data-unknown="true"]:checked'
  )].some(Boolean);
  $("confirmImportButton").disabled =
    state.previewHasErrors || !hasGroups || hasMissingRoom || hasUnknownHost;
}

function renderPreview(result) {
  state.previewGroups = result.groups || [];
  state.previewHasErrors = (result.errors || []).length > 0;
  renderImportMessages(result);
  $("importPreview").innerHTML = state.previewGroups.length
    ? state.previewGroups
        .map(
          (group, groupIndex) => `
            <section class="preview-group" data-group="${groupIndex}">
              <div class="preview-group-heading">
                <label>
                  <span>日期</span>
                  <input data-field="scheduleDate" type="date" value="${escapeHtml(group.scheduleDate)}" />
                </label>
                <label>
                  <span>直播间</span>
                  <select data-field="roomName" required>
                    ${importRoomOptions(group.roomName)}
                  </select>
                </label>
                <span>${group.entries.length} 个合并时段</span>
              </div>
              <div class="preview-table-wrap">
                <table class="preview-table">
                  <thead>
                    <tr>
                      <th>开始</th><th>结束</th><th>主播</th>
                      <th>账号</th><th>运营</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${group.entries
                      .map(
                        (entry, rowIndex) => `
                          <tr data-row="${rowIndex}">
                            <td><input data-field="start" value="${minuteToTime(entry.startMinute)}" /></td>
                            <td><input data-field="end" value="${minuteToTime(entry.endMinute)}" /></td>
                            <td>
                              <details class="preview-host-picker" data-field="hosts">
                                <summary>
                                  <span>${escapeHtml((entry.hostNames || []).join(" → ") || "选择主播")}</span>
                                  <span aria-hidden="true">⌄</span>
                                </summary>
                                <div class="preview-host-options">
                                  ${importHostOptions(entry.hostNames || [])}
                                </div>
                              </details>
                            </td>
                            <td><input data-field="accountName" value="${escapeHtml(entry.accountName || "")}" /></td>
                            <td><input data-field="operatorName" value="${escapeHtml(entry.operatorName || "")}" /></td>
                          </tr>
                        `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
              <p>确认导入后，将替换该日期、该直播间的现有排班。</p>
            </section>
          `
        )
        .join("")
    : '<div class="empty-state">未解析到可导入的排班</div>';
  syncImportConfirmState();
}

async function previewPaste() {
  try {
    renderPreview(
      await api("/api/schedules/preview-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: $("schedulePaste").value }),
      })
    );
  } catch (error) {
    renderPreview({ groups: [], errors: [error.message], warnings: [] });
  }
}

async function previewFile() {
  const file = $("scheduleFile").files[0];
  if (!file) {
    renderPreview({ groups: [], errors: ["请选择排班文件"], warnings: [] });
    return;
  }
  const formData = new FormData();
  formData.append("file", file);
  try {
    renderPreview(
      await api("/api/schedules/preview-file", {
        method: "POST",
        body: formData,
      })
    );
  } catch (error) {
    renderPreview({ groups: [], errors: [error.message], warnings: [] });
  }
}

function collectPreviewGroups() {
  return [...document.querySelectorAll(".preview-group")].map((section) => ({
    scheduleDate: section.querySelector('[data-field="scheduleDate"]').value,
    roomName: section.querySelector('[data-field="roomName"]').value,
    entries: [...section.querySelectorAll("tbody tr")].map((row) => ({
      startMinute: timeToMinute(
        row.querySelector('[data-field="start"]').value
      ),
      endMinute: timeToMinute(row.querySelector('[data-field="end"]').value),
      hostNames: [
        ...row.querySelectorAll(
          '[data-field="hosts"] input[type="checkbox"]:checked'
        ),
      ].map((input) => input.value),
      accountName: row.querySelector('[data-field="accountName"]').value,
      operatorName: row.querySelector('[data-field="operatorName"]').value,
      notes: "",
    })),
  }));
}

async function confirmImport() {
  try {
    const groups = collectPreviewGroups();
    const result = await api("/api/schedules/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groups }),
    });
    $("importDialog").close();
    $("scheduleDate").value = groups[0].scheduleDate;
    state.initialScrollDone = false;
    await loadSchedule();
    setFeedback(
      `已导入 ${result.reduce((sum, group) => sum + group.count, 0)} 个班次`,
      "success"
    );
  } catch (error) {
    $("importMessages").innerHTML = `<div class="import-error">${escapeHtml(error.message)}</div>`;
  }
}

function changeDay(offset) {
  $("scheduleDate").value = addDays($("scheduleDate").value, offset);
  state.initialScrollDone = false;
  loadSchedule();
}

renderTimeAxis();
$("scheduleDate").value = shanghaiDate();
$("scheduleDate").addEventListener("change", () => {
  state.initialScrollDone = false;
  loadSchedule();
});
$("previousDayButton").addEventListener("click", () => changeDay(-1));
$("nextDayButton").addEventListener("click", () => changeDay(1));
$("todayButton").addEventListener("click", () => {
  $("scheduleDate").value = shanghaiDate();
  state.initialScrollDone = false;
  loadSchedule();
});
$("addEntryButton").addEventListener("click", () => {
  const start =
    $("scheduleDate").value === shanghaiDate()
      ? timeline.snapMinute(shanghaiMinute())
      : 540;
  createDraftAt(state.rooms[0]?.name || "", Math.min(start, 1380));
});
$("copyPreviousDayButton").addEventListener("click", copyPreviousDay);
$("streamerManagerButton").addEventListener("click", openStreamerManager);
$("roomHeaders").addEventListener("click", (event) => {
  const rename = event.target.closest('[data-action="rename-room"]');
  if (rename) startRoomRename(Number(rename.dataset.slot));
  const cancel = event.target.closest('[data-action="cancel-rename"]');
  if (cancel) cancelRoomRename(cancel.closest("form"));
});
$("roomHeaders").addEventListener("submit", (event) => {
  event.preventDefault();
  renameRoom(event.target);
});
$("roomColumns").addEventListener("pointerdown", (event) => {
  if (event.target.closest("button[data-action]")) return;
  const card = event.target.closest(".schedule-card");
  if (card) {
    startCardDrag(event, card);
    return;
  }
  const column = event.target.closest(".room-column");
  if (column) startColumnSelection(event, column);
});
$("roomColumns").addEventListener("click", (event) => {
  const action = event.target.closest("button[data-action]");
  if (!action) return;
  const entry = state.entries.find(
    (item) => item.id === Number(action.dataset.id)
  );
  if (action.dataset.action === "delete") deleteEntry(entry);
});
$("roomColumns").addEventListener("keydown", (event) => {
  const card = event.target.closest(".schedule-card");
  if (card && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openEntryEditor(
      state.entries.find((entry) => entry.id === Number(card.dataset.entryId))
    );
  }
});
window.addEventListener("pointermove", handlePointerMove);
window.addEventListener("pointerup", handlePointerUp);
$("entryForm").addEventListener("submit", saveEntry);
$("entryHosts").addEventListener("change", updateHostPickerLabel);
$("closeEditorButton").addEventListener("click", closeEditor);
$("editorScrim").addEventListener("click", closeEditor);
$("deleteEntryButton").addEventListener("click", () => {
  const entry = state.entries.find(
    (item) => item.id === Number($("entryId").value)
  );
  deleteEntry(entry);
});
$("importButton").addEventListener("click", () => {
  renderPreview({ groups: [], errors: [], warnings: [] });
  $("importDialog").showModal();
});
document.querySelectorAll(".import-close").forEach((button) => {
  button.addEventListener("click", () => $("importDialog").close());
});
$("previewPasteButton").addEventListener("click", previewPaste);
$("previewFileButton").addEventListener("click", previewFile);
$("confirmImportButton").addEventListener("click", confirmImport);
$("importPreview").addEventListener("change", (event) => {
  const picker = event.target.closest('[data-field="hosts"]');
  if (picker) updateImportHostLabel(picker);
  syncImportConfirmState();
});
$("streamerForm").addEventListener("submit", createStreamer);
$("streamerList").addEventListener("submit", (event) => {
  event.preventDefault();
  updateStreamer(event.target);
});
$("streamerList").addEventListener("click", (event) => {
  const button = event.target.closest('[data-action="delete-streamer"]');
  if (button) deleteStreamer(button.closest(".streamer-row"));
});
$("streamerList").addEventListener("change", (event) => {
  if (event.target.name === "isActive") {
    const label = event.target.closest(".streamer-status").querySelector("span");
    label.textContent = event.target.checked ? "已启用" : "已停用";
  }
});
document.querySelectorAll(".streamer-close").forEach((button) => {
  button.addEventListener("click", () => $("streamerDialog").close());
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const openRename = document.querySelector(".room-rename-form:not([hidden])");
    if (openRename) cancelRoomRename(openRename);
    closeEditor();
  }
});

loadSchedule();
