export function isAbortError(error) {
  return error?.name === "AbortError";
}

export function createLatestRequestGate() {
  let sequence = 0;
  let activeController = null;

  return {
    start() {
      activeController?.abort();
      const controller = new AbortController();
      const requestSequence = ++sequence;
      activeController = controller;

      return {
        signal: controller.signal,
        isLatest() {
          return (
            requestSequence === sequence &&
            activeController === controller &&
            !controller.signal.aborted
          );
        },
      };
    },

    abort() {
      sequence += 1;
      activeController?.abort();
      activeController = null;
    },
  };
}
