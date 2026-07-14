import {
  STREAMER_STATUS_OPTIONS,
  streamerStatusLabel,
  streamerStatusTone,
} from "@/lib/streamer-status";
import {
  isArchivedStreamer,
  isHiredStreamer,
  rosterStateLabel,
} from "@/streamers/lib/roster";

export function RosterStatePill({ streamer }) {
  const hired = isHiredStreamer(streamer);
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        hired ? "bg-ed-success-soft text-ed-success" : "bg-ed-surface-soft text-ed-muted"
      }`}
    >
      {rosterStateLabel(streamer)}
    </span>
  );
}

export function AttentionBadges({ reasons, compact = false }) {
  if (!reasons.length) {
    return compact ? (
      <span className="text-xs text-ed-muted">-</span>
    ) : (
      <span className="inline-flex rounded-full bg-ed-success-soft px-2 py-0.5 text-xs font-medium text-ed-success">
        无待处理
      </span>
    );
  }

  return (
    <div className={`flex flex-wrap gap-1 ${compact ? "max-w-40" : ""}`}>
      {reasons.map((reason) => (
        <span
          key={reason}
          className="inline-flex rounded-full bg-ed-warning-soft px-2 py-0.5 text-xs font-medium text-ed-warning"
        >
          {reason}
        </span>
      ))}
    </div>
  );
}

export function StatusBadge({ streamer, showRoster = true }) {
  const statusTone = streamerStatusTone(streamer.cooperationStatus);
  return (
    <>
      <span
        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone}`}
      >
        {streamerStatusLabel(streamer.cooperationStatus)}
      </span>
      {showRoster && isArchivedStreamer(streamer) ? (
        <span className="inline-flex rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
          已归档
        </span>
      ) : null}
    </>
  );
}

export function CooperationStatusSelect({
  value,
  onChange,
  label = "合作阶段",
  emptyLabel = "",
  disabled = false,
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs text-ed-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10 disabled:cursor-not-allowed disabled:bg-ed-surface-soft disabled:text-ed-muted"
      >
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
        {STREAMER_STATUS_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
