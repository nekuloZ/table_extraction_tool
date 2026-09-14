const { parsePersistentProfileUrl } = require("../../extensions/qianchuan-material-capture/competitor-profile-url");

function invalid(code) {
  const error = new Error("同行主页确认资料不正确，请重新定位确认");
  error.code = code;
  error.status = 409;
  error.expose = true;
  return error;
}

function text(value, max) {
  if (typeof value !== "string") return "";
  const result = value.trim();
  return result.length <= max && !/[\u0000-\u001f\u007f]/.test(result) ? result : "";
}

// Input must come from a server-held, authorized, unexpired locating result.
// This validates its shape, not its authenticity. URL uid is an access identity,
// never a replacement for the stable target ID or the stored profile key.
function normalizeConfirmedProfile(value) {
  const input = value && typeof value === "object" ? value : {};
  const page = parsePersistentProfileUrl(input.profileUrl);
  if (!page) throw invalid("INVALID_CONFIRMED_PROFILE_URL");
  if (typeof input.pageUid !== "string" || input.pageUid !== page.uid) {
    throw invalid("CONFIRMED_PROFILE_PAGE_MISMATCH");
  }
  const name = text(input.name, 120);
  if (!name) throw invalid("INVALID_CONFIRMED_PROFILE_NAME");
  const canonicalPlatformUid = text(input.canonicalPlatformUid, 120);
  if (!canonicalPlatformUid || !["creator", "enterprise"].includes(input.targetKind)) {
    throw invalid("CONFIRMED_PROFILE_IDENTITY_MISSING");
  }
  const douyinAccountId = text(input.douyinAccountId, 120);
  // Missing/broken avatar is optional. Never persist data:, javascript: or
  // credential-bearing URLs; do not turn a missing image into a failed target.
  let avatar = "";
  if (typeof input.avatar === "string" && input.avatar.length <= 2048) {
    try {
      const url = new URL(input.avatar);
      if (url.protocol === "https:" && !url.username && !url.password && !url.hash) avatar = url.href;
    } catch (_) {}
  }
  return { name, targetKind: input.targetKind, canonicalPlatformUid, douyinAccountId, pageUid: page.uid, profileUrl: page.profileUrl, avatar };
}

function resolveTargetProfileConfirmation(target, lookup) {
  if (!target || target.deleted_at) throw invalid("PROFILE_TARGET_UNAVAILABLE");
  if (!lookup || lookup.status !== "succeeded" || lookup.result_valid !== true) {
    throw invalid("PROFILE_CONFIRMATION_EXPIRED");
  }
  if (String(lookup.watch_target_id) !== String(target.id)
    || String(lookup.collection_session_id) !== String(target.collection_session_id)) {
    throw invalid("PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
  }
  const profile = normalizeConfirmedProfile(lookup.confirmed_profile);
  if (profile.targetKind !== target.target_kind || profile.canonicalPlatformUid !== target.canonical_platform_uid) {
    throw invalid("PROFILE_CONFIRMATION_IDENTITY_MISMATCH");
  }
  return profile;
}

// The expectation is server-held, never taken from the completion request.
function normalizeLookupProfileConfirmation(lookup, value) {
  const expected = lookup.expected_profile_identity;
  if (!expected) {
    if (value != null) throw invalid("UNEXPECTED_PROFILE_CONFIRMATION");
    return null;
  }
  if (!value) throw invalid("PROFILE_CONFIRMATION_REQUIRED");
  const profile = normalizeConfirmedProfile(value);
  if (profile.targetKind !== expected.targetKind || profile.canonicalPlatformUid !== expected.canonicalPlatformUid) {
    throw invalid("PROFILE_CONFIRMATION_IDENTITY_MISMATCH");
  }
  return profile;
}

module.exports = { normalizeConfirmedProfile, resolveTargetProfileConfirmation, normalizeLookupProfileConfirmation };
