export function createLatestRequestGuard() {
  let currentRequest = 0;

  return {
    begin() {
      currentRequest += 1;
      return currentRequest;
    },
    isCurrent(requestId) {
      return requestId === currentRequest;
    },
    invalidate() {
      currentRequest += 1;
    },
}
  };
