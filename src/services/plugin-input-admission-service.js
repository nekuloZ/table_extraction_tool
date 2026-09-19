function denied(message, status) {
  return Object.assign(new Error(message), { status, expose: true, code: 'PLUGIN_INPUT_ACCESS_DENIED' });
}
// Only persisted metadata is sanitized; the independent runtime context retains proof for
// the original lease/target validation. Never use a client-supplied admission decision.
function withoutProof(value) {
  if (Array.isArray(value)) return value.map(withoutProof);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key])=>!['devicecredential','credential','credentialhash','authorization','leasetoken','secret']
      .includes(key.replaceAll('_','').toLowerCase()))
    .map(([key,item])=>[key,withoutProof(item)]));
}
function createPluginInputAdmissionService({ browserSessionContainerService: sessions }) {
  return {
    async admit(sheetType, input, headers = {}) {
      if (!['live', 'qianchuan'].includes(sheetType)) throw denied('不支持的数据单来源', 400);
      const proof = {
        deviceId: headers['x-collector-device-id'],
        deviceCredential: headers['x-collector-device-credential'],
      };
      if (!proof.deviceId || !proof.deviceCredential) throw denied('缺少采集设备证明，请更新插件', 401);
      await sessions.getAuthorizedTerminalDeviceContext(proof);
      // Admission is device-only. Existing domain validation still owns source,
      // lease, target token and revision checks before adopting a candidate.
      const context = input?.sourceMetadata?.executionContext?.captureContext
        || input?.rawPayload?.capture?.captureContext;
      return {
        input: { ...input, rawPayload: withoutProof(input.rawPayload), sourceMetadata: withoutProof(input.sourceMetadata) },
        captureContext: context && typeof context === 'object' && !Array.isArray(context)
          ? { ...context, deviceCredential: String(proof.deviceCredential).trim() }
          : null,
      };
    },
  };
}
module.exports={createPluginInputAdmissionService};
