(function (root, factory) {
  const contract = factory();
  if (typeof module === "object" && module.exports) module.exports = contract;
  else root.CompetitorProfileUrl = contract;
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";
  const MAX_PROFILE_UID_LENGTH = 1024;

  // Persist only final profiles, never login bridges or their parameters.
  const navigationKeys = new Set(["enter_from", "scene", "author_type", "previous_page_name",
    "previous_page_type", "search_id", "search_source", "query", "log_id", "module_name",
    "filter", "rule_link", "im_status", "im_hover_text", "author_level", "btm_ppre", "btm_pre", "btm_show_id",
    "__jarvis_terminal_session", "__jarvis_container_id"]);

  function parseProfileUrl(value, navigation) {
    if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.hostname !== "buyin.jinritemai.com"
        || url.port || url.username || url.password || url.hash
        || !/^\/dashboard\/servicehall\/daren-profile\/?$/.test(url.pathname)) return null;
      const keys = [...url.searchParams.keys()];
      if (url.searchParams.getAll("uid").length !== 1
        || keys.some(key => key !== "uid" && !(navigation && navigationKeys.has(key)))) return null;
      const uid = url.searchParams.get("uid");
      // Buyin page access IDs are opaque and can exceed public account ID lengths.
      if (!uid || uid.length > MAX_PROFILE_UID_LENGTH || !/^[A-Za-z0-9_-]+$/.test(uid)) return null;
      return { uid, profileUrl: `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(uid)}` };
    } catch (_) {
      return null;
    }
  }

  function parsePersistentProfileUrl(value) { return parseProfileUrl(value, false); }
  function parseNavigationProfileUrl(value) { return parseProfileUrl(value, true); }

  // The entry is used transiently for login handoff; only the resulting profile is persisted.
  function parseProfileEntryUrl(value) {
    const direct = parseNavigationProfileUrl(value);
    if (direct) return direct;
    if (typeof value !== "string" || value.length > 8192 || /[\u0000-\u0020\\]/.test(value)) return null;
    try {
      const entry = new URL(value);
      if (entry.protocol !== "https:" || entry.hostname !== "buyin.jinritemai.com"
        || entry.port || entry.username || entry.password || entry.hash
        || entry.pathname !== "/index/xdLogin/"
        || entry.searchParams.getAll("target_url").length !== 1) return null;
      const target = entry.searchParams.get("target_url");
      if (!target || /[\u0000-\u0020\\]/.test(target)) return null;
      return parseNavigationProfileUrl(new URL(target, entry.origin).href);
    } catch (_) { return null; }
  }

  return Object.freeze({ MAX_PROFILE_UID_LENGTH, parsePersistentProfileUrl, parseNavigationProfileUrl, parseProfileEntryUrl });
});
