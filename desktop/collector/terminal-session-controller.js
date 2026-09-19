function createTerminalSessionController({
  ensureSessionRegistryLoaded,
  sessionRegistry,
  requireText,
  collectorRuntimeError,
  activeTerminalConfirmations,
  activeSessionWork,
  activeTasks,
  now,
  executionCoordinator,
  terminalSessionConfirmationMs,
  browserLauncher,
  platformUrlForSessionValidation,
  terminalSessionProjectionPayload,
  normalizeText,
  flushTerminalSessionOutbox,
  notify,
  refreshTerminalCollectionSession,
  serializeCollectionSession,
  loadWorkstationIdentity,
  createContainerId,
  nextDefaultTerminalSessionLabel,
  terminalContainerProjectionPayload,
  dispatchCollectionSessionValidation,
  request,
  collectionSessionFromTerminalSession,
  collectionSessions,
  collectionSessionReconciliation,
  collectionSessionProtocolVersion,
} = {}) {
  async function requireTerminalSession(containerId) {
    await ensureSessionRegistryLoaded();
    const session = sessionRegistry.getExecutionSessionByContainer(requireText(containerId, "浏览器容器", 160));
    if (!session) throw collectorRuntimeError("本机会话不存在", "collector_runtime_terminal_session_missing", 404);
    if (["retiring", "retired"].includes(session.state)) {
      throw collectorRuntimeError("本机会话正在回收，不能继续操作", "collector_runtime_terminal_session_retiring", 409);
    }
    return session;
  }

  function terminalConfirmationMatches(task, input = {}) {
    return task
      && normalizeText(input.attemptId) === task.attempt.id
      && Number(input.revision) === Number(task.attempt.revision);
  }

  function terminalSessionIsBusy(containerId) {
    return activeTerminalConfirmations.has(containerId)
      || Array.from(activeSessionWork.values()).some((task) => task?.session?.containerId === containerId)
      || Array.from(activeTasks.values()).some((task) => task?.source?.containerId === containerId);
  }

  function terminalPageEvidence(input = {}) {
    const evidence = normalizeText(input.evidence).toLowerCase();
    if (evidence === "login_page") return { kind: "login_page", nextState: "needs_login" };
    if (evidence === "ready_page") return { kind: "ready_page", nextState: "ready" };
    return { kind: "unknown", nextState: null };
  }

  async function beginTerminalSessionConfirmation(session, { open = true } = {}) {
    const active = activeTerminalConfirmations.get(session.containerId);
    if (active && Date.parse(active.deadlineAt) > now().getTime()) return active;
    if (active) activeTerminalConfirmations.delete(session.containerId);
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      kind: "terminal_login_confirmation",
      sessionState: "verifying",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    const task = {
      session: { ...session },
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: attempt.expiresAt,
    };
    activeTerminalConfirmations.set(session.containerId, task);
    await sessionRegistry.setSessionConfirmation(session.containerId, {
      phase: "confirming",
      previousState: session.state,
      lastErrorCode: "",
    });
    if (!open) return task;
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForSessionValidation(),
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      await executionCoordinator.dispatch({ attemptId: attempt.id, revision: attempt.revision });
      notify();
      return task;
    } catch (error) {
      activeTerminalConfirmations.delete(session.containerId);
      await executionCoordinator.finalize({ attemptId: attempt.id, revision: attempt.revision });
      await sessionRegistry.setSessionState(session.containerId, session.state);
      await sessionRegistry.setSessionConfirmation(session.containerId, {
        phase: "unconfirmed",
        previousState: session.state,
        lastErrorCode: normalizeText(error?.code) || "terminal_session_open_failed",
      });
      notify();
      throw error;
    }
  }

  async function finishTerminalSessionConfirmation(task, input = {}) {
    if (!terminalConfirmationMatches(task, input)) {
      return { accepted: false, reason: "stale" };
    }
    const evidence = terminalPageEvidence(input);
    const previousState = task.loginPageSeen ? "needs_login" : task.session.state;
    if (evidence.kind === "login_page") {
      task.loginPageSeen = true;
      const current = await requireTerminalSession(task.session.containerId);
      await sessionRegistry.setSessionState(current.containerId, "needs_login", {
        outbox: {
          operation: "upsert",
          payload: terminalSessionProjectionPayload({ ...current, state: "needs_login" }),
        },
      });
      await sessionRegistry.setSessionConfirmation(current.containerId, {
        phase: "confirming",
        previousState,
        lastErrorCode: "",
      });
      await sessionRegistry.setSessionCategoryConfirmation(current.containerId, {
        state: "unconfirmed",
        lastErrorCode: "SESSION_AUTH_EXPIRED",
      });
      await flushTerminalSessionOutbox();
      notify();
      return { accepted: true, state: "needs_login", waitingForLogin: true };
    }
    activeTerminalConfirmations.delete(task.session.containerId);
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    if (!evidence.nextState) {
      await sessionRegistry.setSessionState(task.session.containerId, previousState);
      await sessionRegistry.setSessionConfirmation(task.session.containerId, {
        phase: "unconfirmed",
        previousState,
        lastErrorCode: normalizeText(input.errorCode) || "terminal_session_unconfirmed",
      });
      notify();
      return { accepted: true, state: "unconfirmed" };
    }
    const current = await requireTerminalSession(task.session.containerId);
    const verifiedAt = evidence.nextState === "ready" ? now().toISOString() : current.verifiedAt;
    await sessionRegistry.setSessionState(current.containerId, evidence.nextState, {
      verifiedAt,
      outbox: {
        operation: "upsert",
        payload: terminalSessionProjectionPayload({ ...current, state: evidence.nextState, verifiedAt }),
      },
    });
    await sessionRegistry.setSessionConfirmation(current.containerId, { phase: "idle" });
    if (evidence.nextState === "ready") {
      await sessionRegistry.setSessionCategoryConfirmation(current.containerId, { state: "unconfirmed", lastErrorCode: "" });
    }
    const projected = refreshTerminalCollectionSession(current.containerId);
    await flushTerminalSessionOutbox();
    notify();
    return {
      accepted: true,
      state: evidence.nextState,
      session: projected ? serializeCollectionSession(projected) : null,
    };
  }

  async function createTerminalSession(input = {}) {
    await ensureSessionRegistryLoaded();
    if (typeof browserLauncher.createContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少创建浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    const label = normalizeText(input.label) || nextDefaultTerminalSessionLabel(sessionRegistry.listSessions());
    const identity = await loadWorkstationIdentity();
    const containerId = String(createContainerId() || "").trim();
    if (!containerId) throw collectorRuntimeError("无法生成浏览器容器 ID", "collector_runtime_container_id_failed", 500);
    await browserLauncher.createContainer({ id: containerId, label, mode: "isolated" });
    try {
      const created = await sessionRegistry.upsertSession({
        id: containerId,
        containerId,
        platform: "doudian",
        label,
        installationId: identity.id,
        deviceCredential: identity.credential,
        remoteSessionId: null,
        state: "created",
      }, {
        outbox: {
          operation: "projection",
          payload: terminalContainerProjectionPayload({
            containerId,
            label,
            installationId: identity.id,
            deviceCredential: identity.credential,
          }),
        },
      });
      notify();
      return created;
    } catch (error) {
      if (typeof browserLauncher.deleteContainer === "function") {
        await browserLauncher.deleteContainer(containerId).catch(() => {});
      }
      throw error;
    }
  }

  async function startTerminalSessionLogin(containerId) {
    const session = await requireTerminalSession(containerId);
    if (typeof browserLauncher.openContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少打开浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    if (session.deletion?.phase === "deleting") {
      throw collectorRuntimeError("本机会话正在删除，不能启动登录", "collector_runtime_terminal_session_deleting", 409);
    }
    await beginTerminalSessionConfirmation(session);
    return sessionRegistry.listSessions().find((item) => item.containerId === session.containerId) || null;
  }

  async function reportTerminalSessionVerification(containerId, input = {}) {
    const session = await requireTerminalSession(containerId);
    const task = activeTerminalConfirmations.get(session.containerId);
    if (!task) return { accepted: false, reason: "no_active_confirmation" };
    return finishTerminalSessionConfirmation(task, input);
  }

  async function openTerminalSession(containerId) {
    const session = await requireTerminalSession(containerId);
    await browserLauncher.openContainer({
      containerId: session.containerId,
      url: platformUrlForSessionValidation(),
      terminalSessionBootstrap: true,
    });
    return sessionRegistry.listSessions().find((item) => item.containerId === session.containerId) || null;
  }

  async function startTerminalSessionCategoryConfirmation(containerId) {
    const terminalSession = await requireTerminalSession(containerId);
    if (terminalSession.state !== "ready") {
      throw collectorRuntimeError("请先完成抖店登录确认，再确认可采集类目", "collector_runtime_terminal_session_not_ready", 409);
    }
    if (terminalSessionIsBusy(terminalSession.containerId)) {
      throw collectorRuntimeError("会话正在处理，暂时不能确认类目", "collector_runtime_terminal_session_busy", 409);
    }
    await flushTerminalSessionOutbox();
    const current = await requireTerminalSession(terminalSession.containerId);
    if (!current.remoteSessionId) {
      throw collectorRuntimeError("会话正在登记到工作台，请稍后刷新后重试", "collector_runtime_terminal_session_unprojected", 409);
    }
    const session = collectionSessionFromTerminalSession(current);
    const catalog = await request("/api/competitors/collection/platform-category-catalog", {
      method: "POST",
      body: { installationId: current.installationId, deviceCredential: current.deviceCredential },
    });
    await sessionRegistry.setSessionCategoryConfirmation(current.containerId, { state: "confirming", lastErrorCode: "" });
    notify();
    return dispatchCollectionSessionValidation(session, {
      phase: catalog?.available ? "capability" : "catalog",
      background: false,
      closeAfterSuccess: false,
    });
  }

  async function renameTerminalSession(containerId, input = {}) {
    const session = await requireTerminalSession(containerId);
    const label = requireText(input.label, "会话名称", 120);
    const renamed = await sessionRegistry.renameSession(containerId, label, {
      outbox: {
        operation: "upsert",
        payload: terminalSessionProjectionPayload({ ...session, label }),
      },
    });
    notify();
    return renamed;
  }

  async function deleteTerminalSession(containerId) {
    const session = await requireTerminalSession(containerId);
    if (typeof browserLauncher.deleteContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少删除浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    if (terminalSessionIsBusy(session.containerId)) {
      throw collectorRuntimeError("会话正在确认或采集，暂时不能删除", "collector_runtime_terminal_session_busy", 409);
    }
    await sessionRegistry.setSessionDeletion(session.containerId, { phase: "deleting" });
    notify();
    let deleted;
    try {
      deleted = await browserLauncher.deleteContainer(session.containerId);
    } catch (error) {
      await sessionRegistry.setSessionDeletion(session.containerId, {
        phase: "failed",
        lastErrorCode: normalizeText(error?.code) || "terminal_session_delete_failed",
      });
      notify();
      throw error;
    }
    if (session.remoteSessionId) {
      const retirement = await sessionRegistry.retireSession(session.containerId, {
        expectedContainerId: session.containerId,
        installationId: session.installationId,
        deviceCredential: session.deviceCredential,
        protocolVersion: collectionSessionProtocolVersion,
      });
      collectionSessions.delete(String(session.remoteSessionId));
      collectionSessionReconciliation.set(String(session.remoteSessionId), {
        state: "retirement_queued",
        detectedAt: now().toISOString(),
        errorMessage: "",
      });
      notify();
      const completed = await flushTerminalSessionOutbox();
      return { ...deleted, retirementPending: !completed.has(retirement.outboxItem.id) };
    }
    await sessionRegistry.discardUnregisteredSession(session.containerId);
    notify();
    return deleted;
  }

  return {
    requireTerminalSession,
    terminalConfirmationMatches,
    finishTerminalSessionConfirmation,
    createTerminalSession,
    startTerminalSessionLogin,
    reportTerminalSessionVerification,
    openTerminalSession,
    startTerminalSessionCategoryConfirmation,
    renameTerminalSession,
    deleteTerminalSession,
  };
}

module.exports = { createTerminalSessionController };
