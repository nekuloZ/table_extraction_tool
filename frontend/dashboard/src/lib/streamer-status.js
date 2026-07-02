export const STREAMER_STATUS_OPTIONS = [
  { value: "trialing", label: "试播" },
  { value: "full_time", label: "全职" },
  { value: "part_time", label: "兼职" },
  { value: "trial_converted_full_time", label: "试播后转全职" },
  { value: "trial_converted_part_time", label: "试播后转兼职" },
  { value: "trial_abandoned", label: "试播后放弃" },
];

const STATUS_TONES = {
  trialing: "bg-amber-50 text-amber-800 border-amber-200",
  full_time: "bg-blue-50 text-blue-800 border-blue-200",
  part_time: "bg-sky-50 text-sky-800 border-sky-200",
  trial_converted_full_time: "bg-emerald-50 text-emerald-800 border-emerald-200",
  trial_converted_part_time: "bg-teal-50 text-teal-800 border-teal-200",
  trial_abandoned: "bg-red-50 text-red-700 border-red-200",
};

export function streamerStatusLabel(value) {
  return (
    STREAMER_STATUS_OPTIONS.find((option) => option.value === value)?.label ||
    "全职"
  );
}

export function streamerStatusTone(value) {
  return STATUS_TONES[value] || STATUS_TONES.full_time;
}

export function isAbandonedStreamer(streamer) {
  return streamer?.cooperationStatus === "trial_abandoned";
}
