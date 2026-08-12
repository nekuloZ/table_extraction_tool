const { randomUUID } = require("node:crypto");

function retryDelayMs(attemptCount, { baseRetryMs, maxRetryMs }) {
  return Math.min(
    maxRetryMs,
    baseRetryMs * 2 ** Math.max(0, Number(attemptCount || 1) - 1)
  );
}

function safeDetail(error) {
  const status = Number(error?.upstreamStatus ?? error?.status);
  return JSON.stringify({
    name: String(error?.name || "Error").slice(0, 80),
    ...(String(error?.code || "").trim()
      ? { code: String(error.code).slice(0, 120) }
      : {}),
    ...(Number.isFinite(status) ? { upstreamStatus: status } : {}),
  });
}

function classifySendFailure(error) {
  const status = Number(error?.upstreamStatus ?? error?.status);
  if (status >= 400 && status < 500 && status !== 429) {
    return {
      retryable: false,
      code: error?.code || "LARK_DELIVERY_REJECTED",
      message: "飞书拒绝发送，请检查直播间配置和机器人权限。",
    };
  }
  return {
    retryable: true,
    code: error?.code || "LARK_DELIVERY_RETRYABLE",
    message: "飞书发送暂时失败，系统会在安全窗口内重试。",
  };
}

function classifyRevokeFailure(error) {
  const status = Number(error?.upstreamStatus ?? error?.status);
  if (status >= 400 && status < 500 && status !== 429) {
    return {
      status: "failed",
      code: error?.code || "LARK_REVOKE_REJECTED",
      message: "飞书拒绝撤回，请检查机器人权限。",
    };
  }
  return {
    status: "unknown",
    code: error?.code || "LARK_REVOKE_RESULT_UNKNOWN",
    message: "撤回结果待人工核实。",
  };
}

function deadlineSignal(deadlineAt, now, setTimeoutFn, clearTimeoutFn) {
  const controller = new AbortController();
  const remaining = new Date(deadlineAt).getTime() - now().getTime();
  if (remaining <= 0) {
    controller.abort();
    return { signal: controller.signal, dispose() {} };
  }
  const timer = setTimeoutFn(() => controller.abort(), remaining);
  return {
    signal: controller.signal,
    dispose() {
      clearTimeoutFn(timer);
    },
  };
}

function earliestDeadline(...values) {
  const dates = values
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((value) => !Number.isNaN(value.getTime()));
  if (!dates.length) return null;
  return new Date(Math.min(...dates.map((value) => value.getTime())));
}

