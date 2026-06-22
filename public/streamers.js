const $ = (id) => document.getElementById(id);

const state = {
  streamers: [],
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

function setFeedback(message, mode = "") {
  const target = $("streamerFeedback");
  target.className = `inline-feedback streamer-feedback${mode ? ` is-${mode}` : ""}`;
  target.textContent = message;
}

function renderStreamers() {
  $("streamerCount").textContent = String(state.streamers.length);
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
        <span>在上方输入姓名后新增。</span>
      </div>
    `;
}

async function loadStreamers() {
  try {
    state.streamers = await api("/api/schedules/streamers");
    renderStreamers();
    setFeedback("");
  } catch (error) {
    setFeedback(error.message, "error");
    $("streamerList").innerHTML = `
      <div class="empty-state">
        <strong>主播读取失败</strong>
        <span>${escapeHtml(error.message)}</span>
      </div>
    `;
  }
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
    renderStreamers();
    setFeedback(`已新增主播“${streamer.name}”`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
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
    renderStreamers();
    setFeedback(`已更新主播“${streamer.name}”`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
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
    renderStreamers();
    setFeedback(`已删除主播“${streamer.name}”`, "success");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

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
    event.target.closest(".streamer-status").querySelector("span").textContent =
      event.target.checked ? "已启用" : "已停用";
  }
});

loadStreamers();
