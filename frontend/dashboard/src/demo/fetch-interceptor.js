import { handleRequest } from "./handlers";
import { mockDelay } from "./delay";
import { getDemoScenarioController } from "./scenarioState";

const originalFetch = window.fetch;

function parseBody(init) {
  const body = init?.body;
  if (!body) return undefined;
  if (body instanceof FormData) return Object.fromEntries(body.entries());
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return body;
    }
  }
  return body;
}

export function installFetchInterceptor() {
  if (window.__demoFetchInterceptorInstalled) return;
  window.__demoFetchInterceptorInstalled = true;

  window.fetch = async function demoFetch(input, init) {
    const url = typeof input === "string" ? input : input.url;
    if (!url.startsWith("/api/") && !url.includes("/api/")) {
      return originalFetch(input, init);
    }

    const method = (init?.method || "GET").toUpperCase();
    const body = parseBody(init);
    const signal =
      init?.signal || (typeof input === "object" ? input.signal : undefined);
    const scenario = getDemoScenarioController();
    const effect = scenario.prepareRequest({
      method,
      path: url,
      delay: init?.__demoDelay ?? 250,
    });
    await mockDelay(effect.delay, { signal });

    if (effect.shouldError) {
      const error = scenario.createError(effect);
      return new Response(JSON.stringify({ error: error.message, ...error.data }), {
        status: error.status,
        headers: { "content-type": "application/json" },
      });
    }

    const result = handleRequest(method, url, body);
    if (result instanceof Error) {
      return new Response(JSON.stringify({ error: result.message }), {
        status: result.status || 500,
        headers: { "content-type": "application/json" },
      });
    }

    const responseBody = scenario.applyResult(result, effect);
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}
