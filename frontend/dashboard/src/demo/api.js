import { handleRequest } from "./handlers";
import { mockDelay } from "./delay";

async function request(method, path, body, options = {}) {
  await mockDelay(options.delay ?? 250);
  const result = handleRequest(method, path, body, options);
  if (result instanceof Error) {
    const error = new Error(result.message);
    error.status = result.status || 500;
    error.data = result.data;
    throw error;
  }
  return result;
}

async function download(path, fallbackFilename = "download") {
  await mockDelay(400);
  const result = handleRequest("GET", path, null, {
    headers: { Accept: "application/octet-stream" },
  });
  if (result instanceof Error) {
    const error = new Error(result.message);
    error.status = result.status || 500;
    error.data = result.data;
    throw error;
  }
  const blob =
    result instanceof Blob
      ? result
      : new Blob([JSON.stringify(result, null, 2)], {
          type: "application/octet-stream",
        });
  return {
    blob,
    filename: result.filename || fallbackFilename,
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
