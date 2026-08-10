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
  let tickInFlight = false;

  async function tick() {
    if (tickInFlight) return { skipped: "tick_in_flight" };
    tickInFlight = true;
    try {
      const reconciliation = await service.reconcileScheduledRuns({ current: now() });
      if (typeof service.repairPendingProjections !== "function") return reconciliation;
      const repair = await service.repairPendingProjections({
        limit: 10,
        deadlineAt: new Date(now().getTime() + 20_000),
      });
      return { ...reconciliation, projectionRepair: repair };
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

  return { start, stop, tick };
}

module.exports = { createCompetitorCollectionScheduler };
