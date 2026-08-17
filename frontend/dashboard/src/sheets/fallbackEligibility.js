const INPUT_REMEDIATION_STATUSES = new Set([
  "pending",
  "processing",
  "failed",
  "needs_review",
]);

export function fallbackEligibility({ sheet, review } = {}) {
  if (!sheet || review?.readOnlyReason || sheet.isScheduleOrphaned) {
    return { eligible: false, reason: "read_only" };
  }

  const pendingCandidate = (review?.inputVersions || []).some(
    (candidate) => candidate.status === "pending"
  );
  const completionBlocked = Boolean(review?.completionBlockers?.length);
  const needsInputRemediation = INPUT_REMEDIATION_STATUSES.has(sheet.status);

  return {
    eligible: needsInputRemediation || pendingCandidate || completionBlocked,
    reason: needsInputRemediation
      ? "input_incomplete"
      : pendingCandidate
        ? "candidate_pending"
        : completionBlocked
          ? "completion_blocked"
          : "complete",
  };
}
