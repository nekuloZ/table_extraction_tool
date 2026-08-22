import { shanghaiDate } from "@/lib/date";
import { buildSheetContextSearch, parseSheetDomainContext } from "@/sheets/sheetDomainContext";

export function parseSheetDeepLink(search, fallbackDate) {
  return parseSheetDomainContext(search, fallbackDate);
}

export function replaceSheetDomainContext(context) {
  const url = new URL(window.location.href);
  const search = buildSheetContextSearch(url.search, context);
  const next = `${url.pathname}${search ? `?${search}` : ""}${url.hash}`;
  window.history.replaceState(null, "", next);
}

export function sheetDeepLink() {
  return parseSheetDeepLink(window.location.search, shanghaiDate());
}
