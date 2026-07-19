const {
  isShanghaiScheduledMinute,
  scheduledForShanghaiSeven,
} = require("../domain/competitor-collection");

function createCompetitorCollectionScheduler({
  service,
  now = () => new Date(),
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  intervalMs = 30_000,
  onError = (error) => console.error("Competitor collection scheduler failed", error),
} = {}) {
  if (!service || typeof service.dispatchScheduledRuns !== "function") {
    throw new Error("competitor collection scheduler requires dispatchScheduledRuns");
  }

  let timer = null;

  async function tick() {
    const current = now();
    if (!isShanghaiScheduledMinute(current)) return null;
    return service.dispatchScheduledRuns({
      scheduledFor: scheduledForShanghaiSeven(current),
    });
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
    start,
    stop,
    tick,
  };
}

module.exports = {
  createCompetitorCollectionScheduler,
};
