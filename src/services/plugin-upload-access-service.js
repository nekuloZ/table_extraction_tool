const { hashBrowserSessionCredential } = require('../domain/browser-session-device');

function uploadAccessError(message, status = 403) {
  return Object.assign(new Error(message), { status, expose: true, code: 'PLUGIN_UPLOAD_ACCESS_DENIED' });
}
function uploadProof(headers = {}) {
  return { deviceId: headers['x-collector-device-id'], deviceCredential: headers['x-collector-device-credential'] };
}
// Credentials and caller-supplied task/context authority must never enter stored artifacts.
const privateKeys = new Set(['devicecredential', 'credential', 'credentialhash', 'authorization',
  'secret', 'token', 'leasetoken', 'capturecontext', 'materialcontext', 'capturetaskid',
  'executorcapturetaskid', 'qianchuandatasheetid', 'livedatasheetid']);
function cleanArtifact(value) {
  if (Array.isArray(value)) return value.map(cleanArtifact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !privateKeys.has(key.replaceAll('_', '').toLowerCase()))
    .map(([key, item]) => [key, cleanArtifact(item)]));
}
const sources = { qianchuan_material: 'qianchuan', qianchuan_dashboard: 'qianchuan', compass_live_dashboard: 'compass' };
function createPluginUploadAccessService({ repository, browserSessionContainerService: sessions,
  captureLabService, qianchuanMaterialService }) {
  const authenticated = new WeakSet();
  async function authenticate(headers) {
    const proof = uploadProof(headers);
    if (!proof.deviceId || !proof.deviceCredential) throw uploadAccessError('缺少采集设备证明，请更新插件', 401);
    const { device } = await sessions.getAuthorizedTerminalDeviceContext(proof);
    const auth = { deviceId: device.id, credentialHash: hashBrowserSessionCredential(proof.deviceCredential), proof };
    authenticated.add(auth);
    return auth;
  }
  function requireAuth(auth) {
    if (!auth || !authenticated.has(auth)) throw uploadAccessError('缺少已验证的采集设备', 401);
  }
  async function scopeFor(auth, input, profileId) {
    requireAuth(auth);
    const sourceType = sources[profileId];
    if (!sourceType) throw uploadAccessError('不支持的采集来源', 400);
    const accountId = Number(input.accountId);
    const connectionId = Number(input.connectionId);
    if (!(Number.isSafeInteger(accountId) && accountId > 0) &&
        !(Number.isSafeInteger(connectionId) && connectionId > 0))
      throw uploadAccessError('请重新绑定稳定账号后上传', 409);
    const rows = (await repository.connections(auth)).filter(row =>
      row.source_type === sourceType &&
      (!input.accountId || Number(row.account_id) === accountId) &&
      (!input.connectionId || Number(row.connection_id) === connectionId));
    if (rows.length !== 1) throw uploadAccessError('采集连接不可用或归属已变化');
    const row = rows[0];
    const scope = { deviceId: auth.deviceId, credentialHash: auth.credentialHash,
      connectionId: Number(row.connection_id), accountId: Number(row.account_id),
      containerId: row.container_id, sourceType, roomName: row.room_name, accountName: row.account_name };
    for (const candidate of [input, input.rawPayload, input.rawPayload?.snapshot, input.rawPayload?.snapshot?.session]) {
      if (!candidate) continue;
      for (const key of ['roomName', 'accountName']) {
        if (candidate[key] && String(candidate[key]).trim() !== scope[key])
          throw uploadAccessError('采集账号名称与绑定连接不一致');
      }
      if (candidate.accountId && Number(candidate.accountId) !== scope.accountId)
        throw uploadAccessError('采集稳定账号与绑定连接不一致');
    }
    let page;
    try { page = new URL(input.pageUrl || input.rawPayload?.pageUrl || ''); }
    catch { throw uploadAccessError('采集页面地址无效', 400); }
    if (page.protocol !== 'https:' || page.hostname !== sourceType + '.jinritemai.com')
      throw uploadAccessError('采集页面与绑定来源不一致');
    return scope;
  }
  return {
    authenticate,
    async recordRun(input, auth) {
      requireAuth(auth);
      if (input.status === 'failed') {
        // No page binding may exist yet. Keep failure diagnostics only, never snapshot/records.
        await sessions.getAuthorizedTerminalDeviceContext(auth.proof);
        return captureLabService.recordRun({
          pageUrl: input.pageUrl, pageTitle: String(input.pageTitle || '').slice(0, 200),
          status: 'failed', triggerType: input.triggerType, durationMs: input.durationMs,
          startedAt: input.startedAt, finishedAt: input.finishedAt, tabs: [],
          errorCode: String(input.errorCode || '').slice(0, 100),
          errorMessage: String(input.errorMessage || '').slice(0, 1000),
          rawPayload: { diagnosticOnly: true, deviceId: auth.deviceId,
            profileId: String(input.profileId || input.rawPayload?.profileId || '').slice(0, 80),
            executorInstanceId: String(input.executorInstanceId || input.rawPayload?.executorInstanceId || '').slice(0, 120),
            extensionVersion: String(input.extensionVersion || input.rawPayload?.extensionVersion || '').slice(0, 80),
            uploadStage: String(input.uploadStage || input.rawPayload?.uploadStage || '').slice(0, 80) },
        });
      }
      const snapshot = input.rawPayload?.snapshot;
      const profileId = input.profileId || input.rawPayload?.profileId || snapshot?.source;
      if (input.rawPayload?.profileId && input.rawPayload.profileId !== profileId)
        throw uploadAccessError('采集记录来源不一致');
      if (snapshot && snapshot.source !== profileId) throw uploadAccessError('监控快照来源不一致');
      if (['compass_live_dashboard', 'qianchuan_dashboard'].includes(profileId)) {
        // Receiving dashboard snapshots is device-authorized, not employee/account-authorized.
        // Preserve the reported data; final sheet adoption keeps its own domain validation.
        let page;
        try { page = new URL(input.pageUrl || input.rawPayload?.pageUrl || ''); }
        catch { throw uploadAccessError('采集页面地址无效', 400); }
        const sourceType = sources[profileId];
        if (page.protocol !== 'https:' || page.hostname !== sourceType + '.jinritemai.com')
          throw uploadAccessError('采集页面与来源不一致');
        await sessions.getAuthorizedTerminalDeviceContext(auth.proof);
        const safe = cleanArtifact(input);
        return captureLabService.recordRun({ ...safe, rawPayload: { ...(safe.rawPayload || {}),
          uploadScope: { deviceId: auth.deviceId, sourceType } } });
      }
      const scope = await scopeFor(auth, input, profileId);
      const safe = cleanArtifact(input);
      if (safe.rawPayload?.snapshot) {
        safe.rawPayload.snapshot = { ...safe.rawPayload.snapshot, accountId: scope.accountId,
          accountName: scope.accountName, session: { ...safe.rawPayload.snapshot.session,
            roomName: scope.roomName, accountName: scope.accountName } };
      }
      return captureLabService.recordRun({ ...safe, rawPayload: { ...(safe.rawPayload || {}),
        uploadScope: { deviceId: scope.deviceId, connectionId: scope.connectionId,
          accountId: scope.accountId, sourceType: scope.sourceType } } });
    },
    async importMaterials(input, auth) {
      const scope = await scopeFor(auth, input, 'qianchuan_material');
      if ((input.profileId && input.profileId !== 'qianchuan_material') ||
          (input.rawPayload?.profileId && input.rawPayload.profileId !== 'qianchuan_material'))
        throw uploadAccessError('素材上传来源不一致');
      return qianchuanMaterialService.importMaterials({
        ...cleanArtifact(input), source: 'extension', roomName: scope.roomName, accountName: scope.accountName,
      }, { scope });
    },
  };
}
module.exports = { createPluginUploadAccessService, uploadAccessError };
