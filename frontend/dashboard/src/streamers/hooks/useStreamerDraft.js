import { useEffect, useRef, useState } from "react";
function valuesFromStreamer(streamer) {
  return {
    name: streamer.name || "",
    productIds: [...new Set((streamer.productIds || []).map(Number))],
    notes: streamer.notes || "",
    stage: streamer.id ? "" : streamer.stage || "",
    startDate: streamer.id ? "" : streamer.startDate || "",
  };
}
function draftFingerprint({ name, productIds, stage, startDate, notes }) {
  return JSON.stringify({ name: String(name || ""),
    productIds: [...productIds].map(Number).sort((a,b) => a-b),
    stage: String(stage || ""), startDate: String(startDate || ""), notes: String(notes || "") });
}
function snapshot(streamer) {
  return { id: streamer.id, revision: streamer.revision, values: valuesFromStreamer(streamer) };
}
function dirty(model) {
  return draftFingerprint(model.values) !== draftFingerprint(model.base.values);
}

export function useStreamerDraft(streamer) {
  const incoming = snapshot(streamer);
  const [model, setModel] = useState(() => ({ base: incoming, values: incoming.values }));
  const current = useRef(model);
  const commit = (next) => { current.current = next; setModel(next); };
  const incomingKey = JSON.stringify(incoming);
  const isDirty = dirty(model);
  useEffect(() => {
    const previous = current.current;
    if (String(previous.base.id) !== String(incoming.id) ||
        (!dirty(previous) && JSON.stringify(previous.base) !== incomingKey)) {
      commit({ base: incoming, values: incoming.values });
    }
  }, [incomingKey, model.base.revision, isDirty]);

  const change = (field) => (value) => {
    const previous = current.current;
    commit({ ...previous, values: { ...previous.values,
      [field]: typeof value === "function" ? value(previous.values[field]) : value } });
  };
  const payload = () => {
    const { name, productIds, notes, stage, startDate } = current.current.values;
    return current.current.base.id
      ? { expectedRevision: current.current.base.revision, name, productIds, notes }
      : { name, productIds, notes, stage, startDate };
  };
  const resetDraft = () => commit({ base: incoming, values: incoming.values });
  // Only a reviewed version may become the new baseline; keep the chosen draft.
  const rebaseReviewedVersion = (revision) => {
    if (String(revision) !== String(incoming.revision) ||
        String(current.current.base.id) !== String(incoming.id)) return null;
    commit({ base: incoming, values: current.current.values });
    return payload();
  };
  const markSaved = (saved, submitted) => {
    if (!saved || String(saved.id) !== String(current.current.base.id)) return false;
    const base = snapshot(saved);
    const submittedKey = draftFingerprint(submitted);
    const unchanged = draftFingerprint(current.current.values) === submittedKey;
    const values = { ...base.values };
    // Preserve only fields edited after submission; keep server-normalized values elsewhere.
    for (const [field, value] of Object.entries(current.current.values)) {
      if (draftFingerprint({ ...submitted, [field]: value }) !== submittedKey) values[field] = value;
    }
    commit({ base, values });
    return unchanged;
  };
  return {
    ...model.values, setName: change("name"), setProductIds: change("productIds"),
    setStage: change("stage"), setStartDate: change("startDate"), setNotes: change("notes"),
    payload, resetDraft, markSaved, rebaseReviewedVersion,
    isDirty,
    hasNewerVersion: String(model.base.id) === String(incoming.id) &&
      String(model.base.revision) !== String(incoming.revision),
    toggleProduct: (productId) => change("productIds")((ids) => ids.includes(Number(productId))
      ? ids.filter((id) => id !== Number(productId)) : [...ids, Number(productId)]),
  };
}
