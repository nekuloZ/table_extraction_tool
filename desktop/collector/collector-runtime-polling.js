// 轮询控制器只决定恢复和领取的顺序、互斥及错误收敛；不直接操作 HTTP bridge
// 或本机文件。各阶段通过注入的公开操作完成，方便单独验证调度顺序。
function createCollectorRuntimePolling({
  getStatus,
  now,
  expireTimedOutTasks,
  flushTerminalSessionOutbox,
  refreshTerminalCollectionSessionHeartbeats,
  flushPendingCollectionReports,
  flushPendingIdentityLookupReports,
  sources,
  activeSessionWork,
  activeTasks,
  v1ExecutionEnabled,
  claimForSource,
  collectionSessions,
  getActiveSessionWork,
  claimIdentityLookupForCollectionSession,
  claimForCollectionSession,
  hasPendingReports,
  setLastError,
  clearLastError,
  notify,
} = {}) {
  const required = {
    getStatus,
    now,
    expireTimedOutTasks,
    flushTerminalSessionOutbox,
    refreshTerminalCollectionSessionHeartbeats,
    flushPendingCollectionReports,
    flushPendingIdentityLookupReports,
    sources,
    activeSessionWork,
    activeTasks,
    claimForSource,
    collectionSessions,
    getActiveSessionWork,
    claimIdentityLookupForCollectionSession,
    claimForCollectionSession,
    hasPendingReports,
    setLastError,
    clearLastError,
    notify,
  };
  for (const [name, value] of Object.entries(required)) {
    if (value === undefined || value === null) throw new Error(`collector runtime polling requires ${name}`);
  }

  let polling = false;
  let lastPollAt = null;

  return {
    getLastPollAt() {
      return lastPollAt;
    },

    async poll() {
      if (polling) return getStatus();
      polling = true;
      try {
        let sessionDispatchFailed = false;
        await expireTimedOutTasks();
        await flushTerminalSessionOutbox();
        await refreshTerminalCollectionSessionHeartbeats();
        await flushPendingCollectionReports();
        await flushPendingIdentityLookupReports();
        if (!activeSessionWork.size && !activeTasks.size && v1ExecutionEnabled) {
          for (const source of sources.values()) {
            if (await claimForSource(source)) break;
          }
        }
        if (!activeTasks.size) {
          const availableSessions = Array.from(collectionSessions.values()).filter(
            (session) => !getActiveSessionWork(session)
          );
          const dispatched = await Promise.allSettled(availableSessions.map(async (session) => {
            const identityLookup = await claimIdentityLookupForCollectionSession(session);
            return identityLookup || claimForCollectionSession(session);
          }));
          for (let index = 0; index < dispatched.length; index += 1) {
            const result = dispatched[index];
            if (result.status !== "rejected") continue;
            sessionDispatchFailed = true;
            const session = availableSessions[index];
            setLastError({
              code: String(result.reason?.code || "collector_runtime_session_dispatch_failed").trim(),
              message: String(result.reason?.message || `采集会话「${session.label}」领取失败`).trim(),
              at: now().toISOString(),
            });
          }
        }
        lastPollAt = now().toISOString();
        if (!sessionDispatchFailed && !hasPendingReports()) clearLastError();
      } catch (error) {
        setLastError({
          code: String(error?.code || "collector_runtime_poll_failed").trim(),
          message: String(error?.message || "采集终端轮询失败").trim(),
          at: now().toISOString(),
        });
      } finally {
        polling = false;
        notify();
      }
      return getStatus();
    },
  };
}

module.exports = { createCollectorRuntimePolling };
