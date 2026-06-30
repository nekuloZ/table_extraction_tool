export default function CoverageText({ coverage, maxWidth = "14rem" }) {
  if (!coverage || coverage === "—") return "—";

  const summary =
    typeof coverage === "string" ? coverage : coverage.summary || "—";
  const detail =
    typeof coverage === "string"
      ? coverage
      : coverage.detail || coverage.summary || "—";

  return (
    <span
      className="inline-block truncate align-bottom"
      style={{ maxWidth }}
      title={detail}
    >
      {summary}
    </span>
  );
}
