const $ = (id) => document.getElementById(id);
const timeline = window.ScheduleTimeline;

const state = {
  rooms: [],
  streamers: [],
  entries: [],
  activeRoom: "",
  weekStart: "",
  previewGroups: [],
  previewHasErrors: false,
  interaction: null,
  suppressClickUntil: 0,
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

function addDays(dateText, days) {
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayDifference(dateText, baseDateText) {
  const date = new Date(`${dateText}T12:00:00Z`);
  const baseDate = new Date(`${baseDateText}T12:00:00Z`);
  return Math.round((date - baseDate) / 86_400_000);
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

function mondayOf(dateText) {
  const date = new Date(`${dateText}T12:00:00Z`);
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - weekday + 1);
  return date.toISOString().slice(0, 10);
}

function minuteToClock(value) {
  const minute = Number(value);
  if (minute === 1440) return "24:00";
  const local = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(local / 60)).padStart(2, "0")}:${String(local % 60).padStart(2, "0")}`;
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

function formatEntryRange(entry) {
  const end = entry.endMinute > 1440
    ? `次日 ${minuteToClock(entry.endMinute)}`
    : minuteToClock(entry.endMinute);
  return `${minuteToClock(entry.startMinute)}–${end}`;
}

function endInputValue(entry) {
  return entry.endMinute > 1440
    ? minuteToClock(entry.endMinute)
    : minuteToClock(entry.endMinute);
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
    }, 2600);
  }
}

function renderWeekLabel() {
  const end = addDays(state.weekStart, 6);
  const format = (value) =>
    new Intl.DateTimeFormat("zh-CN", {
      month: "numeric",
      day: "numeric",
    }).format(new Date(`${value}T12:00:00`));
  $("weekLabel").textContent = `${format(state.weekStart)}–${format(end)}`;
  $("weekDate").value = state.weekStart;
}

function renderTimeAxis() {
  $("timeAxis").innerHTML = Array.from({ length: 49 }, (_, index) => `
    <div
      class="time-tick ${index % 2 === 0 ? "is-hour" : "is-half-hour"}"
      style="top:${(index / 48) * 100}%"
    >
      <span>${minuteToClock(index * 30)}</span>
    </div>
  `).join("");
}

function renderWeekHeaders() {
  const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const today = shanghaiDate();
  $("weekHeaders").innerHTML = weekdays
    .map((weekday, index) => {
      const date = addDays(state.weekStart, index);
      return `
        <div class="week-header${date === today ? " is-today" : ""}">
          <strong>${weekday}</strong>
          <span>${date.slice(5).replace("-", "/")}</span>
        </div>
      `;
    })
    .join("");
}

function renderRoomTabs() {
  $("roomTabs").innerHTML = state.rooms
    .map(
      (room) => `
        <button
          class="room-tab${room.name === state.activeRoom ? " is-active" : ""}"
          type="button"
          role="tab"
          aria-selected="${room.name === state.activeRoom}"
          data-room-name="${escapeHtml(room.name)}"
        >${escapeHtml(room.name)}</button>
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
  const byName = new Map(
    state.streamers.map((streamer) => [streamer.name, streamer])
  );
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

function selectedHostNames() {
  return [...$("entryHosts").querySelectorAll('input[type="checkbox"]:checked')]
    .map((input) => input.value);
}

function updateHostPickerLabel() {
  const names = selectedHostNames();
  $("entryHostsLabel").textContent = names.length
    ? names.join(" → ")
    : "选择主播";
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

function cardTone(entry) {
  const seed = entry.hostNames?.[0] || String(entry.id || "");
  const index = [...seed].reduce(
    (sum, character) => sum + character.codePointAt(0),
    0
  ) % 4;
  return index ? ` tone-${index}` : "";
}

function renderCard(segment) {
  const entry = state.entries.find((item) => item.id === segment.id) || segment;
  const layout = timeline.entryLayout(segment);
  const duration = segment.endMinute - segment.startMinute;
  const isDragging =
    state.interaction?.entryId === entry.id && state.interaction.moved;
  const hosts = entry.hostNames?.length
    ? entry.hostNames.join(" → ")
    : "待安排主播";
  const timeLabel = segment.continuation
    ? `接上日 · 至 ${minuteToClock(entry.endMinute)}`
    : formatEntryRange(entry);
  return `
    <article
      class="schedule-card schedule-card-vertical weekly-schedule-card${cardTone(entry)}${segment.continuation ? " is-continuation" : ""}${duration <= 60 ? " is-compact" : ""}${isDragging ? " is-dragging" : ""}"
      data-entry-id="${entry.id}"
      data-segment-offset="${segment.segmentOffset}"
      tabindex="0"
      style="top:${layout.topPercent}%;height:${layout.heightPercent}%"
      aria-label="${escapeHtml(`${timeLabel}，${hosts}`)}"
    >
      ${segment.isFirstSegment ? '<button class="resize-handle resize-start" type="button" data-resize="start" aria-label="调整开始时间"></button>' : ""}
      <div class="schedule-card-content">
        <span class="schedule-card-time">${escapeHtml(timeLabel)}</span>
        <strong>${escapeHtml(hosts)}</strong>
      </div>
      <div class="schedule-card-actions">
        <button type="button" data-action="delete" data-id="${entry.id}">删除</button>
      </div>
      ${segment.isLastSegment ? '<button class="resize-handle resize-end" type="button" data-resize="end" aria-label="调整结束时间"></button>' : ""}
    </article>
  `;
}

function renderDayColumns() {
  const segments = state.entries.flatMap((entry) =>
    timeline.splitEntryForWeek(entry, state.weekStart)
  );
  const today = shanghaiDate();
  $("dayColumns").innerHTML = Array.from({ length: 7 }, (_, dayIndex) => {
    const date = addDays(state.weekStart, dayIndex);
    const cards = segments
      .filter((segment) => segment.dayIndex === dayIndex)
      .map(renderCard)
      .join("");
    return `
      <div
        class="day-column${date === today ? " is-today" : ""}"
        data-date="${date}"
        aria-label="${date} 排班"
      >${cards}</div>
    `;
  }).join("");

  const totalMinutes = state.entries.reduce(
    (sum, entry) => sum + entry.endMinute - entry.startMinute,
    0
  );
  const hostCount = new Set(
    state.entries.flatMap((entry) => entry.hostNames || [])
  ).size;
  $("scheduleSummary").textContent =
    `${state.activeRoom || "未选择直播间"} · ${state.entries.length} 个班次 · ` +
    `${hostCount} 位主播 · 共 ${Math.round((totalMinutes / 60) * 10) / 10} 小时`;
}

function renderSchedule() {
  renderWeekLabel();
  renderRoomTabs();
  renderWeekHeaders();
  renderRoomOptions(state.activeRoom);
  renderDayColumns();
}

async function loadWeek({ reloadCatalog = false } = {}) {
  setFeedback("正在读取本周排班…");
  closeEditor();
  try {
    if (reloadCatalog || !state.rooms.length) {
      const [rooms, streamers] = await Promise.all([
        api("/api/schedules/rooms"),
        api("/api/schedules/streamers"),
      ]);
      state.rooms = rooms;
      state.streamers = streamers;
      if (!state.rooms.some((room) => room.name === state.activeRoom)) {
        state.activeRoom = state.rooms[0]?.name || "";
      }
    }
    state.entries = state.activeRoom
      ? await api(
          `/api/schedules/week?start=${encodeURIComponent(state.weekStart)}&room=${encodeURIComponent(state.activeRoom)}`
        )
      : [];
    renderSchedule();
    setFeedback("");
  } catch (error) {
    setFeedback(error.message, "error");
    $("dayColumns").innerHTML = `
      <div class="timeline-empty is-error">
        <strong>本周排班读取失败</strong>
        <span>${escapeHtml(error.message)}，请稍后重试。</span>
      </div>
    `;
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
  $("entryEditorTitle").textContent = isExisting ? "编辑班次" : "新增班次";
  $("entryId").value = entry?.id || "";
  $("entryDate").value = entry?.scheduleDate || state.weekStart;
  renderRoomOptions(entry?.roomName || state.activeRoom);
  $("entryStart").value = minuteToClock(entry?.startMinute ?? 540);
  $("entryEnd").value = endInputValue(entry || { endMinute: 600 });
  renderHostPicker(entry?.hostNames || []);
  $("entryAccount").value = entry?.accountName || "";
  $("entryOperator").value = entry?.operatorName || "";
  $("entryNotes").value = entry?.notes || "";
  $("deleteEntryButton").hidden = !isExisting;
  showEditor();
  setTimeout(() => $("entryStart").focus(), 120);
}

function createDraftAt(scheduleDate, startMinute, endMinute = null) {
  const start = Math.min(timeline.snapMinute(startMinute), 1410);
  openEntryEditor({
    scheduleDate,
    roomName: state.activeRoom,
    startMinute: start,
    endMinute: endMinute ?? Math.min(1440, start + 60),
    hostNames: [],
    accountName: "",
    operatorName: "",
    notes: "",
  });
}

function editorPayload() {
  const startMinute = timeToMinute($("entryStart").value);
  let endMinute = timeToMinute($("entryEnd").value);
  if (endMinute <= startMinute) endMinute += 1440;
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
  const submit = event.submitter;
  try {
    submit.disabled = true;
    submit.textContent = "保存中…";
    const saved = await api(id ? `/api/schedules/${id}` : "/api/schedules", {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editorPayload()),
    });
    closeEditor();
    state.weekStart = mondayOf(saved.scheduleDate);
    state.activeRoom = saved.roomName;
    await loadWeek();
    setFeedback(id ? "班次已更新" : "班次已创建", "success");
  } catch (error) {
    $("entryError").textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.textContent = "保存";
  }
}

async function deleteEntry(entry) {
  if (
    !entry ||
    !window.confirm(`删除 ${entry.roomName} ${entry.scheduleDate} ${formatEntryRange(entry)} 的班次？`)
  ) {
    return;
  }
  try {
    await api(`/api/schedules/${entry.id}`, { method: "DELETE" });
    closeEditor();
    await loadWeek();
    setFeedback("班次已删除", "success");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

function pointerMinute(event, column) {
  return timeline.pointerMinute(
    event.clientY,
    column.getBoundingClientRect()
  );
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

function cloneEntry(entry) {
  return {
    ...entry,
    hostNames: [...(entry.hostNames || [])],
  };
}

function dayColumnAt(clientX) {
  const columns = [...document.querySelectorAll(".day-column")];
  return (
    columns.find((column) => {
      const rect = column.getBoundingClientRect();
      return clientX >= rect.left && clientX <= rect.right;
    }) || null
  );
}

function clearInteractionClasses() {
  document.body.classList.remove("is-schedule-interacting");
  document
    .querySelectorAll(".weekly-schedule-card.is-dragging")
    .forEach((card) => card.classList.remove("is-dragging"));
  document
    .querySelectorAll(".day-column.is-interaction-target")
    .forEach((column) => column.classList.remove("is-interaction-target"));
}

function markInteractionTarget(dateText) {
  document
    .querySelector(`[data-date="${dateText}"]`)
    ?.classList.add("is-interaction-target");
}

function startCardInteraction(event, card) {
  if (event.button !== 0) return;
  const entry = state.entries.find(
    (item) => item.id === Number(card.dataset.entryId)
  );
  const column = card.closest(".day-column");
  if (!entry || !column) return;
  const resizeEdge = event.target.closest("[data-resize]")?.dataset.resize;
  const segmentOffset = Number(card.dataset.segmentOffset || 0);
  state.interaction = {
    type: resizeEdge ? `resize-${resizeEdge}` : "move",
    entryId: entry.id,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    anchorMinute: pointerMinute(event, column) + segmentOffset * 1440,
    segmentOffset,
    sourceDate: column.dataset.date,
    original: cloneEntry(entry),
    moved: false,
  };
  card.classList.add("is-dragging");
  document.body.classList.add("is-schedule-interacting");
  event.preventDefault();
}

function startColumnSelection(event, column) {
  if (event.button !== 0) return;
  const minute = pointerMinute(event, column);
  const selection = document.createElement("div");
  selection.id = "timelineSelection";
  selection.className = "timeline-selection timeline-selection-vertical";
  column.append(selection);
  state.interaction = {
    type: "create",
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scheduleDate: column.dataset.date,
    column,
    startMinute: minute,
    currentMinute: minute,
    moved: false,
  };
  document.body.classList.add("is-schedule-interacting");
  updateSelectionVisual();
  event.preventDefault();
}

function updateSelectionVisual() {
  const interaction = state.interaction;
  const selection = $("timelineSelection");
  if (!selection || interaction?.type !== "create") return;
  const start = Math.min(interaction.startMinute, interaction.currentMinute);
  const end = Math.max(
    start + 30,
    Math.max(interaction.startMinute, interaction.currentMinute)
  );
  selection.style.top = `${(start / 1440) * 100}%`;
  selection.style.height = `${((Math.min(1440, end) - start) / 1440) * 100}%`;
  selection.textContent = `${minuteToClock(start)}–${minuteToClock(Math.min(1440, end))}`;
}

function updateEntryDuringInteraction(event, interaction) {
  const index = state.entries.findIndex(
    (entry) => entry.id === interaction.entryId
  );
  if (index < 0) return;
  const targetColumn =
    dayColumnAt(event.clientX) ||
    document.querySelector(`[data-date="${interaction.sourceDate}"]`);
  if (!targetColumn) return;
  const localMinute = pointerMinute(event, targetColumn);
  let next;

  if (interaction.type === "move") {
    const currentMinute = localMinute + interaction.segmentOffset * 1440;
    next = timeline.moveEntryInWeek(
      interaction.original,
      currentMinute - interaction.anchorMinute
    );
    next.scheduleDate = addDays(
      targetColumn.dataset.date,
      -interaction.segmentOffset
    );
  } else if (interaction.type === "resize-start") {
    next = timeline.resizeEntryInWeek(
      interaction.original,
      "start",
      localMinute
    );
  } else {
    const endDayOffset = dayDifference(
      targetColumn.dataset.date,
      interaction.original.scheduleDate
    );
    next = timeline.resizeEntryInWeek(
      interaction.original,
      "end",
      endDayOffset * 1440 + localMinute
    );
  }

  state.entries[index] = next;
  renderDayColumns();
  markInteractionTarget(targetColumn.dataset.date);
}

function handlePointerMove(event) {
  const interaction = state.interaction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  interaction.moved ||= Math.hypot(
    event.clientX - interaction.startX,
    event.clientY - interaction.startY
  ) > 4;
  if (!interaction.moved) return;

  if (interaction.type === "create") {
    interaction.currentMinute = pointerMinute(event, interaction.column);
    updateSelectionVisual();
  } else {
    updateEntryDuringInteraction(event, interaction);
  }
  event.preventDefault();
}

async function finishPointerInteraction(event, { cancelled = false } = {}) {
  const interaction = state.interaction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  state.interaction = null;
  state.suppressClickUntil = Date.now() + 350;
  $("timelineSelection")?.remove();
  clearInteractionClasses();

  if (interaction.type === "create") {
    if (cancelled) return;
    const start = Math.min(
      interaction.startMinute,
      interaction.currentMinute
    );
    const end = interaction.moved
      ? Math.max(
          start + 30,
          Math.max(interaction.startMinute, interaction.currentMinute)
        )
      : start + 60;
    createDraftAt(
      interaction.scheduleDate,
      start,
      Math.min(1440, end)
    );
    return;
  }

  const index = state.entries.findIndex(
    (entry) => entry.id === interaction.entryId
  );
  if (index < 0) return;
  if (cancelled) {
    state.entries[index] = interaction.original;
    renderDayColumns();
    return;
  }
  if (!interaction.moved) {
    openEntryEditor(state.entries[index]);
    return;
  }

  try {
    const saved = await api(`/api/schedules/${interaction.entryId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entryPayload(state.entries[index])),
    });
    state.entries[index] = saved;
    renderDayColumns();
    setFeedback("班次时间已更新", "success");
  } catch (error) {
    state.entries[index] = interaction.original;
    renderDayColumns();
    setFeedback(`${error.message}，已恢复原时间`, "error");
  }
}

function changeWeek(days) {
  state.weekStart = addDays(state.weekStart, days);
  loadWeek();
}

function startRoomRename() {
  const room = state.rooms.find((item) => item.name === state.activeRoom);
  if (!room) return;
  $("activeRoomName").value = room.name;
  $("roomRenameForm").hidden = false;
  $("renameRoomButton").hidden = true;
  $("activeRoomName").focus();
  $("activeRoomName").select();
}

function cancelRoomRename() {
  $("roomRenameForm").hidden = true;
  $("renameRoomButton").hidden = false;
}

async function renameActiveRoom(event) {
  event.preventDefault();
  const room = state.rooms.find((item) => item.name === state.activeRoom);
  if (!room) return;
  try {
    const updated = await api(`/api/schedules/rooms/${room.slotIndex}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: $("activeRoomName").value }),
    });
    state.activeRoom = updated.name;
    cancelRoomRename();
    await loadWeek({ reloadCatalog: true });
    setFeedback(`直播间已改名为“${updated.name}”`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

async function copyPreviousWeek() {
  const sourceStart = addDays(state.weekStart, -7);
  if (
    state.entries.length &&
    !window.confirm("当前周已有排班，复制上周会整体替换所有直播间的本周排班。是否继续？")
  ) {
    return;
  }
  const button = $("copyPreviousWeekButton");
  try {
    button.disabled = true;
    button.textContent = "复制中…";
    const result = await api("/api/schedules/copy-week", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceStart,
        targetStart: state.weekStart,
      }),
    });
    await loadWeek();
    setFeedback(`已复制上周 ${result.count} 个班次，可继续微调`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "复制上周";
  }
}

function renderImportMessages(result) {
  $("importMessages").innerHTML = [
    ...(result.errors || []).map(
      (message) => `<div class="import-error">${escapeHtml(message)}</div>`
    ),
    ...(result.warnings || []).map(
      (message) => `<div class="import-warning">${escapeHtml(message)}</div>`
    ),
  ].join("");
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
  const missingRoom = [...document.querySelectorAll(
    '.preview-group select[data-field="roomName"]'
  )].some((select) => !select.value);
  const unknownHost = [...document.querySelectorAll(
    '.preview-group [data-field="hosts"] input[data-unknown="true"]:checked'
  )].some(Boolean);
  $("confirmImportButton").disabled =
    state.previewHasErrors || !hasGroups || missingRoom || unknownHost;
}

function renderPreview(result) {
  state.previewGroups = result.groups || [];
  state.previewHasErrors = (result.errors || []).length > 0;
  renderImportMessages(result);
  $("importPreview").innerHTML = state.previewGroups.length
    ? state.previewGroups
        .map(
          (group) => `
            <section class="preview-group">
              <div class="preview-group-heading">
                <label>
                  <span>日期</span>
                  <input data-field="scheduleDate" type="date" value="${escapeHtml(group.scheduleDate)}" />
                </label>
                <label>
                  <span>直播间</span>
                  <select data-field="roomName" required>${importRoomOptions(group.roomName)}</select>
                </label>
                <span>${group.entries.length} 个合并时段</span>
              </div>
              <div class="preview-table-wrap">
                <table class="preview-table">
                  <thead>
                    <tr><th>开始</th><th>结束</th><th>主播</th><th>账号</th><th>运营</th></tr>
                  </thead>
                  <tbody>
                    ${group.entries
                      .map(
                        (entry) => `
                          <tr>
                            <td><input data-field="start" value="${minuteToClock(entry.startMinute)}" /></td>
                            <td><input data-field="end" value="${minuteToClock(entry.endMinute)}" /></td>
                            <td>
                              <details class="preview-host-picker" data-field="hosts">
                                <summary>
                                  <span>${escapeHtml((entry.hostNames || []).join(" → ") || "选择主播")}</span>
                                  <span aria-hidden="true">⌄</span>
                                </summary>
                                <div class="preview-host-options">${importHostOptions(entry.hostNames || [])}</div>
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
              <p>确认后替换该日期、该直播间的现有排班。</p>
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
    entries: [...section.querySelectorAll("tbody tr")].map((row) => {
      const startMinute = timeToMinute(
        row.querySelector('[data-field="start"]').value
      );
      let endMinute = timeToMinute(
        row.querySelector('[data-field="end"]').value
      );
      if (endMinute <= startMinute) endMinute += 1440;
      return {
        startMinute,
        endMinute,
        hostNames: [
          ...row.querySelectorAll(
            '[data-field="hosts"] input[type="checkbox"]:checked'
          ),
        ].map((input) => input.value),
        accountName: row.querySelector('[data-field="accountName"]').value,
        operatorName: row.querySelector('[data-field="operatorName"]').value,
        notes: "",
      };
    }),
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
    state.weekStart = mondayOf(groups[0].scheduleDate);
    state.activeRoom = groups[0].roomName;
    await loadWeek();
    setFeedback(
      `已导入 ${result.reduce((sum, group) => sum + group.count, 0)} 个班次`,
      "success"
    );
  } catch (error) {
    $("importMessages").innerHTML = `<div class="import-error">${escapeHtml(error.message)}</div>`;
  }
}

renderTimeAxis();
state.weekStart = mondayOf(shanghaiDate());
$("weekDate").value = state.weekStart;
$("weekDate").addEventListener("change", () => {
  state.weekStart = mondayOf($("weekDate").value);
  loadWeek();
});
$("previousWeekButton").addEventListener("click", () => changeWeek(-7));
$("nextWeekButton").addEventListener("click", () => changeWeek(7));
$("currentWeekButton").addEventListener("click", () => {
  state.weekStart = mondayOf(shanghaiDate());
  loadWeek();
});
$("roomTabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-room-name]");
  if (!tab || tab.dataset.roomName === state.activeRoom) return;
  state.activeRoom = tab.dataset.roomName;
  cancelRoomRename();
  loadWeek();
});
$("renameRoomButton").addEventListener("click", startRoomRename);
$("cancelRoomRenameButton").addEventListener("click", cancelRoomRename);
$("roomRenameForm").addEventListener("submit", renameActiveRoom);
$("addEntryButton").addEventListener("click", () => {
  createDraftAt(
    state.weekStart,
    state.weekStart === shanghaiDate()
      ? timeline.snapMinute(shanghaiMinute())
      : 540
  );
});
$("copyPreviousWeekButton").addEventListener("click", copyPreviousWeek);
$("dayColumns").addEventListener("pointerdown", (event) => {
  if (event.target.closest("button[data-action]")) return;
  const card = event.target.closest(".schedule-card");
  if (card) {
    startCardInteraction(event, card);
    return;
  }
  const column = event.target.closest(".day-column");
  if (column) startColumnSelection(event, column);
});
$("dayColumns").addEventListener("click", (event) => {
  const action = event.target.closest("button[data-action]");
  const card = event.target.closest(".schedule-card");
  const id = Number(action?.dataset.id || card?.dataset.entryId);
  const entry = state.entries.find((item) => item.id === id);
  if (action?.dataset.action === "delete") {
    event.stopPropagation();
    deleteEntry(entry);
  } else if (card && Date.now() > state.suppressClickUntil) {
    openEntryEditor(entry);
  }
});
$("dayColumns").addEventListener("keydown", (event) => {
  const card = event.target.closest(".schedule-card");
  if (card && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openEntryEditor(
      state.entries.find((entry) => entry.id === Number(card.dataset.entryId))
    );
  }
});
window.addEventListener("pointermove", handlePointerMove);
window.addEventListener("pointerup", (event) => {
  void finishPointerInteraction(event);
});
window.addEventListener("pointercancel", (event) => {
  void finishPointerInteraction(event, { cancelled: true });
});
$("entryForm").addEventListener("submit", saveEntry);
$("entryHosts").addEventListener("change", updateHostPickerLabel);
$("closeEditorButton").addEventListener("click", closeEditor);
$("editorScrim").addEventListener("click", closeEditor);
$("deleteEntryButton").addEventListener("click", () => {
  deleteEntry(
    state.entries.find((entry) => entry.id === Number($("entryId").value))
  );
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
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    cancelRoomRename();
    closeEditor();
  }
});

loadWeek({ reloadCatalog: true });
