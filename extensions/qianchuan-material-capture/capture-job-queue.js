// 通用串行采集队列：只管理顺序、活跃任务和任务范围，不理解页面或上传协议。
(function initCaptureJobQueue(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureJobQueue = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureJobQueueApi() {
  function create({ now = () => new Date(), idFactory } = {}) {
    let queue = Promise.resolve();
    let depth = 0;
    let activeJob = null;
    const nextId =
      typeof idFactory === "function"
        ? idFactory
        : () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    function state() {
      return {
        running: Boolean(activeJob),
        pending: depth,
        active: activeJob,
      };
    }

    function enqueue(label, job, meta = {}) {
      if (typeof job !== "function") throw new Error("采集队列任务必须是函数");
      const queueId = nextId();
      const enqueuedAt = now().toISOString();
      depth += 1;

      const run = queue
        .catch(() => {})
        .then(async () => {
          activeJob = {
            id: queueId,
            label: meta.label || label,
            ...meta,
            enqueuedAt,
            startedAt: now().toISOString(),
          };
          try {
            return await job();
          } finally {
            depth = Math.max(0, depth - 1);
            activeJob = null;
          }
        });

      queue = run.catch(() => {});
      return run;
    }

    function updateActive(updates = {}) {
      if (!activeJob) return;
      activeJob = {
        ...activeJob,
        ...updates,
        updatedAt: now().toISOString(),
      };
    }

    function isInternalScreenshotRequest(input = {}) {
      const executorInstanceId = String(input.executorInstanceId || "");
      return Boolean(executorInstanceId && activeJob?.executorInstanceId === executorInstanceId);
    }

    function screenshotScope(input = {}) {
      const executorInstanceId = String(input.executorInstanceId || "");
      const activeScope =
        executorInstanceId && activeJob?.executorInstanceId === executorInstanceId
          ? activeJob
          : {};
      return {
        roomName: String(input.roomName || activeScope.roomName || "").trim(),
        accountName: String(input.accountName || activeScope.accountName || "").trim(),
      };
    }

    return {
      enqueue,
      isInternalScreenshotRequest,
      screenshotScope,
      state,
      updateActive,
    };
  }

  return { create };
});
