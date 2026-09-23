import { newOperationId, saveResultUncertain } from "../../schedule/accountProductPeriodModel.js";

function validReceipt(result, requestId) {
  return result?.operation?.operationId === requestId &&
    Number.isSafeInteger(result?.streamer?.id) && result.streamer.id > 0 &&
    Number.isSafeInteger(result?.operation?.resultRevision) && result.operation.resultRevision > 0 &&
    typeof result?.operation?.replayed === "boolean";
}

// Module-local recovery only. Adapters own fields, endpoint, target validation and current-state reading.
// normalize must include all command identity fields (including the target for existing streamers).
export function createStreamerCommandWriter({ normalize, send, readCurrent, messages, receiptMatches = () => true },
  { newId = newOperationId, onPending = () => {}, expectedEmployeeId, requestStore, beforeComplete } = {}) {
  let pending = null;
  let inFlight = null;
  const acceptsReceipt = (result, body) => validReceipt(result, body.requestId) && receiptMatches(result, body);
  const stored = requestStore?.read();
  if (stored) {
    try {
      const payload = normalize(stored.body);
      const { requestId } = stored.body;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
          JSON.stringify(stored.body) !== JSON.stringify({ ...payload, requestId }) ||
          (stored.receipt !== null && !acceptsReceipt(stored.receipt, stored.body))) throw new Error();
      pending = { key: JSON.stringify(payload), body: structuredClone({ ...payload, requestId }), receipt: stored.receipt,
        uncertain: true, persisted: true, receiptPersisted: Boolean(stored.receipt) };
    } catch { throw new Error(messages.invalidBackup); }
  }
  const snapshot = () => pending ? { requestId: pending.body.requestId, confirmed: Boolean(pending.receipt),
    persistent: Boolean(pending.persisted), body: structuredClone(pending.body) } : null;
  const publish = () => onPending(snapshot());
  const run = async values => {
    const payload = normalize(values);
    const key = JSON.stringify(payload);
    if (pending && pending.key !== key) throw new Error(messages.differentRequest);
    if (!pending) pending = { key, body: structuredClone({ ...payload, requestId: newId() }), receipt: null, uncertain: false };
    try {
      if (requestStore) {
        const record = requestStore.begin(structuredClone(pending.body));
        pending.persisted = true;
        if (!record.receipt) pending.receiptPersisted = false;
      }
    } finally { publish(); }
    if (!pending.receipt) {
      let response;
      const previouslyUncertain = pending.uncertain;
      // A later rejection cannot prove an earlier attempt did not commit.
      pending.uncertain = true;
      try {
        response = await send(structuredClone(pending.body),
          expectedEmployeeId === undefined ? undefined : { expectedEmployeeId });
      } catch (error) {
        if (!previouslyUncertain && !saveResultUncertain(error) && error.code !== "STREAMER_REQUEST_CONFLICT") {
          requestStore?.clear(pending.body.requestId);
          pending = null;
          publish();
        }
        throw error;
      }
      const result = response?.data;
      if (!acceptsReceipt(result, pending.body)) throw new Error(messages.invalidReceipt);
      pending.receipt = { streamer: { id: result.streamer.id }, operation: {
        operationId: result.operation.operationId, resultRevision: result.operation.resultRevision, replayed: result.operation.replayed,
      } };
    }
    try {
      if (requestStore && !pending.receiptPersisted) {
        requestStore.saveReceipt(pending.body.requestId, pending.receipt);
        pending.receiptPersisted = true;
      }
    } finally { publish(); }
    // A replay receipt is not current data. Read failures retain the confirmed request for GET-only retry.
    const current = await readCurrent(structuredClone(pending.receipt), structuredClone(pending.body));
    await beforeComplete?.();
    requestStore?.clear(pending.body.requestId);
    pending = null;
    publish();
    return current;
  };
  return {
    pending: snapshot,
    async submit(values) {
      if (inFlight) {
        if (JSON.stringify(normalize(values)) !== pending?.key) throw new Error(messages.differentRequest);
        return inFlight;
      }
      inFlight = run(values).finally(() => { inFlight = null; });
      return inFlight;
    },
  };
}
