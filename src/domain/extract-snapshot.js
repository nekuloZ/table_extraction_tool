const { scaleWanToBase } = require("../../data-processing");
const { METRIC_DEFINITIONS } = require("./metric-definitions");
const {
  parseDurationSeconds,
} = require("./qianchuan-sheet-metrics");
const {
  extractModuleStructures,
} = require("./extract-module-structures");

function normalizeText(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/[（]/g, "(")
    .replace(/[）]/g, ")");
}

function getBox(detection) {
  const points = Array.isArray(detection.Polygon) ? detection.Polygon : [];
  const xs = points.map((point) => Number(point.X));
  const ys = points.map((point) => Number(point.Y));
  const left = xs.length ? Math.min(...xs) : 0;
  const right = xs.length ? Math.max(...xs) : left;
  const top = ys.length ? Math.min(...ys) : 0;
  const bottom = ys.length ? Math.max(...ys) : top;

  return {
    left,
    right,
    top,
    bottom,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
    width: right - left,
    height: bottom - top,
  };
}

function parseMetricValue(raw, kind) {
  const original = String(raw || "").trim();
  if (!original || /^[—-]+$/.test(original)) return null;

  if (kind === "duration") {
    const value = parseDurationSeconds(original);
    return value === null ? null : { value, raw: original, kind };
  }

  const normalized = original
    .replace(/[￥¥,，\s]/g, "")
    .replace(/元$/, "")
    .replace(/%$/, "");
  const match = normalized.match(/^(-?\d+(?:\.\d+)?)(万)?$/);
  if (!match) return null;

  const numericText = match[2] ? scaleWanToBase(match[1]) : match[1];
  const value = Number(numericText);
  if (!Number.isFinite(value)) return null;

  return {
    value,
    raw: original,
    kind,
  };
}

function isInModule(box, module, width, height) {
  if (module === "core") {
    return box.centerX < width * 0.8 && box.centerY < height * 0.28;
  }
  if (module === "realtime") {
    return box.centerX >= width * 0.78 && box.centerY < height * 0.58;
  }
  return true;
}

function projectTextRange(detection, normalizedText, start, length, text) {
  const sourceBox = getBox(detection);
  const unitWidth = sourceBox.width / normalizedText.length;
  const left = sourceBox.left + start * unitWidth;
  const right = left + length * unitWidth;

  return {
    ...detection,
    DetectedText: text,
    Polygon: [
      { X: left, Y: sourceBox.top },
      { X: right, Y: sourceBox.top },
      { X: right, Y: sourceBox.bottom },
      { X: left, Y: sourceBox.bottom },
    ],
    SourceDetection: detection,
  };
}

function projectDetection(detection, normalizedText, normalizedAlias) {
  const start = normalizedText.indexOf(normalizedAlias);
  if (start < 0 || normalizedText === normalizedAlias) return detection;

  return projectTextRange(
    detection,
    normalizedText,
    start,
    normalizedAlias.length,
    normalizedAlias
  );
}

function getSourceDetection(detection) {
  return detection?.SourceDetection || detection;
}

function findLabel(detections, definition, usedDetections, usedLabels) {
  const aliases = [...new Set(definition.aliases.map(normalizeText))].sort(
    (a, b) => b.length - a.length
  );

  for (const detection of detections) {
    const source = getSourceDetection(detection);
    if (usedDetections?.has(source)) continue;

    const normalizedText = normalizeText(detection.DetectedText);
    const alias = aliases.find((candidate) =>
      normalizedText.includes(candidate)
    );
    if (!alias) continue;

    const existingAlias = usedLabels?.get(source);
    if (existingAlias && existingAlias.includes(alias)) continue;

    return projectDetection(detection, normalizedText, alias);
  }

  return null;
}

