(function (root, factory) {
  const contract = factory();
  if (typeof module === "object" && module.exports) module.exports = contract;
  else root.CompetitorProfileUrl = contract;
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  // Persist only final profiles, never login bridges or their parameters.
  function parsePersistentProfileUrl(value) {
    if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.hostname !== "buyin.jinritemai.com"
        || url.port || url.username || url.password || url.hash
        || !/^\/dashboard\/servicehall\/daren-profile\/?$/.test(url.pathname)) return null;
      const keys = [...url.searchParams.keys()];
      if (keys.length !== 1 || keys[0] !== "uid") return null;
      const uid = url.searchParams.get("uid");
      // Buyin page access IDs are opaque and can exceed public account ID lengths.
      if (!uid || uid.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(uid)) return null;
      return { uid, profileUrl: `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(uid)}` };
    } catch (_) {
      return null;
    }
  }

  return Object.freeze({ parsePersistentProfileUrl });
});
