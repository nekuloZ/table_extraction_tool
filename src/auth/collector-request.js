// This only selects the authentication lane. Each collector service must still
// validate its own device/task proof; a matching URL is never authorization.
const collectorPaths = new Set([
  ...[
    'register', 'heartbeat', 'terminal-containers/project', 'binding-catalog',
    'upload-attempts', 'connections', 'connections/owned', 'connections/reserve',
    'connections/reservations/cancel', 'connections/lease',
    'connections/lease/release', 'connections/page',
    'connections/unbind',
  ].map(path => '/api/browser-sessions/' + path),
  '/api/capture/executors',
  ...[
    'identity-lookups/claim', 'runs/claim', 'terminal/sessions/heartbeat',
    'terminal/sessions/project', 'platform-category-catalog',
  ].map(path => '/api/competitors/collection/' + path),
  ...['recent', 'schedules', 'sheet', 'for-schedule', 'operation']
    .map(path => '/api/plugin-sheet-access/' + path),
  ...['resolve', 'manual-candidates', 'manual-select', 'smoke']
    .map(path => '/api/live-data-sheets/plugin-targets/' + path),
  '/api/capture-lab/runs',
  '/api/qianchuan-materials/import',
  '/api/live-data-sheets/input-submissions',
  '/api/qianchuan-data-sheets/input-submissions',
]);
const collectorIdPaths = [
  /^\/api\/browser-sessions\/connections\/[1-9]\d*\/rebind$/,
  /^\/api\/capture\/executors\/[1-9]\d*\/(?:heartbeat|claim)$/,
  /^\/api\/capture\/tasks\/[1-9]\d*\/(?:upload|fail)$/,
  /^\/api\/competitors\/collection\/identity-lookups\/[1-9]\d*\/(?:complete|fail)$/,
  /^\/api\/competitors\/collection\/runs\/[1-9]\d*\/(?:complete|fail|progress)$/,
  /^\/api\/competitors\/collection\/sessions\/[1-9]\d*\/(?:retire|validation)$/,
];

function isCollectorRequest(req = {}) {
  if (req.method !== 'POST') return false;
  const url = req.originalUrl ?? req.url;
  if (typeof url !== 'string') return false;
  // Do not normalize/decode aliases, encoded slashes or dot segments into an
  // exempt route. All unmatched methods/paths stay behind the employee guard.
  const pathname = url.split('?', 1)[0];
  return collectorPaths.has(pathname) || collectorIdPaths.some(pattern => pattern.test(pathname));
}

module.exports = { isCollectorRequest };
