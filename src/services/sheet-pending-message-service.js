const DOMAIN = {
  live: {
    label: "直播数据",
    path: "/live-data",
  },
  qianchuan: {
    label: "千川数据",
    path: "/qianchuan-data",
  },
};

const CANDIDATE_REASON_SUMMARY = {
  SHEET_INPUT_REVISION_CONFLICT: "数据已有新版本，需重新核对",
  SHEET_INPUT_SUBMISSION_CONFLICT: "同一提交键存在冲突，需人工确认",
  SHEET_INPUT_MANUAL_REVIEW_REQUIRED: "人工补录或核算等待确认",
  SHEET_INPUT_SCHEMA_UNSUPPORTED: "字段版本不受当前规则支持",
  SHEET_INPUT_COMPLETED_PROTECTED: "已完成数据受保护，需人工确认",
  SHEET_DOWNSTREAM_COMPLETED_CONFLICT: "已影响完成态下游数据，需人工确认",
  SHEET_INPUT_CURRENT_MANUAL_PROTECTED: "当前人工修正受保护，需人工确认",
  EVIDENCE_UNAVAILABLE: "证据暂不可读，需人工核对",
};

function text(value) {
  return String(value || "").trim();
}

function number(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function field(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function boundedLimit(value) {
  return Math.max(1, Math.min(Number(value) || 100, 100));
}

function detailHref({ sheetType, sheet, inputVersionId = null }) {
  const domain = DOMAIN[sheetType];
  const sheetId = number(sheet?.id);
  const businessDate = text(sheet?.businessDate || field(sheet, "business_date"));
  if (!domain || !sheetId || !/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
    return null;
  }
  const params = new URLSearchParams({
    date: businessDate,
    sheetId: String(sheetId),
  });
  if (number(inputVersionId)) params.set("candidateId", String(inputVersionId));
  return `${domain.path}?${params.toString()}`;
}

function summarizeBlockers(blockers = []) {
  const labels = blockers
    .map((item) => text(item?.label || item?.metricKey))
    .filter(Boolean);
  if (!labels.length) return "待核对后确认";
  const visible = labels.slice(0, 3).join("、");
  return labels.length > 3 ? `${visible} 等 ${labels.length} 项待补录` : `${visible} 待补录`;
}

function summarizeCandidateReason(reasonCode) {
  return CANDIDATE_REASON_SUMMARY[reasonCode] || "等待人工核对";
}

function candidateMessage({ input, sheet, sheetType }) {
  const domain = DOMAIN[sheetType];
  const inputVersionId = number(input?.id);
  if (!domain || !inputVersionId) return null;
  const href = detailHref({ sheetType, sheet, inputVersionId });
  if (!href) return null;
  const reasonCode = text(input?.review_reason_code || input?.reviewReasonCode) || null;
  return {
    id: `sheet-input:${sheetType}:${inputVersionId}`,
    kind: "input_candidate",
    sheetType,
    sheetId: number(sheet?.id),
    inputVersionId,
    title: `${domain.label} · ${text(sheet?.hostName || field(sheet, "host_name")) || "待归属场次"}`,
    message: summarizeCandidateReason(reasonCode),
    reasonCode,
    createdAt: input?.created_at || input?.createdAt || null,
    href,
  };
}

function confirmationMessage({ review, sheetType }) {
  const domain = DOMAIN[sheetType];
  const sheet = review?.sheet;
  if (!domain || !sheet || String(sheet.status || "") !== "needs_review") return null;
  const href = detailHref({ sheetType, sheet });
  if (!href) return null;
  return {
    id: `sheet-confirmation:${sheetType}:${sheet.id}`,
    kind: "sheet_confirmation",
    sheetType,
    sheetId: number(sheet.id),
    title: `${domain.label} · ${text(sheet.hostName) || "未命名场次"}待确认`,
    message: summarizeBlockers(review.completionBlockers),
    reasonCode: "SHEET_CONFIRMATION_REQUIRED",
    createdAt: sheet.updatedAt || sheet.updated_at || null,
    href,
  };
}

function createSheetPendingMessageService({
  inputVersionRepository,
  liveDataSheetRepository,
  qianchuanDataSheetRepository,
  liveDataSheetService,
  qianchuanDataSheetService,
}) {
  const domainServices = {
    live: liveDataSheetService,
    qianchuan: qianchuanDataSheetService,
  };
  const domainRepositories = {
    live: liveDataSheetRepository,
    qianchuan: qianchuanDataSheetRepository,
  };

  async function getCurrentReview(sheetType, sheetId, cache) {
    const id = number(sheetId);
    const service = domainServices[sheetType];
    if (!id || !service?.getReview) return null;
    const key = `${sheetType}:${id}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        service.getReview(id).catch((error) => {
          cache.delete(key);
          throw error;
        })
      );
    }
    return cache.get(key);
  }

  return {
    async list({ limit } = {}) {
      const itemLimit = boundedLimit(limit);
      const perDomainLimit = Math.min(itemLimit, 100);
      const reviewCache = new Map();
      const [pendingInputs, liveNeedingReview, qianchuanNeedingReview] =
        await Promise.all([
          inputVersionRepository?.listPendingAssignedInputs
            ? inputVersionRepository.listPendingAssignedInputs({ limit: itemLimit })
            : [],
          domainRepositories.live?.listNeedingReview
            ? domainRepositories.live.listNeedingReview({ limit: perDomainLimit })
            : [],
          domainRepositories.qianchuan?.listNeedingReview
            ? domainRepositories.qianchuan.listNeedingReview({ limit: perDomainLimit })
            : [],
        ]);

      const inputMessages = [];
      for (const input of pendingInputs || []) {
        const sheetType = text(input.sheet_type || input.sheetType);
        const sheetId = number(input.sheet_id ?? input.live_data_sheet_id ?? input.qianchuan_data_sheet_id);
        if (!DOMAIN[sheetType] || !sheetId) continue;
        const review = await getCurrentReview(sheetType, sheetId, reviewCache);
        if (!review || review.readOnlyReason) continue;
        const message = candidateMessage({ input, sheet: review.sheet, sheetType });
        if (message) inputMessages.push(message);
      }

      const confirmationMessages = [];
      for (const [sheetType, sheets] of [
        ["live", liveNeedingReview || []],
        ["qianchuan", qianchuanNeedingReview || []],
      ]) {
        for (const sheet of sheets) {
          const review = await getCurrentReview(sheetType, sheet?.id, reviewCache);
          if (!review || review.readOnlyReason) continue;
          const message = confirmationMessage({ review, sheetType });
          if (message) confirmationMessages.push(message);
        }
      }

      const messages = [...inputMessages, ...confirmationMessages]
        .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))
        .slice(0, itemLimit);
      return {
        messages,
        total: messages.length,
      };
    },
  };
}

module.exports = {
  createSheetPendingMessageService,
  detailHref,
  summarizeCandidateReason,
  summarizeBlockers,
};
