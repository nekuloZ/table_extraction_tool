const $ = (id) => document.getElementById(id);

const state = {
  entries: [],
  previewGroups: [],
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

function setFeedback(message, mode = "") {
  const target = $("scheduleFeedback");
  target.className = `inline-feedback${mode ? ` is-${mode}` : ""}`;
  target.textContent = message;
}

function renderRoomFilter() {
  const current = $("roomFilter").value;
  const rooms = [...new Set(state.entries.map((entry) => entry.roomName))];
  $("roomFilter").innerHTML = `
    <option value="">全部直播间</option>
    ${rooms
      .map(
        (room) =>
          `<option value="${escapeHtml(room)}">${escapeHtml(room)}</option>`
      )
      .join("")}
  `;
  $("roomFilter").value = rooms.includes(current) ? current : "";
}

function renderHosts(hostNames) {
  if (!hostNames?.length) return '<span class="muted-text">未安排</span>';
  return hostNames
    .map(
      (name, index) =>
        `${index ? '<span class="handoff-arrow">→</span>' : ""}<span class="host-chip">${escapeHtml(name)}</span>`
    )
    .join("");
}

function renderSchedule() {
  renderRoomFilter();
  const room = $("roomFilter").value;
  const rows = state.entries.filter(
    (entry) => !room || entry.roomName === room
  );
  const hosts = new Set(rows.flatMap((entry) => entry.hostNames || []));
  $("scheduleSummary").textContent =
    `${rows.length} 个时段 · ${hosts.size} 位主播` +
    (room ? ` · ${room}` : "");

  $("scheduleRows").innerHTML = rows.length
    ? rows
        .map(
          (entry) => `
            <tr>
              <td class="time-cell">${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)}</td>
              <td>${escapeHtml(entry.roomName)}</td>
              <td><div class="host-sequence">${renderHosts(entry.hostNames)}</div></td>
              <td>${escapeHtml(entry.accountName || "—")}</td>
              <td>${escapeHtml(entry.operatorName || "—")}</td>
              <td>${escapeHtml(entry.notes || "—")}</td>
              <td>
                <div class="row-actions">
                  <button type="button" data-action="edit" data-id="${entry.id}">编辑</button>
                  <button type="button" class="danger-action" data-action="delete" data-id="${entry.id}">删除</button>
                </div>
              </td>
            </tr>
          `
        )
        .join("")
    : '<tr><td colspan="7" class="empty-cell">当天还没有排班，可导入或手工新增。</td></tr>';
}

async function loadSchedule() {
  setFeedback("正在读取排班…");
  try {
    state.entries = await api(
      `/api/schedules?date=${encodeURIComponent($("scheduleDate").value)}`
    );
    renderSchedule();
    setFeedback("排班已更新", "success");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

function openEntryDialog(entry = null) {
  $("entryDialogTitle").textContent = entry ? "编辑排班" : "新增排班";
  $("entryId").value = entry?.id || "";
  $("entryDate").value = entry?.scheduleDate || $("scheduleDate").value;
  $("entryRoom").value =
    entry?.roomName || $("roomFilter").value || state.entries[0]?.roomName || "";
  $("entryStart").value = entry ? minuteToTime(entry.startMinute) : "";
  $("entryEnd").value = entry ? minuteToTime(entry.endMinute) : "";
  $("entryHosts").value = (entry?.hostNames || []).join(" / ");
  $("entryAccount").value = entry?.accountName || "";
  $("entryOperator").value = entry?.operatorName || "";
  $("entryNotes").value = entry?.notes || "";
  $("entryError").textContent = "";
  $("entryDialog").showModal();
}

function entryPayload() {
  return {
    scheduleDate: $("entryDate").value,
    roomName: $("entryRoom").value,
    startMinute: timeToMinute($("entryStart").value),
    endMinute: timeToMinute($("entryEnd").value),
    hostNames: $("entryHosts").value,
    accountName: $("entryAccount").value,
    operatorName: $("entryOperator").value,
    notes: $("entryNotes").value,
  };
}

async function saveEntry(event) {
  event.preventDefault();
  const id = $("entryId").value;
  try {
    const saved = await api(id ? `/api/schedules/${id}` : "/api/schedules", {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entryPayload()),
    });
    $("entryDialog").close();
    $("scheduleDate").value = saved.scheduleDate;
    await loadSchedule();
  } catch (error) {
    $("entryError").textContent = error.message;
  }
}

async function deleteEntry(id) {
  const entry = state.entries.find((item) => item.id === Number(id));
  if (
    !entry ||
    !window.confirm(
      `删除 ${minuteToTime(entry.startMinute)}–${minuteToTime(entry.endMinute)} 的排班？`
    )
  ) {
    return;
  }
  try {
    await api(`/api/schedules/${id}`, { method: "DELETE" });
    await loadSchedule();
  } catch (error) {
    setFeedback(error.message, "error");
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
    await loadSchedule();
    setFeedback(
      `已导入 ${result.reduce((sum, group) => sum + group.count, 0)} 个时段`,
      "success"
    );
  } catch (error) {
    $("importMessages").innerHTML = `<div class="import-error">${escapeHtml(error.message)}</div>`;
  }
}

$("scheduleDate").value = shanghaiDate();
$("scheduleDate").addEventListener("change", loadSchedule);
$("roomFilter").addEventListener("change", renderSchedule);
$("addEntryButton").addEventListener("click", () => openEntryDialog());
$("entryForm").addEventListener("submit", saveEntry);
$("scheduleRows").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  if (button.dataset.action === "edit") {
    openEntryDialog(
      state.entries.find((entry) => entry.id === Number(button.dataset.id))
    );
  } else {
    deleteEntry(button.dataset.id);
  }
});

document.querySelectorAll(".dialog-close").forEach((button) => {
  button.addEventListener("click", () => $("entryDialog").close());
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

loadSchedule();
