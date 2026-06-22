const $ = (id) => document.getElementById(id);
const timeline = window.ScheduleTimeline;

const state = {
  entries: [],
  previewGroups: [],
  copiedEntry: null,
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

function roomsForDay() {
  return [...new Set(state.entries.map((entry) => entry.roomName))];
}

function renderDateLabel() {
  const date = new Date(`${$("scheduleDate").value}T12:00:00`);
  $("dateWeekday").textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function renderRuler() {
  $("timelineRuler").innerHTML = Array.from({ length: 25 }, (_, hour) => {
    const left = (hour / 24) * 100;
    return `<span style="left:${left}%">${String(hour).padStart(2, "0")}:00</span>`;
  }).join("");
}

function renderCurrentTimeMarker() {
  if ($("scheduleDate").value !== shanghaiDate()) return "";
  const minute = shanghaiMinute();
  return `
    <div class="current-time-line" style="left:${(minute / 1440) * 100}%">
      <span>${minuteToTime(minute)}</span>
    </div>
  `;
}

function renderCard(entry, roomIndex) {
  const layout = timeline.entryLayout(entry);
  const hosts = entry.hostNames?.length
    ? entry.hostNames.join(" → ")
    : "待安排主播";
  const meta = [entry.accountName, entry.operatorName].filter(Boolean).join(" · ");
  return `
    <article
      class="schedule-card tone-${roomIndex % 4}"
      data-entry-id="${entry.id}"
      tabindex="0"
      style="left:${layout.leftPercent}%;width:${layout.widthPercent}%"
      aria-label="${escapeHtml(`${minuteToTime(entry.startMinute)} 至 ${minuteToTime(entry.endMinute)}，${hosts}`)}"
    >
      <button class="resize-handle resize-start" type="button" data-resize="start" aria-label="调整开始时间"></button>
      <div class="schedule-card-content">
        <strong>${escapeHtml(hosts)}</strong>
        <span class="schedule-card-time">${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)}</span>
        ${meta ? `<span class="schedule-card-meta">${escapeHtml(meta)}</span>` : ""}
      </div>
      <div class="schedule-card-actions">
        <button type="button" data-action="copy" data-id="${entry.id}">复制</button>
        <button type="button" data-action="delete" data-id="${entry.id}">删除</button>
      </div>
      <button class="resize-handle resize-end" type="button" data-resize="end" aria-label="调整结束时间"></button>
    </article>
  `;
}

function renderTimeline() {
  const rooms = roomsForDay();
  const hostCount = new Set(
    state.entries.flatMap((entry) => entry.hostNames || [])
  ).size;
  const totalMinutes = state.entries.reduce(
    (sum, entry) => sum + entry.endMinute - entry.startMinute,
    0
  );
  $("scheduleSummary").textContent = state.entries.length
    ? `${rooms.length} 个直播间 · ${state.entries.length} 个班次 · ${hostCount} 位主播 · 共 ${Math.round(totalMinutes / 60 * 10) / 10} 小时`
    : "当天暂无排班，点击“新增班次”或导入排班表";

  $("roomOptions").innerHTML = rooms
    .map((room) => `<option value="${escapeHtml(room)}"></option>`)
    .join("");

  if (!rooms.length) {
    $("scheduleLanes").innerHTML = `
      <div class="timeline-empty">
        <strong>这一天还是空的</strong>
        <span>新增第一条班次后，直播间会自动成为一条时间轴。</span>
        <button type="button" class="button button-primary" data-empty-action="add">新增班次</button>
      </div>
    `;
    return;
  }

  const marker = renderCurrentTimeMarker();
  $("scheduleLanes").innerHTML = rooms
    .map((room, roomIndex) => {
      const roomEntries = state.entries
        .filter((entry) => entry.roomName === room)
        .sort((a, b) => a.startMinute - b.startMinute);
      const coverage = roomEntries.reduce(
        (sum, entry) => sum + entry.endMinute - entry.startMinute,
        0
      );
      return `
        <div class="schedule-lane">
          <div class="lane-label">
            <strong>${escapeHtml(room)}</strong>
            <span>${roomEntries.length} 班 · ${Math.round(coverage / 60 * 10) / 10}h</span>
          </div>
          <div class="lane-track" data-room="${escapeHtml(room)}">
            ${marker}
            ${roomEntries.map((entry) => renderCard(entry, roomIndex)).join("")}
          </div>
        </div>
      `;
    })
    .join("");
}

function scrollTimelineToUsefulTime() {
  if (state.initialScrollDone || !state.entries.length) return;
  const firstMinute = Math.min(...state.entries.map((entry) => entry.startMinute));
  const targetMinute =
    $("scheduleDate").value === shanghaiDate()
      ? Math.min(firstMinute, shanghaiMinute())
      : firstMinute;
  const scroller = $("timelineScroller");
  const track = document.querySelector(".lane-track");
  if (track) {
    scroller.scrollLeft = Math.max(
      0,
      (targetMinute / 1440) * track.offsetWidth - 180
    );
  }
  state.initialScrollDone = true;
}

async function loadSchedule() {
  renderDateLabel();
  setFeedback("正在读取排班…");
  closeEditor();
  try {
    state.entries = await api(
      `/api/schedules?date=${encodeURIComponent($("scheduleDate").value)}`
    );
    renderTimeline();
    scrollTimelineToUsefulTime();
    setFeedback("");
  } catch (error) {
    setFeedback(error.message, "error");
    $("scheduleLanes").innerHTML = `
      <div class="timeline-empty is-error">
        <strong>排班读取失败</strong>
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
  $("entryDate").value = entry?.scheduleDate || $("scheduleDate").value;
  $("entryRoom").value = entry?.roomName || roomsForDay()[0] || "";
  $("entryStart").value = minuteToTime(entry?.startMinute ?? 540);
  $("entryEnd").value = minuteToTime(entry?.endMinute ?? 600);
  $("entryHosts").value = (entry?.hostNames || []).join(" / ");
  $("entryAccount").value = entry?.accountName || "";
  $("entryOperator").value = entry?.operatorName || "";
  $("entryNotes").value = entry?.notes || "";
  $("entryError").textContent = "";
  $("copyEntryButton").hidden = !isExisting;
  $("deleteEntryButton").hidden = !isExisting;
  showEditor();
  setTimeout(() => {
    (isExisting ? $("entryHosts") : $("entryRoom")).focus();
  }, 180);
}

function createDraftAt(roomName, startMinute, endMinute = null) {
  const start = timeline.snapMinute(startMinute);
  const end = endMinute
    ? timeline.snapMinute(endMinute)
    : Math.min(1440, start + 60);
  openEntryEditor({
    scheduleDate: $("scheduleDate").value,
    roomName,
    startMinute: Math.min(start, 1410),
    endMinute: Math.max(Math.min(end, 1440), Math.min(start, 1410) + 30),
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
    roomName: $("entryRoom").value.trim(),
    startMinute,
    endMinute,
    hostNames: $("entryHosts").value,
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

function renderCopyState() {
  $("copyBanner").hidden = !state.copiedEntry;
  if (!state.copiedEntry) return;
  const duration =
    state.copiedEntry.endMinute - state.copiedEntry.startMinute;
  $("copyBannerText").textContent =
    `${(state.copiedEntry.hostNames || []).join(" / ") || "未安排主播"} · ${duration} 分钟。点击任意直播间空白位置粘贴。`;
}

function copyEntry(entry) {
  state.copiedEntry = { ...entry, hostNames: [...(entry.hostNames || [])] };
  renderCopyState();
  closeEditor();
  setFeedback("班次已复制，请选择粘贴位置", "success");
}

async function pasteEntry(roomName, startMinute) {
  if (!state.copiedEntry) return;
  try {
    const payload = timeline.copyEntryAt(state.copiedEntry, {
      scheduleDate: $("scheduleDate").value,
      roomName,
      startMinute,
    });
    await api("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    state.copiedEntry = null;
    renderCopyState();
    await loadSchedule();
    setFeedback("班次已粘贴", "success");
  } catch (error) {
    setFeedback(`${error.message}，请选择其他空白位置`, "error");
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
  card.style.left = `${layout.leftPercent}%`;
  card.style.width = `${layout.widthPercent}%`;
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
  const track = card.closest(".lane-track");
  const resize = event.target.closest("[data-resize]")?.dataset.resize;
  state.drag = {
    id: entry.id,
    mode: resize ? `resize-${resize}` : "move",
    startX: event.clientX,
    startMinute: timeline.pointerMinute(
      event.clientX,
      track.getBoundingClientRect()
    ),
    trackRect: track.getBoundingClientRect(),
    original: { ...entry, hostNames: [...(entry.hostNames || [])] },
    moved: false,
  };
  card.classList.add("is-dragging");
  event.preventDefault();
}

function startLaneSelection(event, track) {
  const startMinute = timeline.pointerMinute(
    event.clientX,
    track.getBoundingClientRect()
  );
  state.creation = {
    roomName: track.dataset.room,
    startX: event.clientX,
    startMinute,
    currentMinute: startMinute,
    trackRect: track.getBoundingClientRect(),
    moved: false,
  };
  const draft = document.createElement("div");
  draft.className = "timeline-selection";
  draft.id = "timelineSelection";
  track.append(draft);
  updateSelectionVisual();
  event.preventDefault();
}

function updateSelectionVisual() {
  const selection = state.creation;
  const element = $("timelineSelection");
  if (!selection || !element) return;
  const start = Math.min(selection.startMinute, selection.currentMinute);
  const rawEnd = Math.max(selection.startMinute, selection.currentMinute);
  const end = Math.max(start + 30, rawEnd);
  element.style.left = `${(start / 1440) * 100}%`;
  element.style.width = `${((Math.min(end, 1440) - start) / 1440) * 100}%`;
  element.textContent = `${minuteToTime(start)}–${minuteToTime(Math.min(end, 1440))}`;
}

function handlePointerMove(event) {
  if (state.drag) {
    const drag = state.drag;
    const current = timeline.pointerMinute(event.clientX, drag.trackRect);
    const delta = current - drag.startMinute;
    drag.moved ||= Math.abs(event.clientX - drag.startX) > 4;
    const index = state.entries.findIndex((entry) => entry.id === drag.id);
    if (index < 0) return;
    let next;
    if (drag.mode === "move") {
      next = timeline.moveEntry(drag.original, delta);
    } else {
      next = timeline.resizeEntry(
        drag.original,
        drag.mode === "resize-start" ? "start" : "end",
        current
      );
    }
    state.entries[index] = next;
    updateCardVisual(next);
    return;
  }

  if (state.creation) {
    state.creation.currentMinute = timeline.pointerMinute(
      event.clientX,
      state.creation.trackRect
    );
    state.creation.moved ||=
      Math.abs(event.clientX - state.creation.startX) > 4;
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
    renderTimeline();
    setFeedback(`${error.message}，已恢复原时间`, "error");
  }
}

async function finishLaneSelection() {
  const selection = state.creation;
  if (!selection) return;
  state.creation = null;
  $("timelineSelection")?.remove();
  const start = Math.min(selection.startMinute, selection.currentMinute);
  if (state.copiedEntry) {
    await pasteEntry(selection.roomName, start);
    return;
  }
  const end = selection.moved
    ? Math.max(start + 30, Math.max(selection.startMinute, selection.currentMinute))
    : Math.min(1440, start + 60);
  createDraftAt(selection.roomName, start, Math.min(end, 1440));
}

async function handlePointerUp() {
  if (state.drag) {
    await finishCardDrag();
  } else if (state.creation) {
    await finishLaneSelection();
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

function renderPreview(result) {
  state.previewGroups = result.groups || [];
  renderImportMessages(result);
  $("confirmImportButton").disabled =
    !state.previewGroups.length || (result.errors || []).length > 0;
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
                  <input data-field="roomName" type="text" value="${escapeHtml(group.roomName)}" />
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
                            <td><input data-field="hosts" value="${escapeHtml((entry.hostNames || []).join(" / "))}" /></td>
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
      hostNames: row.querySelector('[data-field="hosts"]').value,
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

renderRuler();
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
  const start = $("scheduleDate").value === shanghaiDate()
    ? timeline.snapMinute(shanghaiMinute())
    : 540;
  createDraftAt(roomsForDay()[0] || "", Math.min(start, 1380));
});
$("scheduleLanes").addEventListener("pointerdown", (event) => {
  if (event.target.closest("button[data-action]")) return;
  const card = event.target.closest(".schedule-card");
  if (card) {
    startCardDrag(event, card);
    return;
  }
  const track = event.target.closest(".lane-track");
  if (track) startLaneSelection(event, track);
});
$("scheduleLanes").addEventListener("click", (event) => {
  const addButton = event.target.closest('[data-empty-action="add"]');
  if (addButton) {
    createDraftAt("", 540);
    return;
  }
  const action = event.target.closest("button[data-action]");
  if (!action) return;
  const entry = state.entries.find(
    (item) => item.id === Number(action.dataset.id)
  );
  if (action.dataset.action === "copy") copyEntry(entry);
  if (action.dataset.action === "delete") deleteEntry(entry);
});
$("scheduleLanes").addEventListener("keydown", (event) => {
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
$("closeEditorButton").addEventListener("click", closeEditor);
$("editorScrim").addEventListener("click", closeEditor);
$("copyEntryButton").addEventListener("click", () => {
  const entry = state.entries.find(
    (item) => item.id === Number($("entryId").value)
  );
  if (entry) copyEntry(entry);
});
$("deleteEntryButton").addEventListener("click", () => {
  const entry = state.entries.find(
    (item) => item.id === Number($("entryId").value)
  );
  deleteEntry(entry);
});
$("cancelCopyButton").addEventListener("click", () => {
  state.copiedEntry = null;
  renderCopyState();
  setFeedback("已取消复制");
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
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (state.copiedEntry) {
      state.copiedEntry = null;
      renderCopyState();
    }
    closeEditor();
  }
});

loadSchedule();
