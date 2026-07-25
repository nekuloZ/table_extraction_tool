const API_BASE = import.meta.env.VITE_API_BASE ?? "";

const INTERNAL_TOKEN_STORAGE_KEY = "internalWriteToken";
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// 最小内部写权限（目标架构 §5.3）：写操作带 X-Internal-Token。
// token 存 localStorage；401 时提示用户输入一次后重试。
function readInternalToken() {
  try {
    return window.localStorage?.getItem(INTERNAL_TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function askInternalToken() {
  const input = window.prompt?.("写操作需要内部令牌（X-Internal-Token），请输入：");
  const token = String(input || "").trim();
  if (token) {
    try {
      window.localStorage?.setItem(INTERNAL_TOKEN_STORAGE_KEY, token);
    } catch {
      // 忽略存储失败，本次仍用内存中的 token
    }
  }
  return token;
}

export function eventStreamUrl() {
  return `${API_BASE}/api/events`;
}

async function request(method, path, body, options = {}) {
  const url = `${API_BASE}${path}`;
  const upperMethod = String(method || "GET").toUpperCase();
  const init = {
    method,
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
    ...options,
  };
  if (MUTATING_METHODS.has(upperMethod)) {
    const token = readInternalToken();
    if (token && !init.headers["X-Internal-Token"]) {
      init.headers["X-Internal-Token"] = token;
    }
  }

  if (body) {
    if (body instanceof FormData) {
      init.body = body;
    } else {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
  }

  let response = await fetch(url, init);
  if (response.status === 401 && MUTATING_METHODS.has(upperMethod)) {
    const token = askInternalToken();
    if (token) {
      init.headers["X-Internal-Token"] = token;
      response = await fetch(url, init);
    }
  }
  const contentType = response.headers.get("content-type") || "";
  let data;
  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const errorMessage = data?.error ?? `HTTP ${response.status}`;
    const error = new Error(errorMessage);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

function filenameFromDisposition(value, fallback = "download") {
  const header = String(value || "");
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return fallback;
    }
  }
  const asciiMatch = header.match(/filename="([^"]+)"/i);
  return asciiMatch?.[1] || fallback;
}

async function download(path, fallbackFilename = "download") {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      Accept: "application/octet-stream",
    },
  });
  if (!response.ok) {
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();
    const error = new Error(data?.error ?? `HTTP ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(
      response.headers.get("content-disposition"),
      fallbackFilename
    ),
  };
}

export const api = {
  get: (path, options) => request("GET", path, null, options),
  post: (path, body, options) => request("POST", path, body, options),
  put: (path, body, options) => request("PUT", path, body, options),
  patch: (path, body, options) => request("PATCH", path, body, options),
  delete: (path, options) => request("DELETE", path, null, options),
  download,
};
