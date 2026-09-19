// 终端恢复控制器：超时收敛与 terminal-session outbox 重放都属于“可恢复执行”，
// 不应散落在 runtime、HTTP bridge 或页面任务 dispatcher 中。
function createCollectorRuntimeRecovery({
  now,
  activeTasks,
  activeSessionWork,
  activeTerminalConfirmations,
  failTask,
  failCollectionTask,
  failIdentityLookupTask,
  finishCollectionSessionValidation,
  finishTerminalSessionConfirmation,
  ensureSessionRegistryLoaded,
  sessionRegistry,
  request,
  normalizeText,
  collectorRuntimeError,
  normalizeCollectionSessionRetirement,
  collectionSessionProtocolVersion,
  refreshTerminalCollectionSession,
  collectionSessionReconciliation,
  terminalOutboxRetryMs,
  setLastError,
  isContainerRunning,
} = {}) {
  const required = {
    now,
    activeTasks,
    activeSessionWork,
    activeTerminalConfirmations,
    failTask,
    failCollectionTask,
    failIdentityLookupTask,
    finishCollectionSessionValidation,
    finishTerminalSessionConfirmation,
    ensureSessionRegistryLoaded,
    sessionRegistry,
    request,
    normalizeText,
    collectorRuntimeError,
    normalizeCollectionSessionRetirement,
    refreshTerminalCollectionSession,
    collectionSessionReconciliation,
    setLastError,
  };
  for (const [name, value] of Object.entries(required)) {
    if (value === undefined || value === null) throw new Error(`collector runtime recovery requires ${name}`);
  }

  async function expireTimedOutTasks() {
    // Only an executing task has established its browser. Never infer closure from a missed heartbeat.
    if (typeof isContainerRunning === "function") {
      for (const [key, task] of Array.from(activeSessionWork.entries())) {
        if (task.state !== "collecting" || !["collect", "identity_lookup"].includes(task.kind)) continue;
        let running;
        try {
          running = await isContainerRunning(task.session.containerId);
        } catch (_) {
          // Process inspection failure is unknown; retain the existing timeout fallback.
          continue;
        }
        // A receipt can finish or persist while process inspection is in flight.
        if (running !== false || activeSessionWork.get(key) !== task || task.state !== "collecting") continue;
        if (task.kind === "identity_lookup") {
          await failIdentityLookupTask(Number(task.lookup.id), {
            errorCode: "IDENTITY_LOOKUP_FAILED",
            errorMessage: "采集会话已关闭，资料确认中断，请重新打开会话后重试",
          });
        } else {
          await failCollectionTask(Number(task.run.id), {
            status: "retrying",
            errorCode: "RUNTIME_UNAVAILABLE",
            errorMessage: "采集会话已关闭，本次采集中断",
          });
        }
      }
    }
    const currentTime = now().getTime();
    const timedOut = Array.from(activeTasks.values()).filter(
      (task) => task.deadlineAt && Date.parse(task.deadlineAt) <= currentTime
    );
    for (const task of timedOut) {
      await failTask(Number(task.run.id), {
        status: "failed",
        errorCode: "timeout",
        errorMessage: "采集终端等待页面采集结果超时",
      });
    }
    const timedOutSessionWork = Array.from(activeSessionWork.values()).filter(
      (task) => task.deadlineAt
        && Date.parse(task.deadlineAt) <= currentTime
        && !["report_persist_failed", "identity_report_persist_failed"].includes(task.state)
    );
    for (const task of timedOutSessionWork) {
      if (task.kind === "collect") {
        await failCollectionTask(Number(task.run.id), {
          status: "retrying",
          errorCode: "RUNTIME_UNAVAILABLE",
          errorMessage: "采集终端等待页面采集结果超时",
        });
        continue;
      }
      if (task.kind === "validation") {
        await finishCollectionSessionValidation({
          state: "failed",
          errorCode: "VALIDATION_EXECUTOR_UNAVAILABLE",
          errorMessage: "会话验证页面未被采集插件确认，稍后再试",
          attemptId: task.attempt.id,
          revision: task.attempt.revision,
        });
        continue;
      }
      if (task.kind === "identity_lookup") {
        await failIdentityLookupTask(Number(task.lookup.id), {
          errorCode: "IDENTITY_LOOKUP_TIMEOUT",
          errorMessage: "采集终端等待罗盘候选查询结果超时",
        });
      }
    }
    for (const task of Array.from(activeTerminalConfirmations.values())) {
      if (Date.parse(task.deadlineAt) > currentTime) continue;
      await finishTerminalSessionConfirmation(task, {
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
        evidence: "unknown",
        errorCode: "terminal_session_confirmation_timeout",
      });
    }
  }

  async function flushTerminalSessionOutbox() {
    await ensureSessionRegistryLoaded();
    const completed = new Map();
    const blockedContainers = new Set();
    for (const item of sessionRegistry.listOutbox()) {
      // 同一容器必须按写入顺序重放；删除容器的 tombstone 不能阻塞其它会话。
      if (blockedContainers.has(item.containerId)) continue;
      const retryNotBefore = Date.parse(item.retryNotBefore || "");
      if (Number.isFinite(retryNotBefore) && retryNotBefore > now().getTime()) {
        blockedContainers.add(item.containerId);
        continue;
      }
      try {
        if (item.operation === "projection") {
          const result = await request("/api/browser-sessions/terminal-containers/project", {
            body: item.payload,
          });
          await sessionRegistry.acknowledgeOutbox(item.id);
          completed.set(item.id, result);
          continue;
        }
        if (item.operation === "upsert") {
          const result = await request("/api/competitors/collection/terminal/sessions/project", {
            body: {
              ...item.payload,
              containerId: item.containerId,
              revision: item.revision,
            },
          });
          const remoteSessionId = Number(result?.id);
          const acknowledged = await sessionRegistry.acknowledgeSessionProjection({
            containerId: item.containerId,
            outboxId: item.id,
            remoteSessionId,
          });
          if (!acknowledged) {
            throw collectorRuntimeError("本机会话已变更，拒绝写入过期的远端会话回执", "collector_runtime_stale_terminal_projection", 409);
          }
          refreshTerminalCollectionSession(item.containerId);
          completed.set(item.id, result);
          continue;
        }
        if (item.operation !== "retire") break;
        const retirement = normalizeCollectionSessionRetirement({
          ...item.payload,
          protocolVersion: collectionSessionProtocolVersion,
          collectionSessionId: item.payload?.remoteSessionId,
          expectedContainerId: item.containerId,
        });
        let result;
        try {
          result = await request(`/api/competitors/collection/sessions/${retirement.collectionSessionId}/retire`, {
            body: retirement,
          });
        } catch (error) {
          // 删除是幂等终结操作：远端已不存在即 tombstone 目标已达成。
          if (Number(error?.status) !== 404) throw error;
          result = { outcome: "already_absent" };
        }
        await sessionRegistry.finalizeRetirement({ containerId: item.containerId, outboxId: item.id });
        collectionSessionReconciliation.delete(String(retirement.collectionSessionId));
        completed.set(item.id, result);
      } catch (error) {
        const errorMessage = normalizeText(error?.message) || "缺失容器退役确认失败";
        await sessionRegistry.markOutboxFailed(item.id, {
          retryNotBefore: new Date(now().getTime() + terminalOutboxRetryMs).toISOString(),
          errorMessage,
        });
        setLastError({
          code: normalizeText(error?.code) || "terminal_session_outbox_pending",
          message: errorMessage,
          at: now().toISOString(),
        });
        blockedContainers.add(item.containerId);
      }
    }
    return completed;
  }

  return { expireTimedOutTasks, flushTerminalSessionOutbox };
}

module.exports = { createCollectorRuntimeRecovery };
