(function initCollectionRequestDiagnostics(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CollectionRequestDiagnostics = api;
})(typeof globalThis === 'object' ? globalThis : self, function () {
  const BUILD = 'claim-trace-v1';
  const STAGES = ['runner', 'plugin_client', 'native_host', 'http_client', 'bridge', 'dispatcher'];
  const TYPES = ['missing', 'null', 'array', 'string', 'boolean', 'number', 'object', 'undefined'];
  const STATES = ['missing', 'null', 'empty', 'true', 'false', 'present', 'invalid'];
  const FIELDS = ['pageProfileUrl', 'pageReady', 'pluginCapabilities', 'protocolVersion', 'pluginVersion'];
  const MAX_HOPS = 12;

  function field(input, key) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) return { type: 'missing', state: 'missing' };
    const value = input[key];
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    let state = value === null ? 'null' : value === '' ? 'empty'
      : value === true ? 'true' : value === false ? 'false' : 'present';
    const expected = { pageProfileUrl: 'string', pageReady: 'boolean', pluginCapabilities: 'array',
      protocolVersion: 'number', pluginVersion: 'string' }[key];
    if (type !== expected && value !== null) state = 'invalid';
    return { type: TYPES.includes(type) ? type : 'undefined', state };
  }

  function sanitize(trace) {
    const requestId = typeof trace?.requestId === 'string' && /^[a-f0-9]{32}$/.test(trace.requestId)
      ? trace.requestId : null;
    const hops = (Array.isArray(trace?.hops) ? trace.hops.slice(0, MAX_HOPS) : []).flatMap(hop => {
      if (!STAGES.includes(hop?.stage)) return [];
      const fields = {};
      for (const key of FIELDS) {
        const value = hop.fields?.[key];
        fields[key] = { type: TYPES.includes(value?.type) ? value.type : 'missing',
          state: STATES.includes(value?.state) ? value.state : 'missing' };
      }
      return [{ stage: hop.stage, build: hop.build === BUILD ? BUILD : 'unknown', fields,
        pluginVersion: typeof hop.pluginVersion === 'string' && /^\d{1,4}(\.\d{1,4}){1,3}$/.test(hop.pluginVersion)
          ? hop.pluginVersion : null }];
    });
    return { requestId, hops };
  }

  function observe(input, stage, previous = input?.collectionDiagnostics) {
    if (!STAGES.includes(stage)) throw new Error('Unknown collection diagnostic stage');
    const trace = sanitize(previous);
    const fields = Object.fromEntries(FIELDS.map(key => [key, field(input || {}, key)]));
    const hop = sanitize({ hops: [{ stage, build: BUILD, fields, pluginVersion: input?.pluginVersion }] }).hops[0];
    return { requestId: trace.requestId, hops: [...trace.hops.slice(-(MAX_HOPS - 1)), hop] };
  }

  // Local observation only: bounded in memory, no second persistent queue or timers.
  function createRecent({ limit = 256, ttlMs = 7 * 86400000, now = Date.now } = {}) {
    const capacity = Math.min(256, Math.max(1, Math.floor(Number(limit)) || 256));
    const ttl = Math.min(7 * 86400000, Math.max(1, Number(ttlMs) || 7 * 86400000));
    let records = [];
    function read() {
      const timestamp = now();
      records = records.filter(record => timestamp >= record.at && timestamp - record.at < ttl);
      return records.map(record => ({ ...record, trace: sanitize(record.trace) }));
    }
    function add(trace, context = {}) {
      read();
      const runId = Number.isSafeInteger(context.runId) && context.runId > 0 ? context.runId : null;
      const revision = Number.isSafeInteger(context.revision) && context.revision >= 0 ? context.revision : null;
      records.push({ at: now(), runId, revision, trace: sanitize(trace) });
      records = records.slice(-capacity);
    }
    return { add, read };
  }
  function withObservation(input, stage) {
    const trace = observe(input, stage);
    if (!trace.requestId) trace.requestId = globalThis.crypto?.randomUUID?.().replaceAll('-', '') || null;
    return { ...input, collectionDiagnostics: trace };
  }
  return { BUILD, field, sanitize, observe, createRecent, withObservation };
});
