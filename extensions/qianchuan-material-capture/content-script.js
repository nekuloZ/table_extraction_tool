const MATERIAL_HEADER_KEYWORDS = [
  "素材ID",
  "标题",
  "展现",
  "点击",
  "成交金额",
  "消耗",
  "支付ROI",
  "退款率",
];

const TAB_LABELS = {
  live_room: ["直播间画面", "直播间"],
  video: ["视频"],
};

let autoCaptureStarted = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || "插件消息处理失败"));
        return;
      }
      resolve(response);
    });
  });
}

function isQianchuanPage() {
  return location.hostname.includes("jinritemai.com");
}

function isWorkbenchPage() {
  return !isQianchuanPage();
}

function visibleText(element) {
  return Array.from(element.querySelectorAll("*"))
    .filter((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden";
    })
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function isVisible(element) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== "none" &&
    style.visibility !== "hidden"
  );
}

function cellText(cell) {
  return String(cell?.innerText || cell?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreHeaders(headers) {
  return headers.reduce((score, header) => {
    return (
      score +
      MATERIAL_HEADER_KEYWORDS.filter((keyword) => header.includes(keyword))
        .length
    );
  }, 0);
}

function rowsFromTable(table) {
  const tableRows = Array.from(table.querySelectorAll("tr"));
  if (tableRows.length < 2) return { headers: [], rows: [] };

  const headerRow = table.querySelector("thead tr") || tableRows[0];
  const headerCells = Array.from(headerRow.querySelectorAll("th,td")).map(
    cellText
  );
  if (scoreHeaders(headerCells) < 2) return { headers: headerCells, rows: [] };

  const bodyRows = table.querySelectorAll("tbody tr").length
    ? Array.from(table.querySelectorAll("tbody tr"))
    : tableRows.slice(1);
  const rows = bodyRows
    .map((row) => {
      const cells = Array.from(row.querySelectorAll("td,th")).map(cellText);
      return headerCells.reduce((record, header, index) => {
        record[header] = cells[index] || "";
        return record;
      }, {});
    })
    .filter((record) =>
      Object.values(record).some((value) => String(value).trim() !== "")
    );

  return { headers: headerCells, rows };
}

function collectMaterialTables() {
  return Array.from(document.querySelectorAll("table"))
    .map((table) => {
      const result = rowsFromTable(table);
      return {
        ...result,
        score: scoreHeaders(result.headers),
      };
    })
    .filter((table) => table.rows.length);
}

function collectBestMaterialTable() {
  const tables = collectMaterialTables();
  const best = tables.sort(
    (left, right) =>
      right.score - left.score || right.rows.length - left.rows.length
  )[0];
  return {
    records: best?.rows || [],
    meta: {
      tableCount: document.querySelectorAll("table").length,
      headers: best?.headers || [],
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function parseNumberLike(value) {
  const text = String(value || "");
  if (!text || text === "-" || text === "—") return 0;
  const multiplier = text.includes("万") ? 10000 : 1;
  const cleaned = text
    .replace(/[,\s￥¥%]/g, "")
    .replace(/万/g, "")
    .replace(/[^\d.-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed * multiplier : 0;
}

function spendOf(record) {
  const key = Object.keys(record).find((name) => name.includes("消耗"));
  return parseNumberLike(key ? record[key] : record.spend);
}

function sortBySpend(records) {
  return [...records].sort((left, right) => spendOf(right) - spendOf(left));
}

function isSpendDescending(records) {
  const values = records.map(spendOf).filter((value) => value > 0);
  if (values.length < 2) return true;
  return values.every((value, index) => index === 0 || values[index - 1] >= value);
}

function findClickableByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      "button,a,[role='tab'],[role='button'],th,td,span,div"
    )
  ).filter(isVisible);
  return (
    candidates.find((element) =>
      labels.some((label) => cellText(element) === label)
    ) ||
    candidates.find((element) =>
      labels.some((label) => cellText(element).includes(label))
    )
  );
}

async function clickByText(labels) {
  const target = findClickableByText(labels);
  if (!target) return false;
  target.click();
  await wait(900);
  return true;
}

async function waitForRecords() {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = collectBestMaterialTable();
    if (result.records.length) return result;
    await wait(500);
  }
  return collectBestMaterialTable();
}

async function sortCurrentTableBySpendDesc() {
  let result = await waitForRecords();
  if (isSpendDescending(result.records)) return result;

  const clicked = await clickByText(["消耗", "千川消耗"]);
  if (!clicked) return result;
  result = await waitForRecords();
  if (isSpendDescending(result.records)) return result;

  await clickByText(["消耗", "千川消耗"]);
  return waitForRecords();
}

function ensureStatusPanel() {
  let panel = document.getElementById("qianchuan-material-capture-status");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "qianchuan-material-capture-status";
  panel.style.cssText = [
    "position: fixed",
    "right: 16px",
    "bottom: 16px",
    "z-index: 2147483647",
    "max-width: 360px",
    "padding: 12px 14px",
    "border-radius: 12px",
    "box-shadow: 0 16px 36px rgba(15, 23, 42, .18)",
    "background: #14213d",
    "color: white",
    "font-size: 13px",
    "line-height: 1.6",
    "font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  ].join(";");
  document.documentElement.appendChild(panel);
  return panel;
}

function setStatus(message, tone = "info") {
  const panel = ensureStatusPanel();
  panel.textContent = message;
  panel.style.background = tone === "error" ? "#991b1b" : tone === "success" ? "#047857" : "#14213d";
}

async function captureTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  setStatus(`正在切换到${labels[0]}...`);
  await clickByText(["素材"]);
  await clickByText(labels);
  setStatus(`正在按消耗排序并读取${labels[0]}第一页...`);
  const table = await sortCurrentTableBySpendDesc();
  return {
    tabType,
    records: sortBySpend(table.records),
    rawPayload: {
      pageUrl: location.href,
      pageTitle: document.title,
      tabType,
      headers: table.meta.headers,
      tableCount: table.meta.tableCount,
      recordCount: table.records.length,
      capturedAt: new Date().toISOString(),
      pageScope: "first_page",
      sortBy: "spend_desc",
      uploadedBy: "qianchuan-material-capture-extension",
    },
  };
}

async function runPendingCapture() {
  if (autoCaptureStarted) return;
  autoCaptureStarted = true;

  const response = await sendRuntimeMessage({
    type: "QIANCHUAN_GET_PENDING_TASK",
  });
  const task = response.task;
  if (!task?.token) return;

  try {
    const sheet = task.sheet || {};
    setStatus(
      `开始抓取：${sheet.roomName || ""} · ${sheet.accountName || ""} · ${sheet.hostName || ""}`
    );
    const tabs = Array.isArray(task.tabs) && task.tabs.length
      ? task.tabs
      : ["live_room", "video"];
    const capturedTabs = [];

    for (const tabType of tabs) {
      const captured = await captureTab(tabType);
      if (!captured.records.length) {
        throw new Error(`${TAB_LABELS[tabType]?.[0] || tabType}没有识别到素材表格`);
      }
      capturedTabs.push(captured);
    }

    setStatus("素材数据已读取，正在上传...");
    const uploadResponse = await sendRuntimeMessage({
      type: "QIANCHUAN_UPLOAD_MATERIALS",
      task,
      payload: {
        tabs: capturedTabs,
        rawPayload: {
          pageUrl: location.href,
          pageTitle: document.title,
          uploadedAt: new Date().toISOString(),
        },
      },
    });
    const batchCount = uploadResponse.data?.batches?.length || capturedTabs.length;
    setStatus(`上传成功：${batchCount} 个素材区域已保存。`, "success");
  } catch (error) {
    setStatus(error.message || "素材抓取失败", "error");
    autoCaptureStarted = false;
  }
}

function installWorkbenchBridge() {
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    const data = event.data || {};
    if (data.type !== "QIANCHUAN_MATERIAL_START_CAPTURE") return;

    sendRuntimeMessage({
      type: "QIANCHUAN_SET_PENDING_TASK",
      task: data.task,
    })
      .then(() => {
        window.postMessage(
          { type: "QIANCHUAN_MATERIAL_EXTENSION_ACK", ok: true },
          window.location.origin
        );
      })
      .catch((error) => {
        window.postMessage(
          {
            type: "QIANCHUAN_MATERIAL_EXTENSION_ACK",
            ok: false,
            error: error.message,
          },
          window.location.origin
        );
      });
  });
}

function collectFromTables() {
  const records = collectMaterialTables().flatMap((table) => table.rows);
  return {
    records,
    meta: {
      tableCount: document.querySelectorAll("table").length,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "QIANCHUAN_COLLECT_MATERIALS") return false;

  try {
    const result = collectFromTables();
    sendResponse({
      ok: true,
      tabType: message.tabType || "video",
      records: sortBySpend(result.records),
      meta: result.meta,
    });
  } catch (error) {
    sendResponse({
      ok: false,
      error: error.message || "采集失败",
    });
  }
  return true;
});

if (isWorkbenchPage()) {
  installWorkbenchBridge();
}

if (isQianchuanPage()) {
  wait(1600).then(runPendingCapture);
}
