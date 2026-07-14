import { handleRequest } from "./handlers";
import { mockDelay } from "./delay";
import { getDemoScenarioController } from "./scenarioState";

function throwRequestError(result) {
  if (!(result instanceof Error)) return;
  const error = new Error(result.message);
  error.status = result.status || 500;
  error.data = result.data;
  throw error;
}

async function request(method, path, body, options = {}) {
  const scenario = getDemoScenarioController();
  const effect = scenario.prepareRequest({
    method,
    path,
    delay: options.delay ?? 250,
  });
  await mockDelay(effect.delay, { signal: options.signal });
  if (effect.shouldError) throw scenario.createError(effect);

  const result = handleRequest(method, path, body, options);
  throwRequestError(result);
  return scenario.applyResult(result, effect);
}

async function download(path, fallbackFilename = "download", options = {}) {
  const scenario = getDemoScenarioController();
  const effect = scenario.prepareRequest({ method: "GET", path, delay: 400 });
  await mockDelay(effect.delay, { signal: options.signal });
  if (effect.shouldError) throw scenario.createError(effect);

  const result = handleRequest("GET", path, null, {
    headers: { Accept: "application/octet-stream" },
  });
  throwRequestError(result);
  const scenarioResult = scenario.applyResult(result, effect);
  const blob =
    scenarioResult instanceof Blob
      ? scenarioResult
      : new Blob([JSON.stringify(scenarioResult, null, 2)], {
          type: "application/octet-stream",
        });
  return {
    blob,
    filename: scenarioResult.filename || fallbackFilename,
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
