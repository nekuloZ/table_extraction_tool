import { createEmployeeFetch } from "./auth/employeeFetch";

const API_BASE = import.meta.env.VITE_API_BASE ?? "";
const employeeFetch = createEmployeeFetch();

export function eventStreamUrl() {
  return `${API_BASE}/api/events`;
}

async function request(method, path, body, options = {}) {
  const url = `${API_BASE}${path}`;
  const init = {
    ...options,
    method,
    headers: new Headers(options.headers),
  };
  if (!init.headers.has("Accept")) init.headers.set("Accept", "application/json");
  if (body) {
    if (body instanceof FormData) {
      init.body = body;
    } else {
      init.headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(body);
    }
  }

  const response = await employeeFetch(url, init);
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
    error.code = data?.code;
    error.details = data?.details;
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
  const response = await employeeFetch(`${API_BASE}${path}`, {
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
    error.code = data?.code;
    error.details = data?.details;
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
  delete: (path, body, options) => request("DELETE", path, body, options),
  download,
};