function createScheduleShareDeliveryWorker({
  repository,
  messenger,
  now = () => new Date(),
  createClaimToken = randomUUID,
  createDispatchToken = randomUUID,
  leaseTtlSeconds = 120,
  baseRetryMs = 5_000,
  maxRetryMs = 60_000,
  maxAttempts = 5,
  intervalMs = 30_000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  onError = (error) => console.error("Schedule share delivery worker failed", error),
} = {}) {
  if (!repository) throw new Error("schedule share delivery worker requires repository");
  for (const method of [
    "recoverExpiredDeliveries",
    "claimNextDelivery",
    "acquireDispatchToken",
    "verifyDeliveryDispatch",
    "completeDelivery",
    "failDelivery",
    "claimNextRevoke",
    "acquireRevokeDispatchToken",
    "verifyRevokeDispatch",
    "completeRevoke",
    "failRevoke",
  ]) {
    if (typeof repository[method] !== "function") {
      throw new Error(`schedule share delivery worker requires repository.${method}`);
    }
  }
  if (!messenger?.sendInteractiveMessage || !messenger?.revokeMessage) {
    throw new Error("schedule share delivery worker requires lark messenger");
  }

  let timer = null;
  let tickInFlight = false;

  async function processDelivery({ recordId = null, deadlineAt = null } = {}) {
    const claimToken = createClaimToken();
    const claimed = await repository.claimNextDelivery({
      recordId,
      claimToken,
      now: now(),
      leaseTtlSeconds,
    });
    if (!claimed) return null;
    const dispatchToken = createDispatchToken();
    const dispatch = await repository.acquireDispatchToken({
      deliveryId: claimed.id,
      leaseToken: claimToken,
      dispatchToken,
      now: now(),
    });
    if (!dispatch) return { id: claimed.id, status: "stale" };

    const ready = await repository.verifyDeliveryDispatch({
      deliveryId: dispatch.id,
      leaseToken: claimToken,
      dispatchToken,
      now: now(),
    });
    if (!ready) return { id: dispatch.id, status: "stale" };

    const abort = deadlineSignal(
      earliestDeadline(ready.dispatchDeadlineAt, deadlineAt),
      now,
      setTimeoutFn,
      clearTimeoutFn
    );
    try {
      const sent = await messenger.sendInteractiveMessage({
        chatId: ready.targetSnapshot.chatId,
        receiveIdType: ready.targetSnapshot.receiveIdType,
        card: ready.payloadSnapshot.card,
        idempotencyKey: ready.idempotencyKey,
        signal: abort.signal,
      });
      if (!String(sent?.messageId || "").trim()) {
        const unknown = await repository.failDelivery({
          deliveryId: dispatch.id,
          leaseToken: claimToken,
          dispatchToken,
          status: "unknown",
          errorCode: "LARK_MESSAGE_ID_MISSING",
          errorMessage: "飞书返回缺少消息标识，发送结果待核实。",
        });
        return { id: dispatch.id, status: unknown ? "unknown" : "stale" };
      }
      const completed = await repository.completeDelivery({
        deliveryId: dispatch.id,
        leaseToken: claimToken,
        dispatchToken,
        messageId: sent.messageId,
        now: now(),
      });
      return { id: dispatch.id, status: completed ? "sent" : "stale" };
    } catch (error) {
      const failure = classifySendFailure(error);
      const current = now();
      const expired = current >= new Date(ready.dispatchDeadlineAt);
      const exhausted = ready.attemptCount >= maxAttempts;
      const status = expired ? "unknown" : failure.retryable && !exhausted ? "pending" : "failed";
      const updated = await repository.failDelivery({
        deliveryId: dispatch.id,
        leaseToken: claimToken,
        dispatchToken,
        status,
        errorCode: expired ? "LARK_DISPATCH_WINDOW_EXPIRED" : failure.code,
        errorMessage: expired
          ? "发送结果待核实，已超过安全重试窗口。"
          : failure.message,
        errorDetail: safeDetail(error),
        nextAttemptAt:
          status === "pending"
            ? new Date(current.getTime() + retryDelayMs(ready.attemptCount, {
              baseRetryMs,
              maxRetryMs,
            }))
            : null,
      });
      return { id: dispatch.id, status: updated ? status : "stale" };
    } finally {
      abort.dispose();
    }
  }

  async function processRevoke({ recordId = null, deadlineAt = null } = {}) {
    const claimToken = createClaimToken();
    const claimed = await repository.claimNextRevoke({
      recordId,
      claimToken,
      now: now(),
      leaseTtlSeconds,
    });
    if (!claimed) return null;
    const dispatchToken = createDispatchToken();
    const dispatch = await repository.acquireRevokeDispatchToken({
      deliveryId: claimed.id,
      leaseToken: claimToken,
      dispatchToken,
      now: now(),
    });
    if (!dispatch) return { id: claimed.id, status: "stale" };
    const ready = await repository.verifyRevokeDispatch({
      deliveryId: dispatch.id,
      leaseToken: claimToken,
      dispatchToken,
      now: now(),
    });
    if (!ready) return { id: dispatch.id, status: "stale" };
    const abort = deadlineAt
      ? deadlineSignal(deadlineAt, now, setTimeoutFn, clearTimeoutFn)
      : null;
    try {
      await messenger.revokeMessage({
        messageId: ready.messageId,
        ...(abort ? { signal: abort.signal } : {}),
      });
      const completed = await repository.completeRevoke({
        deliveryId: dispatch.id,
        leaseToken: claimToken,
        dispatchToken,
        now: now(),
      });
      return { id: dispatch.id, status: completed ? "revoked" : "stale" };
    } catch (error) {
      const failure = classifyRevokeFailure(error);
      const updated = await repository.failRevoke({
        deliveryId: dispatch.id,
        leaseToken: claimToken,
        dispatchToken,
        status: failure.status,
        errorCode: failure.code,
        errorMessage: failure.message,
        errorDetail: safeDetail(error),
      });
      return { id: dispatch.id, status: updated ? failure.status : "stale" };
    } finally {
      abort?.dispose();
    }
  }

  async function drain({ recordId = null, limit = 10, deadlineAt = null } = {}) {
    const recovery = await repository.recoverExpiredDeliveries({ now: now() });
    const outcomes = [];
    const boundedLimit = Math.max(0, Math.min(Number(limit) || 0, 100));
    for (let index = 0; index < boundedLimit; index += 1) {
      if (deadlineAt && now() >= deadlineAt) break;
      const send = await processDelivery({ recordId, deadlineAt });
      if (send) outcomes.push(send);
      if (deadlineAt && now() >= deadlineAt) break;
      const revoke = await processRevoke({ recordId, deadlineAt });
      if (revoke) outcomes.push(revoke);
      if (!send && !revoke) break;
    }
    return {
      recovered: recovery,
      outcomes,
    };
  }

  async function tick() {
    if (tickInFlight) return { skipped: "tick_in_flight" };
    tickInFlight = true;
    try {
      return await drain({
        limit: 10,
        deadlineAt: new Date(now().getTime() + 20_000),
      });
    } finally {
      tickInFlight = false;
    }
  }

  function start() {
    if (timer) return;
    tick().catch(onError);
    timer = setIntervalFn(() => tick().catch(onError), intervalMs);
    if (typeof timer?.unref === "function") timer.unref();
  }

  function stop() {
    if (!timer) return;
    clearIntervalFn(timer);
    timer = null;
  }

  return { drain, processDelivery, processRevoke, start, stop, tick };
}

module.exports = {
  classifyRevokeFailure,
  classifySendFailure,
  createScheduleShareDeliveryWorker,
  earliestDeadline,
  retryDelayMs,
};
