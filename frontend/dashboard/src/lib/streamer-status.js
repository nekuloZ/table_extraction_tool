export const STREAMER_STATUS_OPTIONS = [
  { value: "trialing", label: "试播" },
  { value: "full_time", label: "全职" },
  { value: "part_time", label: "兼职" },
];

const LEGACY_STATUS_MAP = {
  trial_converted_full_time: "full_time",
  trial_converted_part_time: "part_time",
  trial_abandoned: "trialing",
};

const STATUS_TONES = {
  trialing: "bg-amber-50 text-amber-800 border-amber-200",
  full_time: "bg-blue-50 text-blue-800 border-blue-200",
  part_time: "bg-sky-50 text-sky-800 border-sky-200",
};

export function normalizeStreamerStatus(value) {
  const status = String(value || "").trim();
  if (STREAMER_STATUS_OPTIONS.some((option) => option.value === status)) {
    return status;
  }
  return LEGACY_STATUS_MAP[status] || "full_time";
}

export function streamerStatusLabel(value) {
  const normalizedValue = normalizeStreamerStatus(value);
  return (
    STREAMER_STATUS_OPTIONS.find((option) => option.value === normalizedValue)?.label ||
    "全职"
  );
}

export function streamerStatusTone(value) {
  return STATUS_TONES[normalizeStreamerStatus(value)] || STATUS_TONES.full_time;
}

export function isAbandonedStreamer(streamer) {
  return streamer?.cooperationStatus === "trial_abandoned";
}
