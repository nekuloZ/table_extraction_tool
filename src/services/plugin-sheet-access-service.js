const { hashBrowserSessionCredential } = require('../domain/browser-session-device');
const { historyClassification } = require('./sheet-history-classifier');

function accessError(message, status = 403) {
  return Object.assign(new Error(message), { status, expose: true, code: 'PLUGIN_SHEET_ACCESS_DENIED' });
}
function id(value) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result <= 0) throw accessError('需要明确的目标 ID', 400);
  return result;
}
function sheetDto(row) {
  return {
    id: Number(row.id), businessDate: row.business_date, revision: Number(row.revision),
    status: row.status, accountId: Number(row.account_id), roomName: row.room_name,
    accountName: row.account_name, hostName: row.host_name,
    startMinute: row.start_minute, endMinute: row.end_minute,
    scheduleEntryId: row.schedule_entry_id == null ? null : Number(row.schedule_entry_id),
    segmentNo: Number(row.segment_no || 1),
    ...(row.live_data_sheet_id == null ? {} : { liveDataSheetId: Number(row.live_data_sheet_id) }),
    readOnlyReason: historyClassification(row).readOnlyReason,
  };
}
function createPluginSheetAccessService({ repository, browserSessionContainerService: sessions,
  liveDataSheetService, qianchuanDataSheetService, now = () => new Date() }) {
  function windowDates() {
    const date = new Date(now().getTime() + 8 * 3600000).toISOString().slice(0, 10);
    return [new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10), date];
  }
  async function authenticate(input) {
    const { device } = await sessions.getAuthorizedTerminalDeviceContext({
      deviceId: input.deviceId, deviceCredential: input.deviceCredential,
    });
    return { deviceId: device.id, credentialHash: hashBrowserSessionCredential(input.deviceCredential) };
  }
  async function scopeFor(input) {
    const auth = await authenticate(input);
    const sourceType = { compass_live_dashboard: 'compass', qianchuan_dashboard: 'qianchuan' }[input.profileId];
    if (!sourceType) throw accessError('不支持的数据单来源', 400);
    if (!input.connectionId && !input.accountId) throw accessError('请重新绑定稳定账号和数据连接', 409);
    const connectionId = input.connectionId ? id(input.connectionId) : null;
    const accountId = input.accountId ? id(input.accountId) : null;
    const connections = (await repository.connections(auth)).filter(row =>
      row.source_type === sourceType &&
      (!connectionId || Number(row.connection_id) === connectionId) &&
      (!accountId || Number(row.account_id) === accountId));
    if (connections.length !== 1) throw accessError('连接不可用或归属已变化，请重新绑定');
    const row = connections[0];
    return { ...auth, sourceType, connectionId: Number(row.connection_id),
      accountId: Number(row.account_id), containerId: row.container_id };
  }
  async function selected(scope, query) {
    const rows = await repository.sheets(scope, query);
    if (!rows.length) throw accessError('所选数据单不存在或不属于当前绑定账号', 404);
    const current = rows.filter(row => !historyClassification(row).isHistory);
    if (!current.length) throw accessError('目标数据单已停用或只读', 409);
    if (current.length !== 1) throw accessError('排班对应多张实际数据单，请明确选择数据单', 409);
    return current[0];
  }
  return {
    async recent(input = {}) {
      const scope = await scopeFor(input);
      const businessDates = windowDates();
      const rows = await repository.sheets(scope, { dates: businessDates });
      return { businessDate: businessDates[1], businessDates, profileId: input.profileId,
        sheets: rows.filter(row => !historyClassification(row).isHistory).map(sheetDto) };
    },
    async schedules(input = {}) {
      const rows = await repository.schedules(await authenticate(input), windowDates());
      return rows.map(row => ({ id: Number(row.id), scheduleDate: row.schedule_date,
        roomName: row.room_name, accountName: row.account_name, hostNames: row.host_names,
        startMinute: row.start_minute, endMinute: row.end_minute }));
    },
    async sheet(input = {}) {
      return sheetDto(await selected(await scopeFor(input), { sheetId: id(input.sheetId) }));
    },
    async forSchedule(input = {}) {
      return sheetDto(await selected(await scopeFor(input), { scheduleEntryId: id(input.scheduleEntryId) }));
    },
    async operation(input = {}) {
      const scope = await scopeFor(input);
      const sheetId = id(input.sheetId);
      const row = await selected(scope, { sheetId });
      const context = input.captureContext;
      if (!context || Number(context.connectionId) !== scope.connectionId) throw accessError('采集上下文连接不一致');
      const assertion = scope.sourceType === 'compass' ? 'assertCompassSubmission' : 'assertQianchuanSubmission';
      const checked = await sessions[assertion]({ captureContext: context, sheet: row });
      if (checked.device.id !== scope.deviceId || checked.connection.connectionId !== scope.connectionId)
        throw accessError('采集上下文设备不一致');
      const domain = scope.sourceType === 'compass' ? liveDataSheetService : qianchuanDataSheetService;
      const operation = await domain.issuePluginInputTarget(sheetDto(row));
      // Issuance is not a write/lease. Recheck scope + revision before returning; submission revalidates too.
      const current = await selected(scope, { sheetId });
      if (Number(current.revision) !== Number(row.revision)) throw accessError('数据单版本已变化，请重试', 409);
      return operation;
    },
  };
}
module.exports = { createPluginSheetAccessService };
