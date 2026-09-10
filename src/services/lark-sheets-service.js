const ROOT = "https://open.feishu.cn/open-apis/";
const MAX_BYTES = 1024 * 1024;
class SheetsError extends Error {
  constructor(code, status = 502) {
    super(code);
    this.code = code;
    this.status = status;
    this.expose = true;
  }
}
function fail(code, status) { throw new SheetsError(code, status); }
function identifier(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail("LARK_SHEETS_TARGET_INVALID", 400);
  return value;
}
function rectangle(range) {
  const m = typeof range === "string" && /^([A-Z]{1,3})([1-9]\d{0,5}):([A-Z]{1,3})([1-9]\d{0,5})$/.exec(range);
  if (!m) fail("LARK_SHEETS_RANGE_INVALID", 400);
  const column = text => [...text].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const cols = column(m[3]) - column(m[1]) + 1;
  const rows = Number(m[4]) - Number(m[2]) + 1;
  if (cols < 1 || rows < 1 || cols * rows > 5000) fail("LARK_SHEETS_RANGE_INVALID", 400);
  return { rows, cols };
}

// Internal read adapter. Trusted callers supply targets; client URLs are never accepted.
function createLarkSheetsService({ appId, appSecret, targets = [], fetchImpl = globalThis.fetch, timeoutMs = 15000, enableWrites = false } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) fail("LARK_SHEETS_TIMEOUT_INVALID", 400);
  const allowed = new Set(targets.map(t => `${identifier(t.spreadsheetToken)}/${identifier(t.sheetId)}`));
  function targetPath(target) {
    const key = `${identifier(target?.spreadsheetToken)}/${identifier(target?.sheetId)}`;
    if (!allowed.has(key)) fail("LARK_SHEETS_TARGET_FORBIDDEN", 403);
    return key.split("/");
  }
  async function json(path, options, signal) {
    const response = await fetchImpl(ROOT + path, { ...options, signal, redirect: "error" });
    if (!response.ok) fail(response.status === 429 ? "LARK_SHEETS_RATE_LIMITED" : "LARK_SHEETS_HTTP_ERROR", response.status === 429 ? 429 : 502);
    if (!response.body) fail("LARK_SHEETS_RESPONSE_INVALID");
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          fail("LARK_SHEETS_RESPONSE_TOO_LARGE");
        }
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock(); }
    let data;
    try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { fail("LARK_SHEETS_RESPONSE_INVALID"); }
    if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.code !== "number") fail("LARK_SHEETS_RESPONSE_INVALID");
    if (data.code !== 0) fail("LARK_SHEETS_UPSTREAM_REJECTED");
    return data;
  }
  async function read(path, signal, body, beforeSend) {
    if (!appId || !appSecret || typeof fetchImpl !== "function") fail("LARK_SHEETS_NOT_CONFIGURED", 503);
    const controller = new AbortController();
    const abort = () => controller.abort();
    let timedOut = false;
    if (signal?.aborted) fail("LARK_SHEETS_ABORTED", 499);
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      const auth = await json("auth/v3/tenant_access_token/internal", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      }, controller.signal);
      if (typeof auth.tenant_access_token !== "string" || !auth.tenant_access_token.trim()) fail("LARK_SHEETS_AUTH_INVALID");
      beforeSend?.();
      const result = await json(path, { method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${auth.tenant_access_token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, controller.signal);
      if (controller.signal.aborted) fail(timedOut ? "LARK_SHEETS_TIMEOUT" : "LARK_SHEETS_ABORTED", timedOut ? 504 : 499);
      return result.data;
    } catch (error) {
      if (controller.signal.aborted) fail(timedOut ? "LARK_SHEETS_TIMEOUT" : "LARK_SHEETS_ABORTED", timedOut ? 504 : 499);
      if (error instanceof SheetsError) throw error;
      // Never attach upstream messages, request headers, credentials or causes.
      fail("LARK_SHEETS_NETWORK_ERROR");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  return {
    ...(enableWrites === true ? { async writeScheduleCells(target, row, cells, { signal, notAfter } = {}) {
      const [book, sheetId] = targetPath(target);
      const columns = target.region === "left" ? ["A", "B", "D", "E"] : target.region === "right" ? ["I", "J", "L", "M"] : [];
      if (!Number.isSafeInteger(row) || row < 2 || row > 999999 || columns.length !== 4 ||
          !Array.isArray(cells) || cells.length !== 4 || !columns.every((column, i) =>
            cells[i]?.column === column && cells[i].row === row && typeof cells[i].value === "string" &&
            cells[i].value.trim() && cells[i].value.length <= 40000 && !/^\s*=/.test(cells[i].value)))
        fail("LARK_SHEETS_WRITE_INVALID", 400);
      const valueRanges = cells.map(cell => ({ range: `${sheetId}!${cell.column}${row}:${cell.column}${row}`, values: [[cell.value]] }));
      const data = await read(`sheets/v2/spreadsheets/${book}/values_batch_update`, signal, { valueRanges }, () => {
        if (notAfter !== undefined && (!Number.isFinite(notAfter) || Date.now() >= notAfter)) fail("LARK_SHEETS_ALREADY_STARTED", 409);
      });
      if (data?.spreadsheetToken !== book || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
          !Array.isArray(data.responses) || data.responses.length !== 4 || !valueRanges.every(item =>
            data.responses.filter(r => r?.spreadsheetToken === book && r.updatedRange === item.range &&
              r.updatedRows === 1 && r.updatedColumns === 1 && r.updatedCells === 1).length === 1))
        fail("LARK_SHEETS_WRITE_RECEIPT_INVALID");
      return { revision: data.revision, rangeCount: 4 };
    } } : {}),
    async getStructure(target, { signal } = {}) {
      const [book, sheetId] = targetPath(target);
      const data = await read(`sheet_ai/v2/spreadsheets/${book}/tools/invoke_read`, signal, {
        tool_name: "get_sheet_structure", input: JSON.stringify({ excel_id: book, sheet_id: sheetId, info_type: "all" }),
      });
      let structure;
      if (typeof data?.output !== "string") fail("LARK_SHEETS_RESPONSE_INVALID");
      try { structure = JSON.parse(data.output); } catch { fail("LARK_SHEETS_RESPONSE_INVALID"); }
      if (structure?.sheet_id !== sheetId || typeof structure.sheet_name !== "string" ||
          !/^A1:[A-Z]{1,3}[1-9]\d{0,5}$/.test(structure.range) ||
          !Number.isSafeInteger(structure.revision) || structure.revision < 0 ||
          (structure.truncated !== undefined && structure.truncated !== false) ||
          (structure.has_more !== undefined && structure.has_more !== false)) fail("LARK_SHEETS_RESPONSE_INVALID");
      const result = { sheetId, title: structure.sheet_name, range: structure.range, revision: structure.revision };
      for (const key of ["hidden_rows", "hidden_columns", "merged_cells", "row_groups", "column_groups", "row_heights", "column_widths"]) {
        if (!Array.isArray(structure[key]) || structure[key].some(item => item === null)) fail("LARK_SHEETS_RESPONSE_INVALID");
        result[key] = structure[key];
      }
      return result;
    },
    async checkEditPermission(target, { signal } = {}) {
      const [book] = targetPath(target);
      const data = await read(`drive/v1/permissions/${book}/members/auth?action=edit&type=sheet`, signal);
      if (typeof data?.auth_result !== "boolean") fail("LARK_SHEETS_RESPONSE_INVALID");
      return { spreadsheetToken: book, canEdit: data.auth_result };
    },
    async getSheet(target, { signal } = {}) {
      const [book, sheetId] = targetPath(target);
      const data = await read(`sheets/v3/spreadsheets/${book}/sheets/${sheetId}`, signal);
      const sheet = data?.sheet;
      const grid = sheet?.grid_properties;
      if (sheet?.sheet_id !== sheetId || typeof sheet.title !== "string" ||
          !Number.isSafeInteger(grid?.row_count) || grid.row_count < 1 ||
          !Number.isSafeInteger(grid?.column_count) || grid.column_count < 1) fail("LARK_SHEETS_RESPONSE_INVALID");
      const layout = {};
      if (sheet.hidden !== undefined) {
        if (typeof sheet.hidden !== "boolean") fail("LARK_SHEETS_RESPONSE_INVALID");
        layout.hidden = sheet.hidden;
      }
      for (const key of ["frozen_row_count", "frozen_column_count"]) {
        if (grid[key] !== undefined) {
          if (!Number.isSafeInteger(grid[key]) || grid[key] < 0 ||
              grid[key] > grid[key === "frozen_row_count" ? "row_count" : "column_count"]) fail("LARK_SHEETS_RESPONSE_INVALID");
          layout[key] = grid[key];
        }
      }
      // Missing layout fields stay unknown, never default to visible/unprotected.
      return { sheetId, title: sheet.title, rowCount: grid.row_count, columnCount: grid.column_count,
        ...(Object.keys(layout).length ? { layout } : {}) };
    },
    async readRange(target, range, { signal, formula = false, expectedRevision } = {}) {
      const [book, sheetId] = targetPath(target);
      const dimensions = rectangle(range);
      if (typeof formula !== "boolean" || (expectedRevision !== undefined &&
          (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0))) fail("LARK_SHEETS_READ_OPTIONS_INVALID", 400);
      const requested = `${sheetId}!${range}`;
      const data = await read(`sheets/v2/spreadsheets/${book}/values/${encodeURIComponent(requested)}${formula ? "?valueRenderOption=Formula" : ""}`, signal);
      const valueRange = data?.valueRange;
      if (data?.spreadsheetToken !== book || valueRange?.range !== requested ||
          !Number.isSafeInteger(data?.revision) || data.revision < 0 ||
          !Array.isArray(valueRange.values) || valueRange.values.length > dimensions.rows ||
          valueRange.values.some(row => !Array.isArray(row) || row.length > dimensions.cols)) fail("LARK_SHEETS_RESPONSE_INVALID");
      if (expectedRevision !== undefined && data.revision !== expectedRevision) fail("LARK_SHEETS_REVISION_CHANGED", 409);
      // Sparse values do not prove empty cells, absent images or safe writes.
      return { range: requested, revision: data.revision, values: valueRange.values,
        renderMode: formula ? "formula" : "default",
        dense: valueRange.values.length === dimensions.rows && valueRange.values.every(row => row.length === dimensions.cols),
        safeToWrite: false };
    },
    async listFloatImages(target, { signal } = {}) {
      const [book, sheetId] = targetPath(target);
      const data = await read(`sheets/v3/spreadsheets/${book}/sheets/${sheetId}/float_images/query`, signal);
      if (!Array.isArray(data?.items) || (data.has_more !== undefined && data.has_more !== false) ||
          (data.page_token !== undefined && data.page_token !== "") || data.truncated === true) fail("LARK_SHEETS_RESPONSE_INVALID");
      const ids = new Set();
      const items = data.items.map(item => {
        if (!item || typeof item.float_image_id !== "string" || !item.float_image_id || ids.has(item.float_image_id) ||
            typeof item.range !== "string" || !item.range.startsWith(`${sheetId}!`) ||
            !/^[A-Z]{1,3}[1-9]\d{0,5}:[A-Z]{1,3}[1-9]\d{0,5}$/.test(item.range.slice(sheetId.length + 1)) ||
            ![item.width, item.height].every(n => Number.isFinite(n) && n > 0) ||
            ![item.offset_x, item.offset_y].every(n => Number.isFinite(n) && n >= 0)) fail("LARK_SHEETS_RESPONSE_INVALID");
        ids.add(item.float_image_id);
        // Position evidence only: omit image tokens and download URLs.
        return { id: item.float_image_id, range: item.range, width: item.width, height: item.height,
          offsetX: item.offset_x, offsetY: item.offset_y };
      });
      return { sheetId, items, safeToWrite: false };
    },
  };
}
module.exports = { createLarkSheetsService };
