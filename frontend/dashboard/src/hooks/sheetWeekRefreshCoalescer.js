export function createWeekRefreshCoalescer(runRefresh) {
  let inFlight = false;
  let trailingQueued = false;
  let trailingRunning = false;
  let promise = null;

  function request() {
    if (inFlight) {
      if (!trailingRunning) trailingQueued = true;
      return promise;
    }

    inFlight = true;
    promise = (async () => {
      try {
        const first = await runRefresh();
        if (trailingQueued) {
          trailingQueued = false;
          trailingRunning = true;
          await runRefresh();
        }
        return first;
      } finally {
        inFlight = false;
        trailingRunning = false;
        promise = null;
      }
    })();
    return promise;
  }

  return { request };
}
