// 采集执行器协议：管理本机凭据、当前任务与服务端的登记、领取和回报。
(function initCaptureExecutorController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CaptureExecutorController = api;
})(typeof globalThis === "object" ? globalThis : self, function createCaptureExecutorControllerApi() {
  function create(dependencies = {}) {
    const {
      activeTaskKey,
      chrome,
      executorKey,
      normalizeBaseUrl,
      requestJson,
      resolveBrowserSessionWorkstation,
    } = dependencies;

    async function deviceProof() {
      const workstation = await resolveBrowserSessionWorkstation?.();
      if (!workstation?.id || !workstation?.credential) throw new Error("设备凭据不可用，请先连接已授权电脑");
      return { deviceId: workstation.id, deviceCredential: workstation.credential };
    }

    async function getExecutor() {
      const result = await chrome.storage.local.get([executorKey]);
      return result[executorKey] || null;
    }

    async function saveExecutor(executor) {
      await chrome.storage.local.set({ [executorKey]: executor });
    }

    async function clearExecutor() {
      await chrome.storage.local.remove([executorKey, activeTaskKey]);
    }

    async function getActiveTask() {
      const result = await chrome.storage.local.get([activeTaskKey]);
      return result[activeTaskKey] || null;
    }

    async function saveActiveTask(task) {
      await chrome.storage.local.set({ [activeTaskKey]: task });
    }

    async function clearActiveTask() {
      await chrome.storage.local.remove([activeTaskKey]);
    }

    async function registerExecutor(input = {}) {
      if ((await getActiveTask())?.id) throw new Error("仍有未完成采集任务，请先核查，不能覆盖执行器登记");
      const proof = await deviceProof();
      const baseUrl = normalizeBaseUrl(input.baseUrl);
      await chrome.storage.sync.set({ baseUrl });
      const executor = await requestJson("/api/capture/executors", {
        method: "POST",
        body: {
          ...proof,
          connectionId: input.connectionId,
          name: input.name,
          executorType: input.executorType || "qianchuan_material",
          roomName: input.roomName,
          accountName: input.accountName,
          pageKind: input.pageKind || "qianchuan_material",
          capabilities: ["js_capture"],
          pageUrl: input.pageUrl,
          pageTitle: input.pageTitle,
        },
      });
      await saveExecutor(executor);
      return executor;
    }

    async function heartbeat(input = {}) {
      const executor = await getExecutor();
      if (!executor?.id || !executor?.secret) return null;
      const updated = await requestJson(
        `/api/capture/executors/${encodeURIComponent(executor.id)}/heartbeat`,
        {
          method: "POST",
          body: {
            ...await deviceProof(),
            secret: executor.secret,
            status: input.status || "idle",
            pageUrl: input.pageUrl,
            pageTitle: input.pageTitle,
            errorCode: input.errorCode,
          },
        }
      );
      await saveExecutor({ ...executor, ...updated, secret: executor.secret });
      return updated;
    }

    async function claimTask(input = {}) {
      const executor = await getExecutor();
      if (!executor?.id || !executor?.secret) return null;
      const activeTask = await getActiveTask();
      if (activeTask?.id) {
        await heartbeat({ ...input, status: "running" });
        return activeTask;
      }
      const task = await requestJson(
        `/api/capture/executors/${encodeURIComponent(executor.id)}/claim`,
        {
          method: "POST",
          body: {
            ...await deviceProof(),
            secret: executor.secret,
            pageUrl: input.pageUrl,
            pageTitle: input.pageTitle,
          },
        }
      );
      if (task?.id) await saveActiveTask(task);
      return task || null;
    }

    async function uploadTask(input = {}) {
      const executor = await getExecutor();
      if (!executor?.id || !executor?.secret) throw new Error("执行器未注册");
      const result = await requestJson(`/api/capture/tasks/${encodeURIComponent(input.taskId)}/upload`, {
        method: "POST",
        body: {
          ...await deviceProof(),
          executorId: executor.id,
          secret: executor.secret,
          pageUrl: input.pageUrl,
          pageTitle: input.pageTitle,
          payload: input.payload,
        },
      });
      await clearActiveTask();
      return result;
    }

    async function failTask(input = {}) {
      const executor = await getExecutor();
      if (!executor?.id || !executor?.secret) return null;
      const result = await requestJson(`/api/capture/tasks/${encodeURIComponent(input.taskId)}/fail`, {
        method: "POST",
        body: {
          ...await deviceProof(),
          executorId: executor.id,
          secret: executor.secret,
          errorCode: input.errorCode || "capture_failed",
          errorMessage: input.errorMessage || "采集失败",
          pageUrl: input.pageUrl,
          pageTitle: input.pageTitle,
        },
      });
      await clearActiveTask();
      return result;
    }

    return {
      claimTask,
      clearExecutor,
      failTask,
      getExecutor,
      heartbeat,
      registerExecutor,
      uploadTask,
    };
  }

  return { create };
});
