const { randomUUID } = require("node:crypto");

const DEFAULT_ATTEMPT_TTL_MS = 12 * 60 * 1000;

function coordinatorError(message, code = "collection_execution_coordinator_error") {
  const error = new Error(message);
  error.code = code;
  error.expose = true;
  return error;
}

function createCollectionExecutionCoordinator({
  registry,
  now = () => new Date(),
  createAttemptId = randomUUID,
  attemptTtlMs = DEFAULT_ATTEMPT_TTL_MS,
} = {}) {
  if (!registry || typeof registry.issueAttempt !== "function" || typeof registry.transitionAttempt !== "function") {
    throw new Error("collection execution coordinator requires terminal session registry");
  }
  if (!Number.isFinite(attemptTtlMs) || attemptTtlMs <= 0) {
    throw coordinatorError("执行租约时长不正确", "collection_execution_coordinator_invalid_ttl");
  }

  function timestamp() {
    return now().toISOString();
  }

  async function issue(input = {}) {
    const issuedAt = timestamp();
    const requestedTtlMs = Number(input.attemptTtlMs);
    const ttlMs = Number.isFinite(requestedTtlMs) && requestedTtlMs > 0 ? requestedTtlMs : attemptTtlMs;
    return registry.issueAttempt({
      ...input,
      id: createAttemptId(),
      sessionState: input.sessionState || (input.kind === "validation" ? "verifying" : "busy"),
      issuedAt,
      expiresAt: new Date(Date.parse(issuedAt) + ttlMs).toISOString(),
    });
  }

  async function dispatch(context = {}) {
    return registry.transitionAttempt({ ...context, state: "dispatched" });
  }

  async function accept(context = {}) {
    return registry.transitionAttempt({ ...context, state: "accepted" });
  }

  async function finalize(context = {}) {
    return registry.transitionAttempt({ ...context, state: "finalized" });
  }

  async function recover() {
    const expired = await registry.expireAttempts(now());
    return {
      expired,
      active: registry.listAttempts().filter((attempt) => ["issued", "dispatched", "accepted"].includes(attempt.state)),
    };
  }

  return { issue, dispatch, accept, finalize, recover };
}

module.exports = {
  DEFAULT_ATTEMPT_TTL_MS,
  createCollectionExecutionCoordinator,
};
