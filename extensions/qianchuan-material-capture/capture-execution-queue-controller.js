// 采集执行队列：统一串行执行、活跃任务状态和截图任务范围，不读取页面或处理上传。
(function initCaptureExecutionQueueController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureExecutionQueueController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureExecutionQueueControllerApi() {
  function create(dependencies = {}) {
    const {
      CaptureJobQueue,
      captureProfile,
      captureScreenshotToLocal,
      now = () => new Date(),
    } = dependencies;
    const captureJobQueue = CaptureJobQueue.create();

    function captureExecutorQueueState() {
      return captureJobQueue.state();
    }

    function enqueueCaptureExecutorJob(label, job, meta = {}) {
      return captureJobQueue.enqueue(label, job, meta);
    }

    function captureExecutorLabel(input = {}) {
      const profile = input.profileId ? captureProfile(input.profileId) : null;
      const base =
        input.name ||
        input.executorName ||
        input.profileLabel ||
        profile?.label ||
        "采集任务";
      const scope = [input.roomName, input.accountName].filter(Boolean).join(" · ");
      return scope ? `${base} · ${scope}` : base;
    }

    function updateActiveCaptureExecutorJob(updates = {}) {
      captureJobQueue.updateActive(updates);
    }

    function setActiveCaptureExecutorStep(
      executor = {},
      index = 0,
      total = 1,
      triggerType = "manual"
    ) {
      updateActiveCaptureExecutorJob({
        label: captureExecutorLabel(executor),
        triggerType,
        executorInstanceId: executor.id || "",
        executorName: executor.name || "",
        profileId: executor.profileId || "",
        profileLabel: executor.profileLabel || captureProfile(executor.profileId).label,
        roomName: executor.roomName || "",
        accountName: executor.accountName || "",
        stepIndex: index + 1,
        stepTotal: total,
        stepStartedAt: now().toISOString(),
      });
    }

    function isInternalCaptureScreenshotRequest(input = {}) {
      return captureJobQueue.isInternalScreenshotRequest(input);
    }

    function captureScreenshotScope(input = {}) {
      return captureJobQueue.screenshotScope(input);
    }

    async function captureScreenshotWithQueue(sender, input = {}) {
      if (isInternalCaptureScreenshotRequest(input)) {
        return captureScreenshotToLocal(sender, input);
      }
      return enqueueCaptureExecutorJob(
        "screenshot-capture",
        () => captureScreenshotToLocal(sender, input),
        {
          triggerType: "screenshot",
          executorInstanceId: input.executorInstanceId || "",
          profileId: input.profileId || "",
          roomName: input.roomName || "",
          accountName: input.accountName || "",
          label: captureExecutorLabel({ ...input, name: "截图采集" }),
        }
      );
    }

    return {
      captureExecutorLabel,
      captureExecutorQueueState,
      captureScreenshotScope,
      captureScreenshotWithQueue,
      enqueueCaptureExecutorJob,
      isInternalCaptureScreenshotRequest,
      setActiveCaptureExecutorStep,
      updateActiveCaptureExecutorJob,
    };
  }

  return { create };
});
