import React from "react";
import { normalizeSummarySegments } from "./summaryLayout";

export default function SummaryBoard({
  title,
  description,
  context,
  overall,
  segments = [],
}) {
  const safeSegments = React.Children.toArray(
    normalizeSummarySegments(segments)
  );

  return (
    <section className="comparison-summary-board space-y-3" aria-label={title}>
      <header className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-base font-semibold text-ed-ink md:text-lg">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs text-ed-muted">{description}</p>
          ) : null}
        </div>
        {context ? (
          <p className="text-xs text-ed-muted">{context}</p>
        ) : null}
      </header>

      {overall}

      {safeSegments.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {safeSegments}
        </div>
      ) : null}
    </section>
  );
}
