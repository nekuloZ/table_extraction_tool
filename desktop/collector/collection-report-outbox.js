const {
  validateCollectionResultSnapshot,
} = require("../../src/domain/competitor-collection-result");

function createCollectionReportOutbox({
  pendingCollectionReports,
  pendingReportPath,
  writePendingCollectionReports,
  fileSystem,
  request,
  collectionSessionRequestContext,
  now,
  normalizeText,
  dispatchCollectionSessionValidation,
  setLastError,
  getLastError,
  normalizePendingCollectionReport,
  pendingCollectionReportKey,
  findActiveSessionWork,
  executionCoordinator,
  clearDispatchConfirm,
  clearActiveSessionWork,
  pushRecent,
  notify,
} = {}) {
  async function persistPendingCollectionReports() {
    await writePendingCollectionReports({
      pendingReportPath,
      reports: pendingCollectionReports,
      fileSystem,
    });
  }

  async function reportCollectionProgress(task, progress, executorInfo = {}) {
    const claimToken = normalizeText(task?.run?.claimToken || task?.run?.claim_token);
    if (!claimToken) return;
    try {
      await request(`/api/competitors/collection/runs/${Number(task.run.id)}/progress`, {
        body: {
          ...collectionSessionRequestContext(task.session),
          claimToken,
          progress,
          executorInfo,
        },
      });
    } catch (_error) {
      // 进度回报是观测旁路，失败绝不影响采集主流程。
    }
  }

  async function sendCollectionReport(report) {
    const context = collectionSessionRequestContext(report.session);
    if (report.status === "succeeded") {
      return request(`/api/competitors/collection/runs/${report.runId}/complete`, {
        body: {
          ...context,
          claimToken: report.claimToken,
          resultSnapshot: report.resultSnapshot,
          evidenceSnapshot: report.evidenceSnapshot,
          capturedAt: report.capturedAt || now().toISOString(),
        },
      });
    }
    return request(`/api/competitors/collection/runs/${report.runId}/fail`, {
      body: {
        ...context,
        claimToken: report.claimToken,
        status: report.status,
        errorCode: report.errorCode,
        errorMessage: report.errorMessage,
        evidenceSnapshot: report.evidenceSnapshot,
      },
    });
  }

  function shouldValidateSessionAfterRun(report) {
    return report?.status === "login_required" && normalizeText(report?.errorCode).toUpperCase() === "SESSION_AUTH_EXPIRED";
  }

  function isOrphanedCollectionReport(report, error) {
    return Number(error?.status) === 404
      && /抖店同行采集会话不存在/.test(normalizeText(error?.message))
      && Number(report?.collectionSessionId) > 0;
  }

  // 服务端明确说明同一领取凭据已落到不同终态时，继续重报不会改变结果。
  // 保留本机证据供人工核对，但必须停止无限重试，避免一条历史任务污染终端健康状态。
  function isCollectionReportConflict(error) {
    const code = normalizeText(error?.code).toUpperCase();
    return code === "TERMINAL_REPORT_CONFLICT"
      || code === "STALE_CLAIM_TOKEN";
  }

  // 契约拒绝发生在服务端写入终态之前；它不是“服务端已有另一份最终结果”。
  // 老版本终端留下的 succeeded 回执在这里要改报失败，避免 run 永远停在 running。
  function downgradeRejectedSuccessReport(report, error) {
    if (report.status !== "succeeded") return false;
    const detail = normalizeText(error?.message) || "服务端拒绝了不完整的采集结果";
    report.status = "failed";
    report.resultSnapshot = {};
    report.evidenceSnapshot = {};
    report.capturedAt = null;
    report.errorCode = "PARSE_CONTRACT_VIOLATION";
    report.errorMessage = `采集结果未通过服务端契约校验：${detail}`.slice(0, 1000);
    report.retryCount = 0;
    report.lastErrorCode = "";
    report.lastError = "";
    report.deliveryState = "pending";
    report.conflictAt = null;
    return true;
  }

  function isFrozenContractRejectedReport(report) {
    return report?.deliveryState === "conflict"
      && normalizeText(report?.lastErrorCode).toUpperCase() === "PARSE_CONTRACT_VIOLATION";
  }

  function markCollectionReportConflict(report, error) {
    report.deliveryState = "conflict";
    report.lastErrorCode = normalizeText(error?.code).slice(0, 80);
    report.lastError = normalizeText(error?.message) || "采集结果与服务端最终状态冲突";
    report.conflictAt = now().toISOString();
  }

  async function flushPendingCollectionReports() {
    let changed = false;
    const failedSessionIds = new Set();
    const frozenContractRejectedReports = Array.from(pendingCollectionReports.values())
      .filter(isFrozenContractRejectedReport);
    if (frozenContractRejectedReports.length) {
      for (const report of frozenContractRejectedReports) {
        downgradeRejectedSuccessReport(report, { message: report.lastError });
      }
      // 旧终端已把这类记录写成 conflict；先持久化为失败回执，随后才能安全尝试收口。
      try {
        await persistPendingCollectionReports();
        changed = true;
      } catch (error) {
        setLastError({
          code: "collection_report_persist_failed",
          message: normalizeText(error?.message) || "同行采集结果无法写入待重报文件",
          at: now().toISOString(),
        });
        return {
          failedSessionIds: [],
          pendingSessionIds: frozenContractRejectedReports.map((report) => String(report.collectionSessionId)),
        };
      }
    }
    const reportsWaitingForPersistence = Array.from(pendingCollectionReports.values())
      .filter((report) => report.deliveryState === "persist_failed");
    if (reportsWaitingForPersistence.length) {
      try {
        // 不把尚未落盘的内存结果直接发送给服务端。先成功写入 outbox，崩溃后才能
        // 用同一 claim 安全重放；随后才允许释放当前会话继续领取任务。
        await persistPendingCollectionReports();
        for (const report of reportsWaitingForPersistence) {
          report.deliveryState = "pending";
          const task = findActiveSessionWork((item) => (
            item.kind === "collect" && item.pendingCollectionReport === report
          ));
          if (!task) continue;
          task.pendingCollectionReport = null;
          await releaseCollectionTaskAfterDurable(task, "report_pending");
          pushRecent(task);
        }
        changed = true;
      } catch (error) {
        setLastError({
          code: "collection_report_persist_failed",
          message: normalizeText(error?.message) || "同行采集结果无法写入待重报文件",
          at: now().toISOString(),
        });
        return {
          failedSessionIds: [],
          pendingSessionIds: reportsWaitingForPersistence.map((report) => String(report.collectionSessionId)),
        };
      }
    }
    const reportsBySession = new Map();
    for (const entry of pendingCollectionReports) {
      const [key, report] = entry;
      if (report.deliveryState !== "pending") continue;
      const sessionId = String(report.collectionSessionId);
      const reports = reportsBySession.get(sessionId) || [];
      reports.push([key, report]);
      reportsBySession.set(sessionId, reports);
    }

    await Promise.allSettled(Array.from(reportsBySession.entries()).map(async ([sessionId, reports]) => {
      for (const [key, report] of reports) {
        try {
          await sendCollectionReport(report);
          pendingCollectionReports.delete(key);
          changed = true;
          if (shouldValidateSessionAfterRun(report)) {
            try {
              await dispatchCollectionSessionValidation(report.session);
            } catch (error) {
              setLastError({
                code: normalizeText(error?.code) || "collection_session_validation_dispatch_failed",
                message: normalizeText(error?.message) || "采集完成后的会话验证启动失败",
                at: now().toISOString(),
              });
            }
          }
        } catch (error) {
          if (isOrphanedCollectionReport(report, error)) {
            pendingCollectionReports.delete(key);
            changed = true;
            continue;
          }
          if (normalizeText(error?.code).toUpperCase() === "PARSE_CONTRACT_VIOLATION"
            && downgradeRejectedSuccessReport(report, error)) {
            changed = true;
            setLastError({
              code: "collection_report_pending",
              message: `采集结果 #${report.runId} 未通过服务端契约校验，已改为失败回传。`,
              at: now().toISOString(),
            });
            continue;
          }
          if (isCollectionReportConflict(error)) {
            // 这条回执已因契约不合格被降级；冲突说明服务端已有新的权威终态，
            // 继续保留旧的不合格成功结果只会让系统信息永久报警。
            if (normalizeText(report.errorCode).toUpperCase() === "PARSE_CONTRACT_VIOLATION") {
              pendingCollectionReports.delete(key);
              changed = true;
              continue;
            }
            markCollectionReportConflict(report, error);
            changed = true;
            setLastError({
              code: "collection_report_conflict",
              message: `采集结果 #${report.runId} 与服务端最终状态冲突，已停止自动重试，等待人工核对。`,
              at: now().toISOString(),
            });
            continue;
          }
          failedSessionIds.add(sessionId);
          report.retryCount += 1;
          report.lastErrorCode = normalizeText(error?.code).slice(0, 80);
          report.lastError = normalizeText(error?.message) || "同行采集结果上报失败";
          changed = true;
          setLastError({
            code: "collection_report_pending",
            message: report.lastError,
            at: now().toISOString(),
          });
          break;
        }
      }
    }));
    const hasPendingReports = Array.from(pendingCollectionReports.values())
      .some((report) => report.deliveryState === "pending");
    const hasConflicts = Array.from(pendingCollectionReports.values())
      .some((report) => report.deliveryState === "conflict");
    if (!hasPendingReports && !hasConflicts && ["collection_report_pending", "collection_report_conflict"].includes(getLastError()?.code)) {
      setLastError(null);
    }
    if (changed) await persistPendingCollectionReports();
    return {
      failedSessionIds: Array.from(failedSessionIds),
      pendingSessionIds: Array.from(new Set(
        Array.from(pendingCollectionReports.values())
          .filter((report) => report.deliveryState !== "conflict")
          .map((report) => String(report.collectionSessionId))
      )),
    };
  }

  async function finishCollectionTask(runId, {
    status,
    resultSnapshot,
    evidenceSnapshot,
    errorCode = "",
    errorMessage = "",
    capturedAt,
  } = {}) {
    const id = Number(runId);
    const task = findActiveSessionWork((item) => (
      item.kind === "collect" && Number(item.run.id) === id
    ));
    if (!task || Number(task.run.id) !== id) {
      const error = new Error("同行采集任务不存在或已结束");
      error.code = "collector_runtime_task_not_found";
      error.status = 404;
      error.expose = true;
      throw error;
    }
    const report = normalizePendingCollectionReport({
      runId: id,
      session: task.session,
      claimToken: normalizeText(task.run.claimToken || task.run.claim_token),
      status,
      resultSnapshot,
      evidenceSnapshot,
      capturedAt,
      errorCode,
      errorMessage,
      createdAt: now().toISOString(),
    });
    task.errorCode = errorCode;
    task.errorMessage = errorMessage;
    const reportKey = pendingCollectionReportKey(report);
    pendingCollectionReports.set(reportKey, report);
    try {
      await persistPendingCollectionReports();
    } catch (persistError) {
      report.deliveryState = "persist_failed";
      task.pendingCollectionReport = report;
      task.state = "report_persist_failed";
      setLastError({
        code: "collection_report_persist_failed",
        message: normalizeText(persistError?.message) || "同行采集结果无法写入待重报文件",
        at: now().toISOString(),
      });
      notify();
      return { id, status: "report_persist_failed" };
    }

    await releaseCollectionTaskAfterDurable(task, "report_reporting");
    try {
      const saved = await sendCollectionReport(report);
      pendingCollectionReports.delete(reportKey);
      try {
        await persistPendingCollectionReports();
      } catch (persistError) {
        // 服务端已确认；删除回写失败只会在下次启动时安全重放同一 claim，不能把
        // 已确认结果重新显示成发送失败。
        setLastError({
          code: "collection_report_ack_persist_failed",
          message: normalizeText(persistError?.message) || "采集结果确认后无法清理待重报文件",
          at: now().toISOString(),
        });
      }
      task.state = status;
      pushRecent(task);
      notify();
      return saved;
    } catch (error) {
      task.state = "report_pending";
      setLastError({
        code: "collection_report_pending",
        message: normalizeText(error?.message) || "同行采集结果上报失败，终端将稍后重报",
        at: now().toISOString(),
      });
      pushRecent(task);
      notify();
      return { id, status: "report_pending" };
    }
  }

  async function releaseCollectionTaskAfterDurable(task, state) {
    // 签发失败没有自己的 attempt，不可释放旧任务的锁。
    if (task.attempt) {
      await executionCoordinator.finalize({
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
      });
    }
    clearDispatchConfirm(task);
    clearActiveSessionWork(task);
    task.state = state;
  }

  async function completeCollectionTask(runId, input = {}) {
    const task = findActiveSessionWork((item) => (
      item.kind === "collect" && Number(item.run.id) === Number(runId)
    ));
    const resultContract = validateCollectionResultSnapshot({
      run: task?.run,
      resultSnapshot: input.resultSnapshot || {},
      snapshotState: input.resultSnapshot?.snapshotState || input.resultSnapshot?.snapshot_state,
    });
    if (!resultContract.ok) {
      return finishCollectionTask(runId, {
        status: String(task?.run?.triggerType || task?.run?.trigger_type || "").toLowerCase() === "scheduled"
          ? "retrying"
          : "failed",
        errorCode: resultContract.code,
        errorMessage: resultContract.message,
      });
    }
    return finishCollectionTask(runId, {
      status: "succeeded",
      resultSnapshot: input.resultSnapshot || {},
      evidenceSnapshot: input.evidenceSnapshot || {},
      capturedAt: input.capturedAt,
    });
  }

  async function failCollectionTask(runId, input = {}) {
    const status = normalizeText(input.status || "failed").toLowerCase();
    if (!["failed", "login_required", "retrying"].includes(status)) {
      const error = new Error("同行采集失败状态不正确");
      error.code = "collector_runtime_invalid_failure";
      error.status = 400;
      error.expose = true;
      throw error;
    }
    return finishCollectionTask(runId, {
      status,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      evidenceSnapshot: input.evidenceSnapshot || {},
    });
  }

  return {
    persistPendingCollectionReports,
    reportCollectionProgress,
    sendCollectionReport,
    flushPendingCollectionReports,
    finishCollectionTask,
    completeCollectionTask,
    failCollectionTask,
  };
}

module.exports = { createCollectionReportOutbox };
