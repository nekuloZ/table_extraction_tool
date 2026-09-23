function stringValue(value) {
  return String(value ?? "").trim();
}

export function apiErrorCode(error) {
  return stringValue(error?.code || error?.data?.code);
}

export function apiErrorDetails(error) {
  return error?.details || error?.data?.details || {};
}

export function scheduleRecovery(error) {
  const code = apiErrorCode(error);
  const details = apiErrorDetails(error);

  switch (code) {
    case "SCHEDULE_PRODUCT_CONFLICT":
      return {code, details, mode: "warning", action: "refresh",
        message: "主播归属品或录用状态已变化。草稿已保留，请刷新并核对主播与直播间的品。"};
    case "SCHEDULE_ELIGIBILITY_BUSY":
      return {code, details, mode: "warning", action: "manual_retry",
        message: "排班配置正在更新。草稿已保留，请稍后手动重试。"};
    case "REVISION_CONFLICT":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "排班已被其他人更新。当前草稿已保留，请刷新后核对并再次保存。",
      };
    case "SCHEDULE_LOCKED":
      return {
        code,
        details,
        mode: "warning",
        action: "manual_review",
        message: "该场次已开播，不能再改排班；请在直播数据单核对实际时间。",
      };
    case "SCHEDULE_CANCELLATION_HAS_ACTUAL":
      return {
        code,
        details,
        mode: "warning",
        action: "manual_review",
        message: "该场次状态已变化；请刷新后确认是否已冻结为未开播。",
      };
    case "SCHEDULE_CANCEL_ONLY_LOCKED":
      return {
        code,
        details,
        mode: "warning",
        action: "manual_review",
        message: "未开播的排班请使用普通删除。",
      };
    case "SCHEDULE_CANCELLED":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "该排班已取消，请刷新查看最新排班。",
      };
    case "SCHEDULE_OVERLAP":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "该直播间已有重叠排班。当前草稿已保留，已刷新时间线供你调整。",
      };
    case "AMBIGUOUS_IDENTITY":
      return {
        code,
        details,
        mode: "warning",
        action: "identity_review",
        message: "主播身份待人工确认。当前草稿已保留，请先在主播管理核对候选档案后再保存。",
      };
    case "PROJECTION_UNAVAILABLE":
      return {
        code,
        details,
        mode: "warning",
        action: "manual_retry",
        message: "排班已保存，但数据单同步暂不可用。请稍后手动重试。",
      };
    case "LARK_NOT_CONFIGURED":
      return {
        code,
        details,
        mode: "error",
        action: "manual_review",
        message: "飞书发送能力未配置。请核对直播间群和机器人配置后手动重试。",
      };
    case "SCHEDULE_NOT_READY":
      return {
        code,
        details,
        mode: "warning",
        action: "readiness",
        message: "排班仍有待处理项，未创建发送记录。请按核验结果补齐后再发送。",
      };
    case "SCHEDULE_CHANGED":
    case "ROOM_CHANGED":
      return {
        code,
        details,
        mode: "warning",
        action: "readiness",
        message: "排班或直播间配置已变化。请重新核验最新版本后再发送。",
      };
    case "ACCOUNT_IN_USE":
      return {
        code,
        details,
        mode: "warning",
        action: "manual_review",
        message: "该账号仍被未来排班引用，不能直接移除。请先调整关联班次，或保留账号。",
      };
    case "PROJECTION_RETRY_IN_PROGRESS":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "数据单同步正在处理。请刷新后确认最新状态。",
      };
    case "PROJECTION_RETRY_STALE":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "数据单同步版本已变化。请刷新后确认最新状态再重试。",
      };
    case "PROJECTION_NOT_RETRYABLE":
      return {
        code,
        details,
        mode: "warning",
        action: "refresh",
        message: "该数据单同步已完成或状态已变化。请刷新后确认。",
      };
    default:
      return {
        code: code || "UNKNOWN",
        details,
        mode: "error",
        action: "refresh",
        message:
          Number(error?.status) >= 500
            ? "服务暂时不可用。当前草稿已保留，请刷新确认后再重试。"
            : "操作未完成。当前输入已保留，请核对后再试。",
      };
  }
}

export function streamerRecovery(error) {
  const code = apiErrorCode(error);
  const details = apiErrorDetails(error);

  if (code === "REVISION_CONFLICT") {
    return {
      code,
      details,
      mode: "warning",
      action: "refresh",
      message: "主播档案已被其他人更新。当前编辑内容已保留，请刷新后核对并再次保存。",
    };
  }
  if (code === "STREAMER_IN_USE") {
    return {
      code,
      details,
      mode: "warning",
      action: "manual_review",
      message: "该主播仍被历史或未来排班引用，不能删除；请改为归档并保留关联。",
    };
  }
  if (code === "STREAMER_NAME_CONFLICT") {
    const name = String(details.name || "该名称").trim();
    const ownerName = String(details.ownerName || "另一主播").trim();
    return {
      code,
      details,
      mode: "warning",
      action: "manual_review",
      message: `名称“${name}”已被“${ownerName}”或其历史别名占用，请先处理重名后再保存。`,
    };
  }
  return scheduleRecovery(error);
}

export function projectionRecovery(task) {
  const code = stringValue(task?.code);
  const label = task?.projectionType === "qianchuan" ? "千川数据单" : "直播数据单";

  if (
    code === "PROJECTION_BLOCKED" &&
    stringValue(task?.lastErrorCode) === "SHEET_PROJECTION_FACTUAL_CONFLICT"
  ) {
    return {
      code,
      label,
      mode: "warning",
      retryable: true,
      actionLabel: "按最新排班重新投影",
      pendingLabel: "重新投影中…",
      message: `${label}已保留已有实际数据，其他排班可继续同步。可按最新排班重新投影。`,
    };
  }
  if (code === "PROJECTION_PENDING") {
    return {
      code,
      label,
      mode: "warning",
      retryable: true,
      message: `${label}同步待处理。排班已保存，可在确认后手动重试。`,
    };
  }
  if (code === "PROJECTION_RETRYING") {
    return {
      code,
      label,
      mode: "info",
      retryable: false,
      message: `${label}正在同步，请稍后刷新确认。`,
    };
  }
  if (code === "PROJECTION_FAILED") {
    return {
      code,
      label,
      mode: "error",
      retryable: true,
      message: `${label}同步失败。排班已保留，请人工核对后手动重试。`,
    };
  }
  return null;
}

export function shareOutcomeRecovery(result, verb = "发送") {
  const deliveries = Array.isArray(result?.deliveries) ? result.deliveries : [];
  const sentCount = Number(result?.sentCount ?? result?.revokedCount ?? 0);
  const failedCount = Number(result?.failedCount ?? 0);
  const outcome = stringValue(result?.outcome) ||
    (failedCount > 0 ? (sentCount > 0 ? "partial" : "failed") : "sent");

  if (outcome === "partial") {
    return {
      mode: "partial",
      message: `${verb}完成一部分：${sentCount} 条成功，${failedCount} 条未完成。请核对配置后手动重试未完成目标。`,
      deliveries,
    };
  }
  if (outcome === "failed") {
    return {
      mode: "error",
      message: `${verb}未完成。请核对配置后手动重试。`,
      deliveries,
    };
  }
  return {
    mode: "success",
    message: `${verb}完成${sentCount ? `，共 ${sentCount} 条。` : "。"}`,
    deliveries,
  };
}
