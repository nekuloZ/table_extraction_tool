function createCompetitorCollectionScheduler({
  service,
  now = () => new Date(),
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  intervalMs = 60_000,
  onError = (error) => console.error("Competitor collection scheduler failed", error),
} = {}) {
  if (!service || typeof service.reconcileScheduledRuns !== "function") {
    throw new Error("competitor collection scheduler requires reconcileScheduledRuns");
  }

  let timer = null;

  async function tick() {
    return service.reconcileScheduledRuns({ current: now() });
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

  return { start, stop, tick };
}

module.exports = { createCompetitorCollectionScheduler };