function findInlineValue(labelDetection, definition) {
  const sourceDetection = getSourceDetection(labelDetection);
  if (!sourceDetection || sourceDetection === labelDetection) return null;

  const normalizedText = normalizeText(sourceDetection.DetectedText);
  const normalizedAlias = normalizeText(labelDetection.DetectedText);
  const aliasStart = normalizedText.indexOf(normalizedAlias);
  if (aliasStart < 0) return null;

  const suffixStart = aliasStart + normalizedAlias.length;
  const suffix = normalizedText.slice(suffixStart);
  const skippedPrefix = suffix.match(/^[^\d￥¥+-]{0,4}/)?.[0] || "";
  const valueStartInSuffix = skippedPrefix.length;
  const valueText = suffix.slice(valueStartInSuffix);
  // Keep the entire duration token (e.g. 1分11秒), not just its first number.
  const valueMatch = valueText.match(definition.kind === "duration"
    ? /^[\d.小时分钟秒]+/
    : /^[￥¥]?[+-]?\d[\d,，]*(?:\.\d+)?万?%?/);
  if (!valueMatch) return null;

  const raw = valueMatch[0];
  if (definition.kind === "duration" && /^[%元万:：a-zA-Z]/.test(valueText.slice(raw.length))) return null;
  const parsed = parseMetricValue(raw, definition.kind);
  if (!parsed) return null;

  const valueStart = suffixStart + valueStartInSuffix;
  const detection = projectTextRange(
    sourceDetection,
    normalizedText,
    valueStart,
    raw.length,
    raw
  );
  delete detection.SourceDetection;
  const box = getBox(detection);
  const labelBox = getBox(labelDetection);
  return {
    detection,
    parsed,
    box,
    score: Math.max(0, box.left - labelBox.left),
  };
}

function findValue(detections, labelDetection, definition, usedDetections) {
  const inlineValue = findInlineValue(labelDetection, definition);
  if (inlineValue) return inlineValue;

  const labelBox = getBox(labelDetection);
  const sourceDetection = getSourceDetection(labelDetection);
  const candidates = [];

  for (const detection of detections) {
    if (detection === sourceDetection) continue;
    if (usedDetections?.has(getSourceDetection(detection))) continue;

    const parsed = parseMetricValue(detection.DetectedText, definition.kind);
    if (!parsed) continue;

    const box = getBox(detection);
    const verticalGap = box.top - labelBox.bottom;
    const allowedOverlap = Math.max(8, labelBox.height * 0.35);
    if (
      box.centerY <= labelBox.centerY ||
      verticalGap < -allowedOverlap ||
      verticalGap > 65
    ) {
      continue;
    }

    const horizontalDistance = Math.abs(box.left - labelBox.left);
    const maxHorizontalDistance = Math.max(labelBox.width * 0.8, 90);
    if (horizontalDistance > maxHorizontalDistance) continue;

    candidates.push({
      detection,
      parsed,
      box,
      score: verticalGap * 4 + horizontalDistance,
    });
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates[0] || null;
}

function classifyModule(box, width, height) {
  if (box.centerX < width * 0.8 && box.centerY < height * 0.28) return "core";
  if (box.centerX >= width * 0.78 && box.centerY < height * 0.58) {
    return "realtime";
  }
  if (box.centerX < width * 0.8 && box.centerY < height * 0.64) return "trend";
  if (box.centerX < width * 0.8 && box.centerY < height * 0.9) return "channels";
  if (box.centerY >= height * 0.9) return "products";
  return "other";
}

function extractSnapshot({
  detections = [],
  width,
  height,
  definitions = METRIC_DEFINITIONS,
}) {
  const metrics = {};
  const usedDetections = new Set();
  const usedLabels = new Map();

  for (const definition of definitions) {
    const labelDetection = findLabel(
      detections,
      definition,
      usedDetections,
      usedLabels
    );
    if (!labelDetection) continue;
    const valueMatch = findValue(
      detections,
      labelDetection,
      definition,
      usedDetections
    );
    if (!valueMatch) continue;

    metrics[definition.key] = {
      label: definition.label,
      value: valueMatch.parsed.value,
      raw: valueMatch.parsed.raw,
      kind: definition.kind,
      confidence: Number(valueMatch.detection.Confidence) || null,
      labelBox: getBox(labelDetection),
      valueBox: valueMatch.box,
    };

    usedDetections.add(getSourceDetection(valueMatch.detection));
    usedLabels.set(
      getSourceDetection(labelDetection),
      normalizeText(labelDetection.DetectedText)
    );
  }

  const modules = {
    core: { texts: [] },
    realtime: { texts: [] },
    trend: { texts: [] },
    channels: { texts: [] },
    products: { texts: [] },
    other: { texts: [] },
  };

  for (const detection of detections) {
    const text = String(detection.DetectedText || "").trim();
    if (!text) continue;
    const moduleName = classifyModule(getBox(detection), width, height);
    modules[moduleName].texts.push(text);
  }

  const structures = extractModuleStructures({
    detections,
    width,
    height,
    getBox,
    normalizeText,
  });
  modules.channels.table = structures.channels;
  modules.products.card = structures.products;
  modules.trend.summary = structures.trend;

  return {
    metrics,
    modules,
  };
}

module.exports = {
  extractSnapshot,
  getBox,
  normalizeText,
  parseMetricValue,
  projectDetection,
};
