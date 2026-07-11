import { handleRequest } from "./handlers";
import { mockDelay } from "./delay";

const originalFetch = window.fetch;

function parseBody(init) {
  const body = init?.body;
  if (!body) return undefined;
  if (body instanceof FormData) return {};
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
    await mockDelay(init?.__demoDelay ?? 250);

    const result = handleRequest(method, url, body);
    if (result instanceof Error) {
      return new Response(JSON.stringify({ error: result.message }), {
        status: result.status || 500,
        headers: { "content-type": "application/json" },
      });
    }

    const responseBody = result;
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}
