function createCollectionDispatcher({
  getActiveSessionWork,
  setActiveSessionWork,
  clearActiveSessionWork,
  findActiveSessionWork,
  activeSessionWork,
  activeTasks,
  activeTerminalConfirmations,
  browserLauncher,
  executionCoordinator,
  terminalSessionConfirmationMs,
  taskTimeoutMs,
  dispatchConfirmMs,
  collectionSessionProtocolVersion,
  collectionSessionValidationRetryMs,
  ensureSessionRegistryLoaded,
  notify,
  now,
  platformUrlForCollectionValidationStep,
  platformUrlForRun,
  platformUrlForIdentityLookup,
  normalizeText,
  normalizeCollectionValidationState,
  collectorRuntimeError,
  request,
  collectionSessionRequestContext,
  requireTerminalSession,
  terminalConfirmationMatches,
  finishTerminalSessionConfirmation,
  persistCollectionSessions,
  sessionRegistry,
  setLastError,
  openCollectionContainer,
  serializeTask,
  failCollectionTask,
  reportCollectionProgress,
  failIdentityLookupTask,
  pushRecent,
} = {}) {
  function clearDispatchConfirm(task) {
    if (task?.dispatch?.timer) clearTimeout(task.dispatch.timer);
    if (task?.dispatch) task.dispatch.timer = null;
  }

  function armDispatchConfirm(task) {
    clearDispatchConfirm(task);
    task.dispatch.timer = setTimeout(() => {
      void onDispatchConfirmTimeout(task).catch((error) => {
        setLastError({
          code: "dispatch_confirm_failed",
          message: normalizeText(error?.message) || "分派确认处理失败",
          at: now().toISOString(),
        });
        notify();
      });
    }, dispatchConfirmMs);
    if (typeof task.dispatch.timer.unref === "function") task.dispatch.timer.unref();
  }

  async function onDispatchConfirmTimeout(task) {
    if (getActiveSessionWork(task.session) !== task || task.state !== "ready") return;
    if ((task.dispatch?.recoveries ?? 0) > 0) {
      task.dispatch.recoveries -= 1;
      try {
        await browserLauncher.openContainer({
          containerId: task.session.containerId,
          url: platformUrlForRun(task.run),
        });
        armDispatchConfirm(task);
        return;
      } catch (_error) {
        // 重开失败直接落入快速失败。
      }
    }
    await failCollectionTask(Number(task.run.id), {
      status: "retrying",
      errorCode: "EXECUTOR_UNAVAILABLE",
      errorMessage: "采集插件未在时限内接入（窗口被关闭或插件未运行），重开执行环境后仍无响应",
    });
  }

  async function dispatchCollectionSessionValidation(session, {
    phase = "catalog",
    background = true,
    closeAfterSuccess = true,
  } = {}) {
    if (getActiveSessionWork(session) || activeTasks.size) return null;
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      kind: "validation",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    const task = {
      kind: "validation",
      session,
      attempt,
      phase,
      categoryEvidence: {},
      state: "opening",
      background,
      closeAfterSuccess,
      startedAt: now().toISOString(),
      deadlineAt: attempt.expiresAt,
    };
    setActiveSessionWork(task);
    notify();
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForCollectionValidationStep(task.phase),
        background: task.background,
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return {
        collectionSessionId: session.collectionSessionId,
        state: task.state,
        phase: task.phase,
        attemptId: attempt.id,
        revision: attempt.revision,
      };
    } catch (error) {
      await finishCollectionSessionValidation({
        state: "failed",
        errorCode: "VALIDATION_RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开抖店会话进行验证",
        attemptId: attempt.id,
        revision: attempt.revision,
      });
      return null;
    }
  }

  async function takeNextCollectionSessionValidation(input = {}) {
    const requestedContainerId = normalizeText(input.containerId);
    const reportedProtocol = Number(input.protocolVersion);
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== collectionSessionProtocolVersion) {
      throw collectorRuntimeError(
        `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${collectionSessionProtocolVersion} 不符，请升级采集插件后重试`,
        "SESSION_PROTOCOL_MISMATCH",
        409
      );
    }
    const terminalTask = activeTerminalConfirmations.get(requestedContainerId);
    if (terminalTask && ["ready", "validating"].includes(terminalTask.state)) {
      if (terminalTask.state === "ready") {
        const accepted = await executionCoordinator.accept({
          attemptId: terminalTask.attempt.id,
          revision: terminalTask.attempt.revision,
        });
        if (!accepted.accepted) return null;
        terminalTask.state = "validating";
      }
      notify();
      return {
        containerId: terminalTask.session.containerId,
        state: "validating",
        kind: "terminal_login_confirmation",
        closeAfterSuccess: false,
        attemptId: terminalTask.attempt.id,
        revision: terminalTask.attempt.revision,
      };
    }
    const requestedSessionId = Number(input.collectionSessionId);
    const task = findActiveSessionWork((item) => (
      item.kind === "validation"
      && item.state === "ready"
      && (
        (Number.isInteger(requestedSessionId) && requestedSessionId === Number(item.session.collectionSessionId))
        || (requestedContainerId && requestedContainerId === item.session.containerId)
      )
    ));
    if (!task) return null;
    const requestedPageRoute = normalizeText(input.pageRoute).toLowerCase();
    const expectedPageRoute = task.phase === "catalog" ? "buyin" : "compass";
    if (requestedPageRoute && requestedPageRoute !== expectedPageRoute) return null;
    task.state = "validating";
    const accepted = await executionCoordinator.accept({
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    });
    if (!accepted.accepted) return null;
    notify();
    return {
      collectionSessionId: task.session.collectionSessionId,
      containerId: task.session.containerId,
      state: task.state,
      kind: "collection_session_category_validation",
      validationStep: task.phase,
      closeAfterSuccess: task.closeAfterSuccess,
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    };
  }

  async function openCollectionSessionCapabilityValidation(task) {
    const attempt = await executionCoordinator.issue({
      containerId: task.session.containerId,
      remoteSessionId: task.session.collectionSessionId,
      kind: "validation",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    task.attempt = attempt;
    task.phase = "capability";
    task.state = "opening";
    task.deadlineAt = attempt.expiresAt;
    try {
      await browserLauncher.openContainer({
        containerId: task.session.containerId,
        url: platformUrlForCollectionValidationStep(task.phase),
        background: task.background,
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return true;
    } catch (error) {
      await finishCollectionSessionValidation({
        state: "failed",
        errorCode: "VALIDATION_RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开电商罗盘确认店铺类目范围",
        attemptId: attempt.id,
        revision: attempt.revision,
      });
      return false;
    }
  }

  async function finishCollectionSessionValidation({ state, errorCode = "", errorMessage = "", attemptId, revision, evidence, categoryEvidence } = {}) {
    const terminalTask = activeTerminalConfirmations.get(
      Array.from(activeTerminalConfirmations.values()).find((task) => (
        normalizeText(attemptId) === task.attempt.id && Number(revision) === Number(task.attempt.revision)
      ))?.session.containerId || ""
    );
    if (terminalTask) {
      return finishTerminalSessionConfirmation(terminalTask, { attemptId, revision, evidence, errorCode, errorMessage, state });
    }
    const task = findActiveSessionWork((item) => (
      item.kind === "validation" && terminalConfirmationMatches(item, { attemptId, revision })
    ));
    if (!task) return null;
    if (!terminalConfirmationMatches(task, { attemptId, revision })) return { accepted: false, reason: "stale" };
    const normalizedState = evidence === "ready_page"
      ? "ready"
      : evidence === "login_page"
        ? "needs_login"
        : evidence === "unknown"
          ? "failed"
          : normalizeCollectionValidationState(state, "failed");
    const session = task.session;
    try {
      await executionCoordinator.finalize({
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
      });
      const currentTerminalSession = await requireTerminalSession(session.containerId);
      const terminalRevision = currentTerminalSession.revision;
      if (normalizedState === "ready" && task.phase === "catalog") {
        if (categoryEvidence?.kind !== "catalog" || !categoryEvidence.catalogSnapshot) {
          throw collectorRuntimeError("精选联盟类目目录读取失败", "CATEGORY_CATALOG_UNAVAILABLE");
        }
        const reported = await request(`/api/competitors/collection/sessions/${Number(session.collectionSessionId)}/validation`, {
          body: {
            ...collectionSessionRequestContext(session),
            terminalRevision,
            confirmationAttemptId: task.attempt.id,
            loginEvidence: { state: "ready", evidence: evidence || "ready_page" },
            catalogSnapshot: categoryEvidence.catalogSnapshot,
          },
        });
        if (reported?.confirmation?.outcome === "stale") {
          throw collectorRuntimeError("工作台拒绝了过期的类目目录确认，请重新确认可采集类目", "CATEGORY_CONFIRMATION_STALE", 409);
        }
        task.categoryEvidence = {};
        const opened = await openCollectionSessionCapabilityValidation(task);
        return {
          collectionSessionId: session.collectionSessionId,
          state: opened ? "waiting_capability" : "failed",
        };
      }
      if (normalizedState === "ready" && task.phase === "capability") {
        if (categoryEvidence?.kind !== "capability" || !categoryEvidence.capabilitySnapshot) {
          throw collectorRuntimeError("电商罗盘店铺类目范围读取失败", "CATEGORY_CAPABILITY_UNAVAILABLE");
        }
        task.categoryEvidence.capabilitySnapshot = categoryEvidence.capabilitySnapshot;
      }
      clearActiveSessionWork(task);
      if (normalizedState === "ready" || normalizedState === "needs_login") {
        const reported = await request(`/api/competitors/collection/sessions/${Number(session.collectionSessionId)}/validation`, {
          body: {
            ...collectionSessionRequestContext(session),
            terminalRevision,
            confirmationAttemptId: task.attempt.id,
            loginEvidence: { state: normalizedState, evidence },
            ...(normalizedState === "ready" ? task.categoryEvidence : {}),
          },
        });
        if (reported?.confirmation?.outcome === "stale") {
          throw collectorRuntimeError("工作台拒绝了过期的类目确认，请重新确认可采集类目", "CATEGORY_CONFIRMATION_STALE", 409);
        }
      }
      session.validation = {
        state: normalizedState,
        retryNotBefore: normalizedState === "failed"
          ? new Date(now().getTime() + collectionSessionValidationRetryMs).toISOString()
          : null,
      };
      if (normalizedState === "ready") session.verification.verifiedAt = now().toISOString();
      if (normalizedState === "ready") {
        await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
          state: "confirmed",
          leafIds: task.categoryEvidence.capabilitySnapshot?.supportedLeafIds || [],
          lastErrorCode: "",
        });
      } else {
        await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
          state: "unconfirmed",
          lastErrorCode: normalizedState === "needs_login" ? "SESSION_AUTH_EXPIRED" : errorCode,
        });
      }
      await persistCollectionSessions();
      setLastError(normalizedState === "failed" ? {
        code: errorCode || "collector_session_validation_failed",
        message: errorMessage || "抖店会话验证失败",
        at: now().toISOString(),
      } : null);
      notify();
      return { collectionSessionId: session.collectionSessionId, state: normalizedState };
    } catch (error) {
      clearActiveSessionWork(task);
      await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
        state: "unconfirmed",
        lastErrorCode: normalizeText(error?.code) || "CATEGORY_CONFIRMATION_FAILED",
      });
      session.validation = {
        state: "failed",
        retryNotBefore: new Date(now().getTime() + collectionSessionValidationRetryMs).toISOString(),
      };
      await persistCollectionSessions();
      setLastError({
        code: normalizeText(error?.code) || "collector_session_validation_report_failed",
        message: normalizeText(error?.message) || "抖店会话验证结果上报失败",
        at: now().toISOString(),
      });
      notify();
      throw error;
    }
  }

  async function claimForCollectionSession(session) {
    if (getActiveSessionWork(session) || activeTasks.size) return null;
    const run = await request("/api/competitors/collection/runs/claim", {
      body: collectionSessionRequestContext(session),
    });
    if (!run) return null;
    if (
      Number(run.collectionSessionId || run.collection_session_id) !== Number(session.collectionSessionId) ||
      !normalizeText(run.claimToken || run.claim_token)
    ) {
      throw collectorRuntimeError("工作台返回的同行任务会话或领取凭据不匹配", "collector_runtime_session_mismatch", 409);
    }
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      runId: Number(run.id),
      kind: "collect",
    });
    const task = {
      kind: "collect",
      run,
      session,
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: new Date(now().getTime() + taskTimeoutMs).toISOString(),
    };
    setActiveSessionWork(task);
    notify();
    try {
      await openCollectionContainer(session, { url: platformUrlForRun(run) });
      task.state = "ready";
      task.dispatch = { recoveries: 1, timer: null };
      armDispatchConfirm(task);
      notify();
      void reportCollectionProgress(task, "environment_ready");
      return serializeTask(task);
    } catch (error) {
      task.errorCode = "RUNTIME_UNAVAILABLE";
      task.errorMessage = normalizeText(error?.message) || "无法打开同行采集会话";
      await failCollectionTask(Number(run.id), {
        status: "retrying",
        errorCode: task.errorCode,
        errorMessage: task.errorMessage,
      });
      return null;
    }
  }

  async function claimIdentityLookupForCollectionSession(session) {
    if (getActiveSessionWork(session) || activeTasks.size) return null;
    const lookup = await request("/api/competitors/collection/identity-lookups/claim", {
      body: collectionSessionRequestContext(session),
    });
    if (!lookup) return null;
    if (Number(lookup.collectionSessionId) !== Number(session.collectionSessionId) || !normalizeText(lookup.claimToken)) {
      throw collectorRuntimeError("工作台返回的身份查询会话或领取凭据不匹配", "collector_runtime_identity_lookup_mismatch", 409);
    }
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      runId: Number(lookup.id),
      kind: "identity_lookup",
    });
    const task = {
      kind: "identity_lookup",
      lookup,
      session,
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: new Date(now().getTime() + taskTimeoutMs).toISOString(),
    };
    setActiveSessionWork(task);
    notify();
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForIdentityLookup(),
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return task;
    } catch (error) {
      await failIdentityLookupTask(Number(lookup.id), {
        errorCode: "RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开罗盘企业号查询页面",
      });
      return null;
    }
  }

  async function takeNextCollectionTask(input = {}) {
    const requestedSessionId = Number(input.collectionSessionId);
    const requestedContainerId = normalizeText(input.containerId);
    const hasRequestedSession = Number.isInteger(requestedSessionId) || Boolean(requestedContainerId);
    const task = findActiveSessionWork((item) => (
      item.kind === "collect"
      && item.state === "ready"
      && (
        (Number.isInteger(requestedSessionId) && requestedSessionId === Number(item.session.collectionSessionId))
        || (requestedContainerId && requestedContainerId === item.session.containerId)
        || (!hasRequestedSession && activeSessionWork.size === 1)
      )
    ));
    if (!task) return null;
    const requestedPageRoute = normalizeText(input.pageRoute).toLowerCase();
    const taskPageRoute = normalizeText(task.run.pageRoute || task.run.page_route).toLowerCase();
    if (requestedPageRoute && taskPageRoute && requestedPageRoute !== taskPageRoute) return null;
    const reportedProtocol = Number(input.protocolVersion);
    const executorInfo = {
      pluginVersion: normalizeText(input.pluginVersion),
      protocolVersion: Number.isFinite(reportedProtocol) ? reportedProtocol : null,
    };
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== collectionSessionProtocolVersion) {
      await failCollectionTask(Number(task.run.id), {
        status: "failed",
        errorCode: "needs_upgrade",
        errorMessage: `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${collectionSessionProtocolVersion} 不符，请升级采集插件后重试`,
      });
      return null;
    }
    task.executorInfo = executorInfo;
    const accepted = await executionCoordinator.accept({
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    });
    if (!accepted.accepted) return null;
    clearDispatchConfirm(task);
    task.state = "collecting";
    notify();
    void reportCollectionProgress(task, "dispatched", executorInfo);
    return {
      ...serializeTask(task),
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    };
  }

  async function takeNextIdentityLookupTask(input = {}) {
    const requestedSessionId = Number(input.collectionSessionId);
    const requestedContainerId = normalizeText(input.containerId);
    const reportedProtocol = Number(input.protocolVersion);
    if (normalizeText(input.pageRoute).toLowerCase() !== "compass") return null;
    const hasRequestedSession = Number.isInteger(requestedSessionId) || Boolean(requestedContainerId);
    const task = findActiveSessionWork((item) => (
      item.kind === "identity_lookup"
      && item.state === "ready"
      && (
        (Number.isInteger(requestedSessionId) && requestedSessionId === Number(item.session.collectionSessionId))
        || (requestedContainerId && requestedContainerId === item.session.containerId)
        || (!hasRequestedSession && activeSessionWork.size === 1)
      )
    ));
    if (!task) return null;
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== collectionSessionProtocolVersion) {
      await failIdentityLookupTask(Number(task.lookup.id), {
        errorCode: "needs_upgrade",
        errorMessage: `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${collectionSessionProtocolVersion} 不符，请升级采集插件后重试`,
      });
      return null;
    }
    const accepted = await executionCoordinator.accept({ attemptId: task.attempt.id, revision: task.attempt.revision });
    if (!accepted.accepted) return null;
    task.state = "collecting";
    notify();
    return { ...task.lookup, attemptId: task.attempt.id, revision: task.attempt.revision };
  }

  async function completeIdentityLookupTask(lookupId, input = {}) {
    const task = findActiveSessionWork((item) => (
      item.kind === "identity_lookup" && Number(item.lookup.id) === Number(lookupId)
    ));
    if (!task || Number(task.lookup.id) !== Number(lookupId)) {
      throw collectorRuntimeError("企业号查询不存在或已结束", "collector_runtime_identity_lookup_not_found", 404);
    }
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    const saved = await request(`/api/competitors/collection/identity-lookups/${Number(lookupId)}/complete`, {
      body: {
        ...collectionSessionRequestContext(task.session),
        claimToken: task.lookup.claimToken,
        candidates: Array.isArray(input.candidates) ? input.candidates : [],
      },
    });
    clearActiveSessionWork(task);
    task.state = "succeeded";
    pushRecent({ run: task.lookup, ...task });
    notify();
    return saved;
  }

  async function failIdentityLookupTask(lookupId, input = {}) {
    const task = findActiveSessionWork((item) => (
      item.kind === "identity_lookup" && Number(item.lookup.id) === Number(lookupId)
    ));
    if (!task || Number(task.lookup.id) !== Number(lookupId)) return null;
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    const saved = await request(`/api/competitors/collection/identity-lookups/${Number(lookupId)}/fail`, {
      body: {
        ...collectionSessionRequestContext(task.session),
        claimToken: task.lookup.claimToken,
        errorCode: normalizeText(input.errorCode) || "IDENTITY_LOOKUP_FAILED",
        errorMessage: normalizeText(input.errorMessage) || "企业号查询失败",
      },
    });
    clearActiveSessionWork(task);
    task.state = "failed";
    pushRecent({ run: task.lookup, ...task });
    notify();
    return saved;
  }

  return {
    clearDispatchConfirm,
    armDispatchConfirm,
    dispatchCollectionSessionValidation,
    takeNextCollectionSessionValidation,
    finishCollectionSessionValidation,
    claimForCollectionSession,
    claimIdentityLookupForCollectionSession,
    takeNextCollectionTask,
    takeNextIdentityLookupTask,
    completeIdentityLookupTask,
    failIdentityLookupTask,
  };
}

module.exports = { createCollectionDispatcher };
