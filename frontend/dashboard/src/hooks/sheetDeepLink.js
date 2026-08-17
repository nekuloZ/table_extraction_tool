import { shanghaiDate } from "@/lib/date";

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function sheetDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const date = params.get("date");
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : shanghaiDate(),
    sheetId: positiveInteger(params.get("sheetId")),
    candidateId: positiveInteger(params.get("candidateId")),
  };
}
