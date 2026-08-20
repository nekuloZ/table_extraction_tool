const { randomUUID } = require("node:crypto");

function errorMessage(error) {
  return String(error?.message || "schedule projection failed").slice(0, 500);
}

function retryDelayMs(attemptCount, {
  baseRetryMs,
  maxRetryMs,
}) {
  const exponent = Math.max(0, Number(attemptCount || 1) - 1);
  return Math.min(maxRetryMs, baseRetryMs * 2 ** exponent);
}

function createScheduleProjectionWorker({
  repository,
  projector,
  now = () => new Date(),
  createClaimToken = randomUUID,
  leaseTtlSeconds = 5 * 60,
  baseRetryMs = 30_000,
  maxRetryMs = 5 * 60_000,
  maxAttempts = 5,
  intervalMs = 30_000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  onError = (error) => console.error("Schedule projection worker failed", error),
  onWarning = (warning) => console.warn("Schedule projection preserved facts", warning),
} = {}) {
  if (!repository) throw new Error("schedule projection worker requires repository");
  for (const method of [
    "recoverExpiredProjectionTasks",
    "claimNextProjectionTask",
    "failProjectionTask",
  ]) {
    if (typeof repository[method] !== "function") {
      throw new Error(`schedule projection worker requires repository.${method}`);
    }
  }
  if (typeof projector?.projectDay !== "function") {
    throw new Error("schedule projection worker requires projector.projectDay");
  }

  let timer = null;
  let tickInFlight = false;

  async function recoverExpired({ current = now() } = {}) {
    const recovered = await repository.recoverExpiredProjectionTasks({ now: current });
    return { recovered: recovered.length, tasks: recovered };
  }

  async function runOnce({ limit = 10, deadlineAt = null } = {}) {
    const outcomes = [];
    const boundedLimit = Math.max(0, Math.min(Number(limit) || 0, 100));
    for (let index = 0; index < boundedLimit; index += 1) {
      const current = now();
      if (deadlineAt && current >= deadlineAt) break;
      const claimToken = createClaimToken();
      const task = await repository.claimNextProjectionTask({
        claimToken,
        now: current,
        leaseTtlSeconds,
      });
      if (!task) break;

      try {
        const projection = await projector.projectDay({
          businessDate: task.businessDate,
          projectionType: task.projectionType,
          generation: task.generation,
          claimToken,
        });
        const preserved = Array.isArray(projection?.preserved) ? projection.preserved : [];
        if (preserved.length) {
          try {
            onWarning({
              event: "schedule_projection_preserved_facts",
              businessDate: task.businessDate,
              projectionType: task.projectionType,
              generation: task.generation,
              preserved,
            });
          } catch (warningError) {
            onError(warningError);
          }
        }
        outcomes.push({ task, status: projection?.status || "stale", projection });
      } catch (error) {
        const exhausted = task.attemptCount >= maxAttempts;
        const status = exhausted ? "failed" : "retrying";
        const nextAttemptAt = exhausted
          ? null
          : new Date(now().getTime() + retryDelayMs(task.attemptCount, {
            baseRetryMs,
            maxRetryMs,
          }));
        const failed = await repository.failProjectionTask({
          businessDate: task.businessDate,
          projectionType: task.projectionType,
          generation: task.generation,
          claimToken,
          status,
          errorMessage: errorMessage(error),
          errorCode: error?.code || null,
          errorDetails: error?.details || null,
          nextAttemptAt,
        });
        outcomes.push({ task, status: failed ? status : "stale", error: errorMessage(error) });
      }
    }
    return {
      attempted: outcomes.length,
      succeeded: outcomes.filter((outcome) => outcome.status === "succeeded").length,
      retrying: outcomes.filter((outcome) => outcome.status === "retrying").length,
      failed: outcomes.filter((outcome) => outcome.status === "failed").length,
      blocked: outcomes.filter((outcome) => outcome.status === "blocked").length,
      stale: outcomes.filter((outcome) => outcome.status === "stale").length,
      outcomes,
    };
  }

  async function drain(options = {}) {
    const recovery = await recoverExpired({ current: options.current || now() });
    const result = await runOnce(options);
    return { ...result, recovered: recovery.recovered };
  }

  async function tick() {
    if (tickInFlight) return { skipped: "tick_in_flight" };
    tickInFlight = true;
    try {
      return await drain({
        limit: 10,
        deadlineAt: new Date(now().getTime() + 20_000),
      });
    } finally {
      tickInFlight = false;
    }
  }

  function start() {
    if (timer) return;
    tick().catch(onError);
    timer = setIntervalFn(() => {
      tick().catch(onError);
    }, intervalMs);
    if (typeof timer?.unref === "function") timer.unref();
  }

  function stop() {
    if (!timer) return;
    clearIntervalFn(timer);
    timer = null;
  }

  return {
    drain,
    recoverExpired,
    runOnce,
    start,
    stop,
    tick,
  };
}

module.exports = {
  createScheduleProjectionWorker,
  retryDelayMs,
};
