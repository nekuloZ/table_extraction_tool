const {
  assertCaptureFreshness,
  assertPageSessionForCandidate,
  candidatesForAccount,
  candidatesForCapture,
  normalizeCaptureId,
  normalizeCapturedAt,
  targetDecision,
  targetError,
} = require("../domain/plugin-account-target");
const {
  issuePluginAccountTargetToken,
  verifyPluginAccountTargetToken,
} = require("./plugin-account-target-token");
const { toShanghaiDate } = require("../db/time");

function read(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function text(value) {
  return String(value || "").trim();
}

function number(value) {
  const normalized = Number(value);
  return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : null;
}

function nonNegativeInteger(value) {
  const normalized = Number(value);
  return Number.isSafeInteger(normalized) && normalized >= 0 ? normalized : null;
}

function normalizeScheduledTarget(input = {}) {
  if (input.scheduledTarget === undefined || input.scheduledTarget === null) return null;
  if (!input.scheduledTarget || typeof input.scheduledTarget !== "object") {
    throw targetError("PLUGIN_TARGET_INVALID", "自动上传目标格式无效");
  }
  const sheetId = number(input.scheduledTarget.sheetId ?? input.scheduledTarget.id);
  if (!sheetId) {
    throw targetError("PLUGIN_TARGET_INVALID", "自动上传目标缺少有效数据单");
  }
  const revisionValue = input.scheduledTarget.revision;
  const revision = revisionValue === undefined || revisionValue === null
    ? null
    : nonNegativeInteger(revisionValue);
  if (revisionValue !== undefined && revisionValue !== null && revision === null) {
    throw targetError("PLUGIN_TARGET_INVALID", "自动上传目标缺少有效版本");
  }
  const scheduleEntryValue = input.scheduledTarget.scheduleEntryId ?? input.scheduledTarget.schedule_entry_id;
  const scheduleEntryId = scheduleEntryValue === undefined || scheduleEntryValue === null
    ? null
    : number(scheduleEntryValue);
  if (scheduleEntryValue !== undefined && scheduleEntryValue !== null && !scheduleEntryId) {
    throw targetError("PLUGIN_TARGET_INVALID", "自动上传目标缺少有效排班条目");
  }
  return { sheetId, revision, scheduleEntryId };
}

function captureRootSubmissionKey(connectionId, captureId) {
  return `plugin:live:capture:${connectionId}:${captureId}`;
}

function captureOperationSubmissionKey(captureId, sheetId) {
  return `plugin:live:capture:${captureId}:sheet:${sheetId}`;
}

function serializeCapture(context) {
  if (!context) return null;
  return {
    id: number(read(context, "id")),
    captureId: String(read(context, "capture_id") || ""),
    connectionId: number(read(context, "connection_id")),
    accountId: number(read(context, "account_id")),
    capturedAt: read(context, "captured_at") || null,
    receivedAt: read(context, "received_at") || null,
    rootInputVersionId: number(read(context, "root_input_version_id")),
    state: String(read(context, "state") || "captured"),
    selectedSheetId: number(read(context, "selected_sheet_id")),
    selectedRevision:
      read(context, "selected_revision") === null || read(context, "selected_revision") === undefined
        ? null
        : Number(read(context, "selected_revision")),
    matchBasis: read(context, "match_basis") || null,
    submissionKey: read(context, "submission_key") || null,
    manualOverride: Boolean(read(context, "manual_override")),
    reasonCode: read(context, "reason_code") || null,
    selectedAt: read(context, "selected_at") || null,
  };
}

function requireSameCaptureIdentity(context, expected) {
  const mismatched =
    number(read(context, "connection_id")) !== expected.connectionId ||
    number(read(context, "account_id")) !== expected.accountId ||
    text(read(context, "installation_id")) !== expected.installationId ||
    text(read(context, "device_id")) !== expected.deviceId ||
    normalizeCapturedAt(read(context, "captured_at")).toISOString() !== expected.capturedAt.toISOString() ||
    text(read(context, "payload_hash")) !== expected.payloadHash;
  if (mismatched) {
    throw targetError("PLUGIN_CAPTURE_INVALID", "同一 captureId 的身份或原始采集内容不一致");
  }
}

function requiredCaptureEnvelope(input, { connectionId, captureId, capturedAt }) {
  const capture = input?.capture || input?.captureEnvelope || input || {};
  const sourceMetadata = {
    ...(capture.sourceMetadata && typeof capture.sourceMetadata === "object" ? capture.sourceMetadata : {}),
    pluginVersion: text(capture?.sourceMetadata?.pluginVersion || capture.pluginVersion),
    capturedAt: capturedAt.toISOString(),
    captureId,
    captureConnectionId: connectionId,
  };
  return {
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: captureRootSubmissionKey(connectionId, captureId),
    inputSchemaVersion: capture.inputSchemaVersion,
    basePatch: capture.basePatch,
    rawPayload: capture.rawPayload,
    evidence: capture.evidence,
    sourceMetadata,
    capturedAt: capturedAt.toISOString(),
  };
}

function selectedCandidate(context, candidates) {
  const sheetId = number(read(context, "selected_sheet_id"));
  const revision = Number(read(context, "selected_revision"));
  const matchBasis = read(context, "match_basis");
  return candidates.find(
    (candidate) =>
      candidate.sheetId === sheetId &&
      candidate.revision === revision &&
      candidate.matchBasis === matchBasis
  ) || null;
}

function createPluginAccountTargetService({
  liveDataSheetRepository,
  browserSessionContainerService,
  inputVersioningService,
  inputVersionRepository,
  captureContextRepository,
  tokenSecret,
  now = () => new Date(),
  captureMaximumAgeMs,
}) {
  if (!liveDataSheetRepository) throw new Error("plugin account target requires live data sheet repository");
  if (!browserSessionContainerService) throw new Error("plugin account target requires browser session service");
  if (!inputVersioningService) throw new Error("plugin account target requires input version service");
  if (!inputVersionRepository) throw new Error("plugin account target requires input version repository");
  if (!captureContextRepository) throw new Error("plugin account target requires capture context repository");

  async function resolveContext(input = {}, { renewLease = false } = {}) {
    if (typeof browserSessionContainerService.getAccountTargetContext !== "function") {
      throw targetError("PLUGIN_CLIENT_OUTDATED", "服务端尚未启用插件账号目标上下文");
    }
    return browserSessionContainerService.getAccountTargetContext(
      input.captureContext || input,
      { renewLease }
    );
  }

  async function queryCandidateRows(accountId, capturedAt) {
    if (typeof liveDataSheetRepository.listPluginTargetCandidates !== "function") {
      throw targetError("PLUGIN_TARGET_UNAVAILABLE", "服务端尚未启用插件账号目标查询");
    }
    return liveDataSheetRepository.listPluginTargetCandidates({
      accountId,
      businessDate: toShanghaiDate(capturedAt),
    });
  }

  async function queryCandidates(accountId, capturedAt) {
    const rows = await queryCandidateRows(accountId, capturedAt);
    return candidatesForCapture({ accountId, capturedAt, sheets: rows });
  }

  async function queryAvailableCandidates(accountId, capturedAt) {
    const rows = await queryCandidateRows(accountId, capturedAt);
    return candidatesForAccount({ accountId, sheets: rows });
  }

  async function queryExactCandidate({ accountId, capturedAt, sheetId, manualOverride = false }) {
    if (typeof liveDataSheetRepository.getSheet !== "function") {
      throw targetError("PLUGIN_TARGET_UNAVAILABLE", "服务端尚未启用插件账号目标精确查询");
    }
    const row = await liveDataSheetRepository.getSheet(sheetId);
    if (!row || String(read(row, "status") || "") === "not_started") return null;
    const candidate = candidatesForAccount({ accountId, sheets: [row] })
      .find((item) => item.sheetId === Number(sheetId)) || null;
    if (!candidate) return null;
    // 人工明确指定 ID 时不按采集日期筛掉目标，身份/版本/完成保护仍独立校验。
    if (manualOverride) return candidate;
    const captured = normalizeCapturedAt(capturedAt);
    const businessDates = new Set([
      toShanghaiDate(captured),
      toShanghaiDate(new Date(captured.getTime() - 24 * 60 * 60 * 1000)),
    ]);
    return businessDates.has(candidate.businessDate) ? candidate : null;
  }
  function candidateForScheduledTarget(scheduledTarget, candidates) {
    if (!scheduledTarget) return null;
    const candidate = candidates.find((item) => item.sheetId === scheduledTarget.sheetId);
    if (!candidate) {
      throw targetError("PLUGIN_TARGET_STALE", "预定上传的数据单已不在当前账号可用范围，请刷新后重试");
    }
    if (scheduledTarget.revision !== null && candidate.revision !== scheduledTarget.revision) {
      throw targetError("PLUGIN_TARGET_STALE", "预定上传的数据单版本已更新，请刷新后重试");
    }
    if (scheduledTarget.scheduleEntryId !== null && candidate.scheduleEntryId !== scheduledTarget.scheduleEntryId) {
      throw targetError("PLUGIN_TARGET_STALE", "预定上传的数据单排班已变化，请刷新后重试");
    }
    return candidate;
  }

  function identityFor(context) {
    const connectionId = number(context?.connection?.connectionId ?? context?.connection?.connection_id);
    const accountId = number(context?.connection?.accountId ?? context?.connection?.account_id);
    const installationId = text(context?.installation?.id ?? context?.installation?.installationId);
    const deviceId = text(context?.device?.id);
    if (!connectionId || !accountId || !installationId || !deviceId) {
      throw targetError("PLUGIN_CAPTURE_INVALID", "插件采集上下文不完整");
    }
    return { connectionId, accountId, installationId, deviceId };
  }

  async function persistCapture({ input, context, capturedAt }) {
    const captureId = normalizeCaptureId(input.captureId);
    const identity = identityFor(context);
    const envelope = requiredCaptureEnvelope(input, {
      connectionId: identity.connectionId,
      captureId,
      capturedAt,
    });
    const submission = inputVersioningService.normalizeSubmission(envelope);
    const expected = { ...identity, capturedAt, payloadHash: submission.payloadHash };
    const saved = await captureContextRepository.createOrGet({
      captureId,
      ...identity,
      capturedAt: capturedAt.toISOString(),
      payloadHash: submission.payloadHash,
    });
    if (!saved.context) {
      throw targetError("PLUGIN_CAPTURE_INVALID", "插件采集上下文无法保存");
    }
    if (saved.created) {
      await captureContextRepository.appendEvent({
        contextId: saved.context.id,
        toState: "captured",
        details: { rootSubmissionKey: envelope.submissionKey },
      });
    } else {
      requireSameCaptureIdentity(saved.context, expected);
    }

    const existingRoots = await inputVersionRepository.listRootBySubmissionKey({
      sheetType: "live",
      sourceType: "plugin_auto",
      submissionKey: envelope.submissionKey,
    });
    const matchingRoot = existingRoots.find((row) => text(row.payload_hash) === submission.payloadHash);
    if (existingRoots.length && !matchingRoot) {
      throw targetError("PLUGIN_CAPTURE_INVALID", "同一 captureId 不能替换已保留的原始采集");
    }
    const root = matchingRoot || (await inputVersioningService.persistRootCandidate(envelope)).input;
    const attached = await captureContextRepository.attachRoot({
      contextId: saved.context.id,
      rootInputVersionId: root.id,
      payloadHash: submission.payloadHash,
    });
    if (!attached) {
      throw targetError("PLUGIN_CAPTURE_INVALID", "插件采集根输入归属冲突");
    }
    return { capture: attached, root, submission };
  }

  function captureToken(candidate, capture) {
    return issuePluginAccountTargetToken(
      {
        accountId: number(read(capture, "account_id")),
        connectionId: number(read(capture, "connection_id")),
        captureId: String(read(capture, "capture_id")),
        capturedAt: normalizeCapturedAt(read(capture, "captured_at")).toISOString(),
        sheetId: candidate.sheetId,
        revision: candidate.revision,
        matchBasis: candidate.matchBasis,
      },
      { secret: tokenSecret, now: () => now().getTime() }
    );
  }

  async function issueOperation(candidate, capture) {
    const submissionKey = text(read(capture, "submission_key")) ||
      captureOperationSubmissionKey(String(read(capture, "capture_id")), candidate.sheetId);
    const token = await inputVersioningService.issuePluginToken({
      sheetType: "live",
      sheetId: candidate.sheetId,
      revision: candidate.revision,
      submissionKey,
      inputSchemaVersion: "live-v1",
    });
    return {
      ...candidate,
      selectionToken: captureToken(candidate, capture),
      operationToken: token,
      submissionKey,
      inputSchemaVersion: "live-v1",
    };
  }

  async function formatDecision(capture, { timingCandidates, availableCandidates, exactScheduledCandidate = null }, rollout, scheduledTarget = null) {
    const current = serializeCapture(capture);
    const selected = selectedCandidate(capture, availableCandidates);
    if (selected && ["auto_targeted", "uploading", "uploaded"].includes(current.state)) {
      const target = await issueOperation(selected, capture);
      return {
        status: current.state === "uploaded" ? "uploaded" : "auto_targeted",
        accountId: current.accountId,
        capturedAt: current.capturedAt,
        capture: current,
        candidates: [target],
        target,
        connectionId: current.connectionId,
        rollout,
      };
    }
    const scheduledCandidate = candidateForScheduledTarget(
      scheduledTarget,
      scheduledTarget ? [exactScheduledCandidate].filter(Boolean) : availableCandidates
    );
    if (scheduledCandidate) {
      const saved = await captureContextRepository.transition({
        contextId: current.id,
        fromStates: ["captured", "resolving", "manual_pending"],
        toState: "auto_targeted",
        selectedSheetId: scheduledCandidate.sheetId,
        selectedRevision: scheduledCandidate.revision,
        matchBasis: scheduledCandidate.matchBasis,
        submissionKey: captureOperationSubmissionKey(current.captureId, scheduledCandidate.sheetId),
        selectedAt: now().toISOString(),
        details: { selection: "scheduled_target" },
      });
      const persisted = saved || capture;
      const target = await issueOperation(scheduledCandidate, persisted);
      return {
        status: "auto_targeted",
        accountId: current.accountId,
        capturedAt: current.capturedAt,
        capture: serializeCapture(persisted),
        candidates: [target],
        target,
        connectionId: current.connectionId,
        rollout,
      };
    }
    const decision = targetDecision({
      accountId: current.accountId,
      capturedAt: current.capturedAt,
      sheets: timingCandidates.map((candidate) => ({
        id: candidate.sheetId,
        revision: candidate.revision,
        schedule_entry_id: candidate.scheduleEntryId,
        room_id: candidate.roomId,
        room_name: candidate.roomName,
        account_id: candidate.accountId,
        account_name: candidate.accountName,
        business_date: candidate.businessDate,
        start_minute: candidate.startMinute,
        end_minute: candidate.endMinute,
        segment_no: candidate.segmentNo,
        actual_interval_confirmed_at: candidate.actualIntervalConfirmedAt,
      })),
    });
    if (decision.status === "manual_required") {
      const saved = await captureContextRepository.transition({
        contextId: current.id,
        fromStates: ["captured", "resolving", "manual_pending"],
        toState: "manual_pending",
        reasonCode: "PLUGIN_TARGET_MANUAL_REQUIRED",
        details: { candidateCount: decision.candidates.length },
      });
      return {
        ...decision,
        capture: serializeCapture(saved || capture),
        connectionId: current.connectionId,
        rollout,
      };
    }
    const target = decision.target;
    const saved = await captureContextRepository.transition({
      contextId: current.id,
      fromStates: ["captured", "resolving", "manual_pending"],
      toState: "auto_targeted",
      selectedSheetId: target.sheetId,
      selectedRevision: target.revision,
      matchBasis: target.matchBasis,
      submissionKey: captureOperationSubmissionKey(current.captureId, target.sheetId),
      selectedAt: now().toISOString(),
      details: { selection: "automatic" },
    });
    const persisted = saved || capture;
    const operation = await issueOperation(target, persisted);
    return {
      ...decision,
      capture: serializeCapture(persisted),
      candidates: [operation],
      target: operation,
      connectionId: current.connectionId,
      rollout,
    };
  }

  async function loadAuthorizedCapture({ input, allowStates = null, renewLease = false }) {
    const context = await resolveContext(input, { renewLease });
    const identity = identityFor(context);
    const captureId = normalizeCaptureId(input.captureId);
    const capture = await captureContextRepository.findByConnectionCapture({
      connectionId: identity.connectionId,
      captureId,
    });
    if (!capture || text(read(capture, "installation_id")) !== identity.installationId ||
      text(read(capture, "device_id")) !== identity.deviceId ||
      number(read(capture, "account_id")) !== identity.accountId) {
      throw targetError("PLUGIN_CAPTURE_INVALID", "当前设备无权访问该采集");
    }
    if (allowStates && !allowStates.includes(String(read(capture, "state")))) {
      throw targetError("PLUGIN_CAPTURE_STALE", "该采集状态不能执行此操作");
    }
    return { context, identity, capture };
  }

  return {
    async resolve(input = {}) {
      const capturedAt = normalizeCapturedAt(input.capturedAt);
      const rollout = await browserSessionContainerService.getAccountTargetRollout();
      if (!rollout?.enabled) {
        return {
          status: "legacy_fallback",
          capturedAt: capturedAt.toISOString(),
          candidates: [],
          rollout,
        };
      }
      const context = await resolveContext(input);
      const persisted = await persistCapture({ input, context, capturedAt });
      try {
        assertCaptureFreshness(capturedAt, { now: now(), maximumAgeMs: captureMaximumAgeMs });
      } catch (error) {
        await captureContextRepository.transition({
          contextId: persisted.capture.id,
          fromStates: ["captured", "resolving", "manual_pending"],
          toState: "expired",
          reasonCode: error.code || "PLUGIN_CAPTURE_STALE",
          reasonNote: error.message,
        });
        throw error;
      }
      const accountId = number(read(persisted.capture, "account_id"));
      const persistedCapturedAt = normalizeCapturedAt(read(persisted.capture, "captured_at"));
      const rows = await queryCandidateRows(accountId, persistedCapturedAt);
      const scheduledTarget = normalizeScheduledTarget(input);
      const exactScheduledCandidate = scheduledTarget
        ? await queryExactCandidate({
          accountId,
          capturedAt: persistedCapturedAt,
          sheetId: scheduledTarget.sheetId,
        })
        : null;
      const pageSession = input.capture?.sourceMetadata?.pageSession ||
        input.captureEnvelope?.sourceMetadata?.pageSession || null;
      const timingCandidates = candidatesForCapture({ accountId, capturedAt: persistedCapturedAt, sheets: rows });
      const candidateToVerify = scheduledTarget
        ? exactScheduledCandidate
        : timingCandidates.length === 1 ? timingCandidates[0] : null;
      if (candidateToVerify) {
        assertPageSessionForCandidate(pageSession, candidateToVerify, {
          required: context.connection?.primaryBinding === false,
        });
      }
      return formatDecision(persisted.capture, {
        timingCandidates,
        availableCandidates: candidatesForAccount({ accountId, sheets: rows }),
        exactScheduledCandidate,
      }, rollout, scheduledTarget);
    },

    async manualCandidates(input = {}) {
      const { context, capture } = await loadAuthorizedCapture({
        input,
        allowStates: ["manual_pending", "auto_targeted", "uploading"],
        renewLease: true,
      });
      assertCaptureFreshness(read(capture, "captured_at"), { now: now(), maximumAgeMs: captureMaximumAgeMs });
      const candidates = await queryAvailableCandidates(
        number(read(capture, "account_id")),
        normalizeCapturedAt(read(capture, "captured_at"))
      );
      return {
        status: "manual_required",
        capture: serializeCapture(capture),
        connectionId: number(context.connection?.connectionId ?? context.connection?.connection_id),
        candidates: candidates.map((candidate) => ({ ...candidate, selectionToken: captureToken(candidate, capture) })),
      };
    },

    async manualSelect(input = {}) {
      const reasonCode = text(input.reasonCode);
      const reasonNote = text(input.reasonNote) || null;
      if (!reasonCode || reasonCode.length > 80) {
        throw targetError("PLUGIN_TARGET_MANUAL_REQUIRED", "人工选择必须填写原因代码");
      }
      if (reasonNote && reasonNote.length > 500) {
        throw targetError("PLUGIN_TARGET_MANUAL_REQUIRED", "人工选择备注不能超过 500 个字符");
      }
      const sheetId = number(input.sheetId);
      if (!sheetId) throw targetError("PLUGIN_TARGET_STALE", "人工选择缺少有效数据单");
      const { context, identity, capture } = await loadAuthorizedCapture({
        input,
        allowStates: ["manual_pending", "auto_targeted"],
        renewLease: true,
      });
      assertCaptureFreshness(read(capture, "captured_at"), { now: now(), maximumAgeMs: captureMaximumAgeMs });
      const candidate = await queryExactCandidate({
        accountId: number(read(capture, "account_id")),
        capturedAt: normalizeCapturedAt(read(capture, "captured_at")),
        sheetId,
        manualOverride: true,
      });
      if (!candidate) {
        throw targetError("PLUGIN_TARGET_STALE", "选择的数据单已不在当前可用范围，请重新匹配");
      }
      const saved = await captureContextRepository.transition({
        contextId: capture.id,
        fromStates: ["manual_pending", "auto_targeted"],
        toState: "auto_targeted",
        selectedSheetId: candidate.sheetId,
        selectedRevision: candidate.revision,
        matchBasis: candidate.matchBasis,
        submissionKey: captureOperationSubmissionKey(String(read(capture, "capture_id")), candidate.sheetId),
        manualOverride: true,
        operatorDeviceId: identity.deviceId,
        reasonCode,
        reasonNote,
        selectedAt: now().toISOString(),
        details: { selection: "manual" },
      });
      if (!saved) throw targetError("PLUGIN_TARGET_STALE", "该采集已被其他操作更新，请刷新后重试");
      const target = await issueOperation(candidate, saved);
      return {
        status: "auto_targeted",
        capture: serializeCapture(saved),
        connectionId: number(context.connection?.connectionId ?? context.connection?.connection_id),
        candidates: [target],
        target,
      };
    },

    async validateSubmission({ captureContext, sheet, selectionToken, capturedAt, captureId, input }) {
      const context = await resolveContext({ captureContext }, { renewLease: true });
      if (!context.rollout?.enabled) {
        throw targetError("PLUGIN_CLIENT_OUTDATED", "插件账号目标尚未完成两台电脑升级验收");
      }
      const payload = verifyPluginAccountTargetToken(selectionToken, { secret: tokenSecret, now: () => now().getTime() });
      const normalizedCaptureId = normalizeCaptureId(captureId || payload.captureId);
      if (payload.v < 2 || payload.captureId !== normalizedCaptureId) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标未绑定持久化采集，请重新匹配");
      }
      const loaded = await loadAuthorizedCapture({
        input: { captureContext, captureId: normalizedCaptureId },
        allowStates: ["auto_targeted", "uploading"],
      });
      const capture = loaded.capture;
      const normalizedCapturedAt = normalizeCapturedAt(capturedAt || payload.capturedAt);
      const sheetId = Number(sheet?.id);
      const revision = Number(sheet?.revision);
      if (
        payload.accountId !== number(read(capture, "account_id")) ||
        payload.connectionId !== number(read(capture, "connection_id")) ||
        payload.sheetId !== sheetId ||
        payload.revision !== revision ||
        payload.capturedAt !== normalizedCapturedAt.toISOString() ||
        payload.capturedAt !== normalizeCapturedAt(read(capture, "captured_at")).toISOString() ||
        sheetId !== number(read(capture, "selected_sheet_id")) ||
        revision !== Number(read(capture, "selected_revision"))
      ) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      const candidates = await queryAvailableCandidates(payload.accountId, normalizedCapturedAt);
      const candidate = candidates.find((item) =>
        item.sheetId === payload.sheetId && item.revision === payload.revision && item.matchBasis === payload.matchBasis
      ) || await queryExactCandidate({
        accountId: payload.accountId,
        capturedAt: normalizedCapturedAt,
        sheetId: payload.sheetId,
        manualOverride: Boolean(read(capture, "manual_override")),
      });
      if (!candidate || candidate.revision !== payload.revision || candidate.matchBasis !== payload.matchBasis) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      assertPageSessionForCandidate(input?.sourceMetadata?.pageSession, candidate, {
        required: context.connection?.primaryBinding === false,
      });
      const submission = inputVersioningService.normalizeSubmission({ ...input, sheetType: "live", sourceType: "plugin_auto" });
      if (submission.payloadHash !== text(read(capture, "payload_hash"))) {
        throw targetError("PLUGIN_CAPTURE_INVALID", "上传内容与已保留的采集证据不一致");
      }
      if (input && typeof input === "object") {
        input.prePersistedRootInputId = number(read(capture, "root_input_version_id"));
      }
      const uploading = await captureContextRepository.transition({
        contextId: capture.id,
        fromStates: ["auto_targeted", "uploading"],
        toState: "uploading",
        selectedSheetId: candidate.sheetId,
        selectedRevision: candidate.revision,
        matchBasis: candidate.matchBasis,
        submissionKey: text(read(capture, "submission_key")),
        manualOverride: Boolean(read(capture, "manual_override")),
        operatorDeviceId: read(capture, "operator_device_id") || null,
        reasonCode: read(capture, "reason_code") || null,
        reasonNote: read(capture, "reason_note") || null,
        selectedAt: read(capture, "selected_at") || null,
        details: { submission: "validated" },
      });
      return { candidate, context, capture: uploading || capture, selectionMode: "account_target_v1" };
    },

    async recordSubmissionResult({ captureContext, captureId, result }) {
      if (!captureId) return null;
      const { capture } = await loadAuthorizedCapture({
        input: { captureContext, captureId },
        allowStates: ["uploading", "auto_targeted"],
      });
      const uploaded = Boolean(result?.accepted);
      return captureContextRepository.transition({
        contextId: capture.id,
        fromStates: ["uploading", "auto_targeted"],
        toState: uploaded ? "uploaded" : "manual_pending",
        selectedSheetId: read(capture, "selected_sheet_id"),
        selectedRevision: read(capture, "selected_revision"),
        matchBasis: read(capture, "match_basis"),
        submissionKey: read(capture, "submission_key"),
        manualOverride: Boolean(read(capture, "manual_override")),
        operatorDeviceId: read(capture, "operator_device_id") || null,
        reasonCode: uploaded ? "PLUGIN_CAPTURE_UPLOADED" : result?.code || "PLUGIN_TARGET_MANUAL_REQUIRED",
        selectedAt: read(capture, "selected_at") || null,
        details: uploaded ? { inputVersionId: result.inputVersionId || null } : { submissionStatus: result?.status || null },
      });
    },

    async markSmoke({ captureContext, selectionToken }) {
      const payload = verifyPluginAccountTargetToken(selectionToken, { secret: tokenSecret, now: () => now().getTime() });
      if (payload.v < 2 || !payload.captureId) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标未绑定持久化采集，请重新匹配");
      }
      const { context, capture } = await loadAuthorizedCapture({
        input: { captureContext, captureId: payload.captureId },
        allowStates: ["uploaded"],
      });
      if (payload.accountId !== number(read(capture, "account_id")) ||
        payload.connectionId !== number(read(capture, "connection_id"))) {
        throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化，请重新匹配");
      }
      const saved = await browserSessionContainerService.markAccountTargetSmoke({
        connectionId: number(context.connection?.connectionId ?? context.connection?.connection_id),
        deviceId: context.device.id,
      });
      return { connection: saved, recordedAt: now().toISOString(), capture: serializeCapture(capture) };
    },
  };
}

module.exports = {
  captureOperationSubmissionKey,
  captureRootSubmissionKey,
  createPluginAccountTargetService,
  serializeCapture,
};
