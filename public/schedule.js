const $ = (id) => document.getElementById(id);
const timeline = window.ScheduleTimeline;
const LONG_PRESS_MS = 180;
const POINTER_MOVE_THRESHOLD = 5;
const UNDO_LIMIT = 20;
const DEFAULT_DRAFT_DURATION = 120;

const state = {
  rooms: [],
  streamers: [],
  entries: [],
  activeRoom: "",
  weekStart: "",
  previewGroups: [],
  previewHasErrors: false,
  interaction: null,
  selectedIds: new Set(),
  clipboard: [],
  clipboardPasteOffset: 1,
  undoStack: [],
  isMutating: false,
  draftPreview: null,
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

function formatDuration(minutes) {
  const total = Math.max(0, Number(minutes));
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  if (!hours) return `${remainder}分钟`;
  if (!remainder) return `${hours}小时`;
  return `${hours}小时${remainder}分钟`;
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
          <div class="week-header-title">
            <strong>${weekday}</strong>
            <span>${date.slice(5).replace("-", "/")}</span>
          </div>
          <button
            class="week-header-copy"
            type="button"
            data-date="${escapeHtml(date)}"
            aria-label="复制 ${escapeHtml(weekday)} 排班"
            title="复制此列"
          >复制</button>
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

function selectedEntries() {
  return state.entries.filter((entry) => state.selectedIds.has(entry.id));
}

function updateSelectionUi() {
  document.querySelectorAll(".weekly-schedule-card").forEach((card) => {
    const selected = state.selectedIds.has(Number(card.dataset.entryId));
    card.classList.toggle("is-selected", selected);
    card.setAttribute("aria-pressed", String(selected));
  });

  const count = selectedEntries().length;
  $("selectionToolbar").hidden = count === 0;
  $("selectionCount").textContent = `已选 ${count} 个`;
  $("editSelectedButton").hidden = count !== 1;
}

function setSelection(ids) {
  state.selectedIds = new Set(ids);
  updateSelectionUi();
}

function clearSelection() {
  setSelection([]);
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
  const segmentDuration = segment.endMinute - segment.startMinute;
  const duration = formatDuration(entry.endMinute - entry.startMinute);
  const isSelected = state.selectedIds.has(entry.id);
  const isDragging =
    state.interaction?.type === "press" &&
    state.interaction.active &&
    isSelected;
  const hosts = entry.hostNames?.length
    ? entry.hostNames.join(" → ")
    : "待安排主播";
  const account = entry.accountName || "—";
  const operator = entry.operatorName || "—";
  const timeLabel = segment.continuation
    ? `接上日 · 至 ${minuteToClock(entry.endMinute)}`
    : formatEntryRange(entry);
  const description =
    `${timeLabel}，时长 ${duration}，主播 ${hosts}，` +
    `账号 ${account}，运营 ${operator}`;
  return `
    <article
      class="schedule-card schedule-card-vertical weekly-schedule-card${cardTone(entry)}${segment.continuation ? " is-continuation" : ""}${segmentDuration <= 60 ? " is-compact" : ""}${segmentDuration <= 30 ? " is-micro" : ""}${isSelected ? " is-selected" : ""}${isDragging ? " is-dragging" : ""}"
      data-entry-id="${entry.id}"
      data-segment-offset="${segment.segmentOffset}"
      tabindex="0"
      role="button"
      draggable="false"
      aria-pressed="${isSelected}"
      style="top:${layout.topPercent}%;height:${layout.heightPercent}%"
      title="${escapeHtml(description)}"
      aria-label="${escapeHtml(description)}"
    >
      <div class="schedule-card-content">
        <div class="schedule-card-heading">
          <span class="schedule-card-time">${escapeHtml(timeLabel)}</span>
          <span class="schedule-card-duration">${escapeHtml(duration)}</span>
        </div>
        <strong>${escapeHtml(hosts)}</strong>
        <span class="schedule-card-meta">账号 ${escapeHtml(account)} · 运营 ${escapeHtml(operator)}</span>
      </div>
    </article>
  `;
}

function renderDraftPreview(segment) {
  const layout = timeline.entryLayout(segment);
  const draft = state.draftPreview;
  if (!draft) return "";
  const timeLabel = segment.continuation
    ? `接上日 · 至 ${minuteToClock(draft.endMinute)}`
    : formatEntryRange(draft);
  return `
    <div
      class="schedule-create-selection schedule-draft-preview"
      style="top:${layout.topPercent}%;height:${layout.heightPercent}%"
      aria-label="未保存草稿：${escapeHtml(timeLabel)}"
    >
      ${escapeHtml(timeLabel)} · ${escapeHtml(formatDuration(draft.endMinute - draft.startMinute))}
    </div>
  `;
}

function renderDayColumns() {
  const segments = state.entries.flatMap((entry) =>
    timeline.splitEntryForWeek(entry, state.weekStart)
  );
  const draftSegments = state.draftPreview
    ? timeline.splitEntryForWeek(state.draftPreview, state.weekStart)
    : [];
  const today = shanghaiDate();
  $("dayColumns").innerHTML = Array.from({ length: 7 }, (_, dayIndex) => {
    const date = addDays(state.weekStart, dayIndex);
    const cards = segments
      .filter((segment) => segment.dayIndex === dayIndex)
      .map(renderCard)
      .join("");
    const draft = draftSegments
      .filter((segment) => segment.dayIndex === dayIndex)
      .map(renderDraftPreview)
      .join("");
    return `
      <div
        class="day-column${date === today ? " is-today" : ""}"
        data-date="${date}"
        aria-label="${date} 排班"
      >${cards}${draft}</div>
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
  updateSelectionUi();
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
    state.selectedIds = new Set(
      [...state.selectedIds].filter((id) =>
        state.entries.some((entry) => entry.id === id)
      )
    );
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
  if (state.draftPreview) {
    state.draftPreview = null;
    renderDayColumns();
  }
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
  const start = Math.min(timeline.snapMinute(startMinute), 1435);
  state.draftPreview = {
    scheduleDate,
    roomName: state.activeRoom,
    startMinute: start,
    endMinute: endMinute ?? start + DEFAULT_DRAFT_DURATION,
    hostNames: [],
    accountName: "",
    operatorName: "",
    notes: "",
  };
  renderDayColumns();
  openEntryEditor(state.draftPreview);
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

async function deleteSelectedEntries() {
  const entries = selectedEntries();
  if (
    !entries.length ||
    !window.confirm(`删除已选的 ${entries.length} 个班次？此操作不可撤回。`)
  ) {
    return;
  }

  state.isMutating = true;
  try {
    for (const entry of entries) {
      await api(`/api/schedules/${entry.id}`, { method: "DELETE" });
    }
    clearSelection();
    await loadWeek();
    setFeedback(`已删除 ${entries.length} 个班次`, "success");
  } catch (error) {
    await loadWeek();
    setFeedback(`${error.message}，已重新读取排班`, "error");
  } finally {
    state.isMutating = false;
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

function cloneEntries(entries) {
  return entries.map(cloneEntry);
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

function applyEntrySnapshots(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  state.entries = state.entries.map((entry) =>
    byId.has(entry.id) ? cloneEntry(byId.get(entry.id)) : entry
  );
}

function entryPosition(entry) {
  return (
    new Date(`${entry.scheduleDate}T12:00:00Z`).getTime() / 60_000 +
    Number(entry.startMinute)
  );
}

function movementChanged(before, after) {
  return before.some((entry, index) => {
    const next = after[index];
    return (
      entry.scheduleDate !== next.scheduleDate ||
      entry.startMinute !== next.startMinute ||
      entry.endMinute !== next.endMinute
    );
  });
}

function orderedUpdates(before, after) {
  const beforeById = new Map(before.map((entry) => [entry.id, entry]));
  const direction = after.reduce(
    (sum, entry) =>
      sum + entryPosition(entry) - entryPosition(beforeById.get(entry.id)),
    0
  );
  return [...after].sort((first, second) => {
    const delta = entryPosition(first) - entryPosition(second);
    return direction >= 0 ? -delta : delta;
  });
}

async function persistEntryUpdates(before, after) {
  const saved = [];
  try {
    for (const entry of orderedUpdates(before, after)) {
      saved.push(
        await api(`/api/schedules/${entry.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entryPayload(entry)),
        })
      );
    }
    return saved;
  } catch (error) {
    const beforeById = new Map(before.map((entry) => [entry.id, entry]));
    for (const entry of [...saved].reverse()) {
      const original = beforeById.get(entry.id);
      if (!original) continue;
      try {
        await api(`/api/schedules/${entry.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entryPayload(original)),
        });
      } catch {
        // loadWeek 会重新同步服务端最终状态。
      }
    }
    throw error;
  }
}

function pushUndo(action) {
  state.undoStack.push(action);
  if (state.undoStack.length > UNDO_LIMIT) state.undoStack.shift();
}

async function commitMovement(before, after, successMessage) {
  if (!movementChanged(before, after)) return false;
  state.isMutating = true;
  try {
    const saved = await persistEntryUpdates(before, after);
    applyEntrySnapshots(saved);
    pushUndo({
      type: "move",
      before: cloneEntries(before),
      after: cloneEntries(saved),
    });
    renderDayColumns();
    setFeedback(successMessage, "success");
    return true;
  } catch (error) {
    applyEntrySnapshots(before);
    renderDayColumns();
    setFeedback(`${error.message}，已恢复原时间`, "error");
    return false;
  } finally {
    state.isMutating = false;
  }
}

function clearInteractionClasses() {
  document.body.classList.remove("is-schedule-interacting");
  document
    .querySelectorAll(".weekly-schedule-card.is-dragging, .weekly-schedule-card.is-pressing")
    .forEach((card) => {
      card.classList.remove("is-dragging");
      card.classList.remove("is-pressing");
    });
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
  if (event.button !== 0 || state.isMutating) return;
  const entry = state.entries.find(
    (item) => item.id === Number(card.dataset.entryId)
  );
  const column = card.closest(".day-column");
  if (!entry || !column) return;
  if (!state.selectedIds.has(entry.id)) setSelection([entry.id]);
  const segmentOffset = Number(card.dataset.segmentOffset || 0);
  const interaction = {
    type: "press",
    entryId: entry.id,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    anchorMinute: pointerMinute(event, column) + segmentOffset * 1440,
    segmentOffset,
    sourceDate: column.dataset.date,
    before: cloneEntries(selectedEntries()),
    active: false,
    moved: false,
  };
  interaction.timer = setTimeout(() => {
    if (state.interaction !== interaction) return;
    interaction.active = true;
    document.body.classList.add("is-schedule-interacting");
    document
      .querySelectorAll(".weekly-schedule-card.is-selected")
      .forEach((selectedCard) => selectedCard.classList.add("is-dragging"));
  }, LONG_PRESS_MS);
  state.interaction = interaction;
  card.classList.add("is-pressing");
  event.preventDefault();
}

function startMarqueeSelection(event) {
  if (event.button !== 0 || state.isMutating) return;
  clearSelection();
  const marquee = document.createElement("div");
  marquee.id = "selectionMarquee";
  marquee.className = "selection-marquee";
  document.body.append(marquee);
  state.interaction = {
    type: "marquee",
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    currentX: event.clientX,
    currentY: event.clientY,
    moved: false,
  };
  event.preventDefault();
}

function startCreateSelection(event, column) {
  if (event.button !== 0 || state.isMutating) return;
  clearSelection();
  const minute = pointerMinute(event, column);
  const selection = document.createElement("div");
  selection.id = "scheduleCreateSelection";
  selection.className = "schedule-create-selection";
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
  event.preventDefault();
}

function updateMarqueeSelection() {
  const interaction = state.interaction;
  const marquee = $("selectionMarquee");
  if (!marquee || interaction?.type !== "marquee") return;
  const rect = {
    left: Math.min(interaction.startX, interaction.currentX),
    top: Math.min(interaction.startY, interaction.currentY),
    right: Math.max(interaction.startX, interaction.currentX),
    bottom: Math.max(interaction.startY, interaction.currentY),
  };
  marquee.style.left = `${rect.left}px`;
  marquee.style.top = `${rect.top}px`;
  marquee.style.width = `${rect.right - rect.left}px`;
  marquee.style.height = `${rect.bottom - rect.top}px`;
  marquee.hidden = !interaction.moved;

  const ids = new Set();
  document.querySelectorAll(".weekly-schedule-card").forEach((card) => {
    if (timeline.rectanglesIntersect(rect, card.getBoundingClientRect())) {
      ids.add(Number(card.dataset.entryId));
    }
  });
  setSelection(ids);
}

function updateCreateSelection() {
  const interaction = state.interaction;
  const selection = $("scheduleCreateSelection");
  if (!selection || interaction?.type !== "create") return;
  const start = Math.min(interaction.startMinute, interaction.currentMinute);
  const end = Math.min(
    1440,
    Math.max(
      start + 30,
      Math.max(interaction.startMinute, interaction.currentMinute)
    )
  );
  selection.style.top = `${(start / 1440) * 100}%`;
  selection.style.height = `${((end - start) / 1440) * 100}%`;
  selection.textContent =
    `${minuteToClock(start)}–${minuteToClock(end)} · ` +
    formatDuration(end - start);
}

function updatePressedEntries(event, interaction) {
  if (!interaction.active) return;
  const targetColumn =
    dayColumnAt(event.clientX) ||
    document.querySelector(`[data-date="${interaction.sourceDate}"]`);
  if (!targetColumn) return;
  const localMinute = pointerMinute(event, targetColumn);
  const currentMinute = localMinute + interaction.segmentOffset * 1440;
  const next = timeline.moveEntriesInWeek(
    interaction.before,
    currentMinute - interaction.anchorMinute,
    dayDifference(targetColumn.dataset.date, interaction.sourceDate)
  );
  interaction.moved = movementChanged(interaction.before, next);
  applyEntrySnapshots(next);
  renderDayColumns();
  markInteractionTarget(targetColumn.dataset.date);
}

function handlePointerMove(event) {
  const interaction = state.interaction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  const moved = Math.hypot(
    event.clientX - interaction.startX,
    event.clientY - interaction.startY
  ) > POINTER_MOVE_THRESHOLD;

  if (interaction.type === "marquee") {
    interaction.moved ||= moved;
    interaction.currentX = event.clientX;
    interaction.currentY = event.clientY;
    updateMarqueeSelection();
  } else if (interaction.type === "create") {
    interaction.moved ||= moved;
    interaction.currentMinute = pointerMinute(event, interaction.column);
    updateCreateSelection();
  } else {
    updatePressedEntries(event, interaction);
  }
  event.preventDefault();
}

async function finishPointerInteraction(event, { cancelled = false } = {}) {
  const interaction = state.interaction;
  if (!interaction || interaction.pointerId !== event.pointerId) return;
  state.interaction = null;
  clearTimeout(interaction.timer);
  $("selectionMarquee")?.remove();
  $("scheduleCreateSelection")?.remove();
  clearInteractionClasses();

  if (interaction.type === "marquee") {
    return;
  }

  if (interaction.type === "create") {
    if (cancelled || !interaction.moved) return;
    const start = Math.min(
      interaction.startMinute,
      interaction.currentMinute
    );
    const end = Math.min(
      1440,
      Math.max(
        start + 30,
        Math.max(interaction.startMinute, interaction.currentMinute)
      )
    );
    createDraftAt(interaction.scheduleDate, start, end);
    return;
  }

  if (!interaction.active) {
    if (cancelled) return;
    const entry = state.entries.find(
      (item) => item.id === interaction.entryId
    );
    if (entry) {
      setSelection([entry.id]);
      openEntryEditor(entry);
    }
    return;
  }

  if (!interaction.moved) {
    if (cancelled) {
      applyEntrySnapshots(interaction.before);
      renderDayColumns();
    }
    return;
  }

  const after = cloneEntries(selectedEntries());
  if (cancelled) {
    applyEntrySnapshots(interaction.before);
    renderDayColumns();
    return;
  }

  await commitMovement(
    interaction.before,
    after,
    after.length > 1 ? `已移动 ${after.length} 个班次` : "班次时间已更新"
  );
}

async function moveSelectedByMinutes(deltaMinutes) {
  if (state.isMutating) return;
  const before = cloneEntries(selectedEntries());
  if (!before.length) return;
  const after = timeline.moveEntriesInWeek(before, deltaMinutes, 0);
  applyEntrySnapshots(after);
  renderDayColumns();
  await commitMovement(
    before,
    after,
    `已${deltaMinutes < 0 ? "提前" : "延后"} 5 分钟`
  );
}

function copySelectedEntries() {
  const entries = selectedEntries();
  if (!entries.length) return;
  state.clipboard = cloneEntries(entries);
  state.clipboardPasteOffset = 1;
  setFeedback(`已复制 ${entries.length} 个班次`, "success");
}

async function pasteCopiedEntries() {
  if (!state.clipboard.length || state.isMutating || $("pasteTargetDialog").open) return;
  openPasteTargetDialog();
}

function openPasteTargetDialog() {
  const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const sourceDate = state.clipboard.map((entry) => entry.scheduleDate).sort()[0];
  const options = weekdays
    .map((weekday, index) => {
      const date = addDays(state.weekStart, index);
      return `<option value="${escapeHtml(date)}">${escapeHtml(weekday)} (${date.slice(5).replace("-", "/")})</option>`;
    })
    .join("");
  $("pasteTargetSelect").innerHTML = options;

  let defaultIndex = 0;
  if (sourceDate) {
    const sourceWeekday = new Date(`${sourceDate}T12:00:00Z`).getUTCDay() || 7;
    defaultIndex = Math.min(6, sourceWeekday - 1 + state.clipboardPasteOffset);
  }
  $("pasteTargetSelect").value = addDays(state.weekStart, defaultIndex);
  $("pasteTargetCount").textContent = state.clipboard.length;
  $("pasteTargetDialog").showModal();
}

async function confirmPasteTarget() {
  const targetDate = $("pasteTargetSelect").value;
  const sourceDate = state.clipboard.map((entry) => entry.scheduleDate).sort()[0];
  const offset = dayDifference(targetDate, sourceDate);
  const drafts = timeline
    .copyEntriesToDayOffset(state.clipboard, offset)
    .map((entry) => ({ ...entry, roomName: state.activeRoom }));
  const created = [];
  state.isMutating = true;

  try {
    for (const draft of drafts) {
      created.push(
        await api("/api/schedules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entryPayload(draft)),
        })
      );
    }

    pushUndo({
      type: "paste",
      created: cloneEntries(created),
      pasteOffset: offset,
    });
    state.clipboardPasteOffset = offset + 1;
    $("pasteTargetDialog").close();

    const targetWeek = mondayOf(created[0].scheduleDate);
    if (targetWeek !== state.weekStart) {
      state.weekStart = targetWeek;
      await loadWeek();
    } else {
      state.entries.push(...created);
      renderDayColumns();
    }
    setSelection(created.map((entry) => entry.id));
    setFeedback(`已粘贴 ${created.length} 个班次`, "success");
  } catch (error) {
    for (const entry of created.reverse()) {
      try {
        await api(`/api/schedules/${entry.id}`, { method: "DELETE" });
      } catch {
        // 失败后重新加载时会同步服务端最终状态。
      }
    }
    await loadWeek();
    setFeedback(`${error.message}，粘贴已取消`, "error");
  } finally {
    state.isMutating = false;
  }
}

async function undoLastAction() {
  if (state.isMutating) return;
  const action = state.undoStack.pop();
  if (!action) {
    setFeedback("没有可撤回的操作");
    return;
  }

  state.isMutating = true;
  try {
    if (action.type === "paste") {
      for (const entry of action.created) {
        await api(`/api/schedules/${entry.id}`, { method: "DELETE" });
      }
      state.entries = state.entries.filter(
        (entry) => !action.created.some((created) => created.id === entry.id)
      );
      state.clipboardPasteOffset = action.pasteOffset;
      clearSelection();
      renderDayColumns();
      setFeedback("已撤回粘贴", "success");
      return;
    }

    applyEntrySnapshots(action.before);
    renderDayColumns();
    const saved = await persistEntryUpdates(action.after, action.before);
    applyEntrySnapshots(saved);
    setSelection(saved.map((entry) => entry.id));
    renderDayColumns();
    setFeedback("已撤回时间调整", "success");
  } catch (error) {
    if (action.type === "move") {
      applyEntrySnapshots(action.after);
      renderDayColumns();
    }
    state.undoStack.push(action);
    setFeedback(`${error.message}，撤回失败`, "error");
  } finally {
    state.isMutating = false;
  }
}

function changeWeek(days) {
  clearSelection();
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

function renderCopyDayOptions() {
  const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const options = weekdays
    .map((weekday, index) => {
      const date = addDays(state.weekStart, index);
      return `<option value="${escapeHtml(date)}">${escapeHtml(weekday)} (${date.slice(5).replace("-", "/")})</option>`;
    })
    .join("");
  $("copyDaySource").innerHTML = options;
  $("copyDayTarget").innerHTML = options;
}

function openCopyDayDialog(sourceDate) {
  renderCopyDayOptions();
  if (sourceDate) {
    $("copyDaySource").value = sourceDate;
  }
  $("copyDayTarget").value = $("copyDaySource").value;
  $("copyDayDialog").showModal();
}

async function confirmCopyDay() {
  const sourceDate = $("copyDaySource").value;
  const targetDate = $("copyDayTarget").value;
  if (sourceDate === targetDate) {
    setFeedback("来源列和目标列不能相同", "error");
    return;
  }
  const button = $("confirmCopyDayButton");
  try {
    button.disabled = true;
    button.textContent = "复制中…";
    const result = await api("/api/schedules/copy-day", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceDate, targetDate }),
    });
    $("copyDayDialog").close();
    await loadWeek();
    setFeedback(`已复制 ${result.count} 个班次到目标列`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "确认复制";
  }
}

function isEditableTarget(target) {
  return Boolean(
    target?.closest(
      "input, textarea, select, button, summary, [contenteditable='true']"
    )
  );
}

function isTextEditingTarget(target) {
  return Boolean(
    target?.closest(
      "input, textarea, select, [contenteditable='true']"
    )
  );
}

renderTimeAxis();
state.weekStart = mondayOf(shanghaiDate());
$("weekDate").value = state.weekStart;
$("weekDate").addEventListener("change", () => {
  clearSelection();
  state.weekStart = mondayOf($("weekDate").value);
  loadWeek();
});
$("previousWeekButton").addEventListener("click", () => changeWeek(-7));
$("nextWeekButton").addEventListener("click", () => changeWeek(7));
$("currentWeekButton").addEventListener("click", () => {
  clearSelection();
  state.weekStart = mondayOf(shanghaiDate());
  loadWeek();
});
$("roomTabs").addEventListener("click", (event) => {
  const tab = event.target.closest("[data-room-name]");
  if (!tab || tab.dataset.roomName === state.activeRoom) return;
  clearSelection();
  state.activeRoom = tab.dataset.roomName;
  cancelRoomRename();
  loadWeek();
});
$("renameRoomButton").addEventListener("click", startRoomRename);
$("cancelRoomRenameButton").addEventListener("click", cancelRoomRename);
$("roomRenameForm").addEventListener("submit", renameActiveRoom);
$("copyPreviousWeekButton").addEventListener("click", copyPreviousWeek);
$("dayColumns").addEventListener("pointerdown", (event) => {
  const card = event.target.closest(".schedule-card");
  if (card) {
    startCardInteraction(event, card);
    return;
  }
  const column = event.target.closest(".day-column");
  if (!column) return;
  if (event.shiftKey) {
    startCreateSelection(event, column);
  } else {
    startMarqueeSelection(event);
  }
});
$("dayColumns").addEventListener("dblclick", (event) => {
  if (event.shiftKey || event.target.closest(".schedule-card")) return;
  const column = event.target.closest(".day-column");
  if (!column) return;
  createDraftAt(column.dataset.date, pointerMinute(event, column));
});
$("dayColumns").addEventListener("keydown", (event) => {
  const card = event.target.closest(".schedule-card");
  if (card && event.key === " ") {
    event.preventDefault();
    setSelection([Number(card.dataset.entryId)]);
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
$("editSelectedButton").addEventListener("click", () => {
  const [entry] = selectedEntries();
  if (entry && selectedEntries().length === 1) openEntryEditor(entry);
});
$("deleteSelectedButton").addEventListener("click", () => {
  void deleteSelectedEntries();
});
$("shortcutHelpButton").addEventListener("click", () => {
  $("shortcutHelpDialog").showModal();
});
document.querySelectorAll(".shortcut-help-close").forEach((button) => {
  button.addEventListener("click", () => $("shortcutHelpDialog").close());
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
$("weekHeaders").addEventListener("click", (event) => {
  const button = event.target.closest(".week-header-copy");
  if (!button) return;
  openCopyDayDialog(button.dataset.date);
});
$("closeCopyDayDialog").addEventListener("click", () => $("copyDayDialog").close());
$("cancelCopyDayButton").addEventListener("click", () => $("copyDayDialog").close());
$("confirmCopyDayButton").addEventListener("click", () => void confirmCopyDay());
$("closePasteTargetDialog").addEventListener("click", () => $("pasteTargetDialog").close());
$("cancelPasteTargetButton").addEventListener("click", () => $("pasteTargetDialog").close());
$("confirmPasteTargetButton").addEventListener("click", () => void confirmPasteTarget());
document.addEventListener("keydown", (event) => {
  const editable = isEditableTarget(event.target);
  const editorOpen = $("quickEditor").classList.contains("is-open");
  const primaryModifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (primaryModifier && !event.altKey && !editable) {
    if (key === "c") {
      event.preventDefault();
      copySelectedEntries();
      return;
    }
    if (key === "v") {
      event.preventDefault();
      void pasteCopiedEntries();
      return;
    }
    if (key === "z") {
      event.preventDefault();
      void undoLastAction();
      return;
    }
  }

  if (!editable && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    if (!selectedEntries().length) return;
    event.preventDefault();
    void moveSelectedByMinutes(event.key === "ArrowUp" ? -5 : 5);
    return;
  }

  if (
    !isTextEditingTarget(event.target) &&
    !editorOpen &&
    event.key === "Delete" &&
    selectedEntries().length
  ) {
    event.preventDefault();
    void deleteSelectedEntries();
    return;
  }

  if (!editable && event.key === "Enter" && selectedEntries().length === 1) {
    event.preventDefault();
    openEntryEditor(selectedEntries()[0]);
    return;
  }

  if (event.key === "Escape") {
    state.interaction = null;
    $("selectionMarquee")?.remove();
    $("scheduleCreateSelection")?.remove();
    clearInteractionClasses();
    if ($("shortcutHelpDialog").open) $("shortcutHelpDialog").close();
    cancelRoomRename();
    closeEditor();
    clearSelection();
  }
});

loadWeek({ reloadCatalog: true });
