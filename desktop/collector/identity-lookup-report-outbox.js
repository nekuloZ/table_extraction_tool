// 企业号身份查询的回执 outbox。它和采集结果使用相同的 write-ahead 顺序，
// 但候选列表与采集快照是不同领域数据，因此保持独立模块和独立持久化文件。
function createIdentityLookupReportOutbox({
  pendingIdentityLookupReports,
  pendingReportPath,
  writePendingIdentityLookupReports,
  fileSystem,
  request,
  collectionSessionRequestContext,
  now,
  normalizeText,
  setLastError,
  getLastError,
  normalizePendingIdentityLookupReport,
  pendingIdentityLookupReportKey,
  findActiveSessionWork,
  executionCoordinator,
  clearActiveSessionWork,
  pushRecent,
  notify,
} = {}) {
  async function persistPendingIdentityLookupReports() {
    await writePendingIdentityLookupReports({
      pendingReportPath,
      reports: pendingIdentityLookupReports,
      fileSystem,
    });
  }

  async function sendIdentityLookupReport(report) {
    const context = collectionSessionRequestContext(report.session);
    if (report.status === "succeeded") {
      return request(`/api/competitors/collection/identity-lookups/${report.lookupId}/complete`, {
        body: {
          ...context,
          claimToken: report.claimToken,
          candidates: report.candidates,
          ...(report.confirmedProfile ? { confirmedProfile: report.confirmedProfile } : {}),
        },
      });
    }
    return request(`/api/competitors/collection/identity-lookups/${report.lookupId}/fail`, {
      body: {
        ...context,
        claimToken: report.claimToken,
        errorCode: report.errorCode,
        errorMessage: report.errorMessage,
      },
    });
  }

  function isIdentityLookupReportConflict(error) {
    const code = normalizeText(error?.code).toUpperCase();
    return code === "STALE_IDENTITY_LOOKUP_CLAIM" || code === "TERMINAL_REPORT_CONFLICT";
  }

  function markIdentityLookupReportConflict(report, error) {
    report.deliveryState = "conflict";
    report.lastErrorCode = normalizeText(error?.code).slice(0, 80);
    report.lastError = normalizeText(error?.message) || "身份查询回执与服务端最终状态冲突";
    report.conflictAt = now().toISOString();
  }

  async function releaseIdentityLookupTaskAfterDurable(task, state) {
    if (task.attempt) {
      await executionCoordinator.finalize({
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
      });
    }
    clearActiveSessionWork(task);
    task.state = state;
  }

  async function recoverPersistFailedIdentityLookupReports() {
    const reports = Array.from(pendingIdentityLookupReports.values())
      .filter((report) => report.deliveryState === "persist_failed");
    if (!reports.length) return false;
    try {
      await persistPendingIdentityLookupReports();
      for (const report of reports) {
        report.deliveryState = "pending";
        const task = findActiveSessionWork((item) => (
          item.kind === "identity_lookup" && item.pendingIdentityLookupReport === report
        ));
        if (!task) continue;
        task.pendingIdentityLookupReport = null;
        await releaseIdentityLookupTaskAfterDurable(task, "identity_report_pending");
        pushRecent({ run: task.lookup, ...task });
      }
      return true;
    } catch (error) {
      setLastError({
        code: "identity_lookup_report_persist_failed",
        message: normalizeText(error?.message) || "企业号查询回执无法写入待重报文件",
        at: now().toISOString(),
      });
      return false;
    }
  }

  async function flushPendingIdentityLookupReports() {
    let changed = await recoverPersistFailedIdentityLookupReports();
    const pendingPersistFailed = Array.from(pendingIdentityLookupReports.values())
      .some((report) => report.deliveryState === "persist_failed");
    if (pendingPersistFailed) {
      return { pendingLookupIds: Array.from(pendingIdentityLookupReports.values()).map((report) => report.lookupId) };
    }
    for (const [key, report] of pendingIdentityLookupReports) {
      if (report.deliveryState !== "pending") continue;
      try {
        await sendIdentityLookupReport(report);
        pendingIdentityLookupReports.delete(key);
        changed = true;
      } catch (error) {
        if (Number(error?.status) === 404) {
          pendingIdentityLookupReports.delete(key);
          changed = true;
          continue;
        }
        if (isIdentityLookupReportConflict(error)) {
          markIdentityLookupReportConflict(report, error);
          changed = true;
          setLastError({
            code: "identity_lookup_report_conflict",
            message: `企业号查询 #${report.lookupId} 与服务端最终状态冲突，已停止自动重试。`,
            at: now().toISOString(),
          });
          continue;
        }
        report.retryCount += 1;
        report.lastErrorCode = normalizeText(error?.code).slice(0, 80);
        report.lastError = normalizeText(error?.message) || "企业号查询回执上报失败";
        changed = true;
        setLastError({
          code: "identity_lookup_report_pending",
          message: report.lastError,
          at: now().toISOString(),
        });
        break;
      }
    }
    if (changed) await persistPendingIdentityLookupReports();
    const hasPending = Array.from(pendingIdentityLookupReports.values())
      .some((report) => report.deliveryState === "pending");
    const hasConflicts = Array.from(pendingIdentityLookupReports.values())
      .some((report) => report.deliveryState === "conflict");
    if (!hasPending && !hasConflicts && ["identity_lookup_report_pending", "identity_lookup_report_conflict"].includes(getLastError()?.code)) {
      setLastError(null);
    }
    return {
      pendingLookupIds: Array.from(pendingIdentityLookupReports.values())
        .filter((report) => report.deliveryState !== "conflict")
        .map((report) => report.lookupId),
    };
  }

  async function finishIdentityLookupTask(lookupId, {
    status,
    candidates,
    confirmedProfile,
    errorCode = "",
    errorMessage = "",
  } = {}) {
    const id = Number(lookupId);
    const task = findActiveSessionWork((item) => (
      item.kind === "identity_lookup" && Number(item.lookup.id) === id
    ));
    if (!task || Number(task.lookup.id) !== id) {
      const error = new Error("企业号查询不存在或已结束");
      error.code = "collector_runtime_identity_lookup_not_found";
      error.status = 404;
      error.expose = true;
      throw error;
    }
    if (status === "succeeded") {
      const expected = task.lookup.expectedIdentity;
      const isFinal = task.lookup.purpose === "profile_confirmation";
      if ((isFinal && (!expected || !confirmedProfile
        || confirmedProfile.targetKind !== expected.targetKind
        || confirmedProfile.canonicalPlatformUid !== expected.canonicalPlatformUid))
        || (!isFinal && confirmedProfile != null)) {
        const error = new Error("最终主页确认与当前任务不一致，请重新定位");
        error.code = "collector_runtime_profile_confirmation_mismatch";
        error.status = 409;
        throw error;
      }
    }
    const report = normalizePendingIdentityLookupReport({
      lookupId: id,
      session: task.session,
      claimToken: normalizeText(task.lookup.claimToken || task.lookup.claim_token),
      status,
      candidates,
      confirmedProfile,
      errorCode,
      errorMessage,
      createdAt: now().toISOString(),
    });
    task.errorCode = report.errorCode;
    task.errorMessage = report.errorMessage;
    const reportKey = pendingIdentityLookupReportKey(report);
    pendingIdentityLookupReports.set(reportKey, report);
    try {
      await persistPendingIdentityLookupReports();
    } catch (persistError) {
      report.deliveryState = "persist_failed";
      task.pendingIdentityLookupReport = report;
      task.state = "identity_report_persist_failed";
      setLastError({
        code: "identity_lookup_report_persist_failed",
        message: normalizeText(persistError?.message) || "企业号查询回执无法写入待重报文件",
        at: now().toISOString(),
      });
      notify();
      return { id, status: "report_persist_failed" };
    }

    await releaseIdentityLookupTaskAfterDurable(task, "identity_report_reporting");
    try {
      const saved = await sendIdentityLookupReport(report);
      pendingIdentityLookupReports.delete(reportKey);
      try {
        await persistPendingIdentityLookupReports();
      } catch (persistError) {
        setLastError({
          code: "identity_lookup_report_ack_persist_failed",
          message: normalizeText(persistError?.message) || "身份查询确认后无法清理待重报文件",
          at: now().toISOString(),
        });
      }
      task.state = status;
      pushRecent({ run: task.lookup, ...task });
      notify();
      return saved;
    } catch (error) {
      task.state = "identity_report_pending";
      pushRecent({ run: task.lookup, ...task });
      setLastError({
        code: "identity_lookup_report_pending",
        message: normalizeText(error?.message) || "企业号查询回执上报失败，终端将稍后重报",
        at: now().toISOString(),
      });
      notify();
      return { id, status: "report_pending" };
    }
  }

  async function completeIdentityLookupTask(lookupId, input = {}) {
    return finishIdentityLookupTask(lookupId, {
      status: "succeeded",
      candidates: Array.isArray(input.candidates) ? input.candidates : [],
      confirmedProfile: input.confirmedProfile,
    });
  }

  async function failIdentityLookupTask(lookupId, input = {}) {
    return finishIdentityLookupTask(lookupId, {
      status: "failed",
      errorCode: normalizeText(input.errorCode) || "IDENTITY_LOOKUP_FAILED",
      errorMessage: normalizeText(input.errorMessage) || "企业号查询失败",
    });
  }

  return {
    completeIdentityLookupTask,
    failIdentityLookupTask,
    finishIdentityLookupTask,
    flushPendingIdentityLookupReports,
    persistPendingIdentityLookupReports,
    sendIdentityLookupReport,
  };
}

module.exports = { createIdentityLookupReportOutbox };
