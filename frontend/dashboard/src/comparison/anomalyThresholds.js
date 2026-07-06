export const DATA_COMPARISON_ANOMALY_THRESHOLDS = {
  // 2026-06-01..2026-07-06: live returnRate p95 ~= 18.41%, p99 ~= 24.91%.
  // 20% catches the top tail while avoiding normal high-refund noise.
  refundRateHigh: 20,
};

export const ANOMALY_CELL_CLASS_NAME =
  "font-bold text-red-700 underline decoration-red-400 decoration-2 underline-offset-2";
