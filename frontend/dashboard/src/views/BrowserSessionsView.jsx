import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { StatusBanner } from "@/components/StatusBanner";
import DataTable from "@/comparison/components/DataTable";
import AccountSummary from "@/comparison/components/AccountSummary";
import SummaryBoard from "@/comparison/components/SummaryBoard";
import { ConnectionIdentityMigrationDialog } from "@/browser-sessions/ConnectionIdentityMigrationDialog";
import {
  browserSessionConnectionKey,
  browserSessionSourceUnavailable,
  loadBrowserSessionSources,
  browserSessionLeaseState,
  mergeBrowserSessionDevice,
  summarizeBrowserSessions,
  updateBrowserSessionActionIds,
} from "@/browser-sessions/browserSessionViewModel";
import { Card, Title, Text } from "@tremor/react";
import { formatDateTime } from "@/lib/format";
import {
  AlertTriangle,
  CheckCircle2,
  CheckCircleIcon,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircleIcon,
} from "lucide-react";

function statusBadge(status) {
  if (status === "authorized") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-success-soft px-2 py-1 text-xs font-medium text-ed-success">
        <CheckCircleIcon className="h-3.5 w-3.5" />
        已授权
      </span>
    );
  }
  if (status === "revoked") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-danger-soft px-2 py-1 text-xs font-medium text-ed-danger">
        <XCircleIcon className="h-3.5 w-3.5" />
        已撤销
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-warning-soft px-2 py-1 text-xs font-medium text-ed-warning">
      <ShieldAlert className="h-3.5 w-3.5" />
      待授权
    </span>
  );
}

function onlineBadge(isOnline) {
  if (isOnline) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-success-soft px-2 py-1 text-xs font-medium text-ed-success">
        <span className="h-2 w-2 rounded-full bg-ed-success" />
        在线
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-ed-surface-soft px-2 py-1 text-xs font-medium text-ed-muted">
      <span className="h-2 w-2 rounded-full bg-ed-muted" />
      离线
    </span>
  );
}

function leaseBadge(connection, now) {
  const expiresAt = connection.leaseExpiresAt || connection.lease_expires_at;
  const leaseState = browserSessionLeaseState(connection, now);
  if (leaseState === "unknown") {
    return <span className="text-ed-muted">未上报租约</span>;
  }
  const isActive = leaseState === "active";
  return (
    <span className={`text-xs ${isActive ? "text-ed-success" : "text-ed-danger"}`}>
      {isActive ? "活跃至 " : "已过期 "}
      {formatDateTime(expiresAt)}
    </span>
  );
}


function MetricPair({
  left,
  right,
  loading = false,
  leftLoading = false,
  rightLoading = false,
}) {
  return (
    <>
      <span>{loading || leftLoading ? "—" : left}</span>
      <span className="text-ed-muted">/</span>
      <span>{loading || rightLoading ? "—" : right}</span>
    </>
  );
}

function timedApiGet(path, label, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return api
    .get(path, { signal: controller.signal })
    .catch((error) => {
      if (controller.signal.aborted) {
        throw new Error(`${label}读取超时，请重试。`);
      }
      throw error;
    })
    .finally(() => clearTimeout(timer));
}

export function BrowserSessionsView() {
  const [devices, setDevices] = useState([]);
  const [connections, setConnections] = useState([]);
  const [identityAudit, setIdentityAudit] = useState(null);
  const [deviceLoading, setDeviceLoading] = useState(true);
  const [connectionLoading, setConnectionLoading] = useState(true);
  const [identityAuditLoading, setIdentityAuditLoading] = useState(true);
  const loading = deviceLoading || connectionLoading || identityAuditLoading;
  const [actionLoadingIds, setActionLoadingIds] = useState(() => new Set());
  const [connectionActionLoadingIds, setConnectionActionLoadingIds] = useState(
    () => new Set()
  );
  const [authorizeError, setAuthorizeError] = useState("");
  const [revokeError, setRevokeError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deviceLoadError, setDeviceLoadError] = useState("");
  const [connectionLoadError, setConnectionLoadError] = useState("");
  const [identityAuditError, setIdentityAuditError] = useState("");
  const [notice, setNotice] = useState("");
  const [migrationConnection, setMigrationConnection] = useState(null);
  const [showMigrationHistory, setShowMigrationHistory] = useState(false);
  const [migrationHistory, setMigrationHistory] = useState([]);
  const [migrationHistoryLoading, setMigrationHistoryLoading] = useState(false);
  const [migrationHistoryError, setMigrationHistoryError] = useState("");
  const [deviceSuccessfulAt, setDeviceSuccessfulAt] = useState(null);
  const [connectionSuccessfulAt, setConnectionSuccessfulAt] = useState(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const loadSequenceRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = loadSequenceRef.current + 1;
    loadSequenceRef.current = requestId;
    setDeviceLoading(true);
    setConnectionLoading(true);
    setDeviceLoadError("");
    setConnectionLoadError("");
    setIdentityAuditLoading(true);
    setIdentityAuditError("");

    const devicesRequest = timedApiGet(
      "/api/browser-sessions/devices",
      "电脑"
    );
    const connectionsRequest = timedApiGet(
      "/api/browser-sessions/connections",
      "连接"
    );
    const identityAuditRequest = timedApiGet(
      "/api/browser-sessions/connections/identity-audit",
      "连接身份对账"
    ).then(
      (result) => {
        if (loadSequenceRef.current === requestId) {
          setIdentityAudit(result.data || null);
        }
      },
      (requestError) => {
        if (loadSequenceRef.current === requestId) {
          setIdentityAuditError(requestError.message || "连接身份对账读取失败，请稍后重试。");
        }
      }
    ).finally(() => {
      if (loadSequenceRef.current === requestId) setIdentityAuditLoading(false);
    });
    const sourceResult = await loadBrowserSessionSources({
      devicesRequest,
      connectionsRequest,
      isCurrent: () => loadSequenceRef.current === requestId,
      onDevices: (result) => {
        setDevices(result.data || []);
        setDeviceSuccessfulAt(new Date().toISOString());
      },
      onConnections: (result) => {
        setConnections(result.data || []);
        setConnectionSuccessfulAt(new Date().toISOString());
      },
      onDeviceError: (requestError) => {
        setDeviceLoadError(
          requestError.message || "电脑读取失败，请稍后重试。"
        );
      },
      onConnectionError: (requestError) => {
        setConnectionLoadError(
          requestError.message || "连接读取失败，请稍后重试。"
        );
      },
      onDeviceSettled: () => setDeviceLoading(false),
      onConnectionSettled: () => setConnectionLoading(false),
    });
    await identityAuditRequest;
    return sourceResult;
  }, []);

  useEffect(() => {
    load();
    return () => {
      loadSequenceRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const setDeviceActionLoading = useCallback((deviceId, isLoading) => {
    setActionLoadingIds((current) =>
      updateBrowserSessionActionIds(current, deviceId, isLoading)
    );
  }, []);

  const setConnectionActionLoading = useCallback((connectionKey, isLoading) => {
    setConnectionActionLoadingIds((current) =>
      updateBrowserSessionActionIds(current, connectionKey, isLoading)
    );
  }, []);

  async function handleAuthorize(device) {
    if (actionLoadingIds.has(device.id)) return;
    setDeviceActionLoading(device.id, true);
    setNotice("");
    setAuthorizeError("");
    try {
      const response = await api.post(
        `/api/browser-sessions/devices/${encodeURIComponent(device.id)}/authorize`
      );
      const updatedDevice = response.data || { ...device, status: "authorized" };
      setDevices((current) => mergeBrowserSessionDevice(current, updatedDevice));
      const result = await load();
      if (result.superseded) return;
      setNotice(
        result.ok
          ? `电脑「${device.label || device.id}」已授权。`
          : "授权成功，电脑状态已更新；其他读取失败的数据保持上次值。"
      );
    } catch (err) {
      setAuthorizeError(`授权失败：${err.message || "请稍后重试"}`);
    } finally {
      setDeviceActionLoading(device.id, false);
    }
  }

  async function handleRevoke(device) {
    if (actionLoadingIds.has(device.id)) return;
    const confirmed = window.confirm(
      `确定撤销电脑「${device.label || device.id}」？撤销后这台电脑上的全部浏览器实例都不能提交结构化数据。`
    );
    if (!confirmed) return;

    setDeviceActionLoading(device.id, true);
    setNotice("");
    setRevokeError("");
    try {
      const response = await api.post(
        `/api/browser-sessions/devices/${encodeURIComponent(device.id)}/revoke`
      );
      const updatedDevice = response.data || { ...device, status: "revoked" };
      setDevices((current) => mergeBrowserSessionDevice(current, updatedDevice));
      const result = await load();
      if (result.superseded) return;
      setNotice(
        result.ok
          ? `电脑「${device.label || device.id}」已撤销。`
          : "撤销成功，电脑状态已更新；其他读取失败的数据保持上次值。"
      );
    } catch (err) {
      setRevokeError(`撤销失败：${err.message || "请稍后重试"}`);
    } finally {
      setDeviceActionLoading(device.id, false);
    }
  }

  async function handleDeleteDevice(device) {
    if (actionLoadingIds.has(device.id)) return;
    const deviceName = device.label || device.id;
    const onlineWarning = device.isOnline
      ? "这台电脑当前在线，删除后代理可能重新登记为待授权电脑。\n"
      : "";
    const confirmed = window.confirm(
      `确定永久删除电脑「${deviceName}」？\n${onlineWarning}删除电脑只清除电脑登记、凭据和租约，不会删除数据连接。`
    );
    if (!confirmed) return;

    setDeviceActionLoading(device.id, true);
    setNotice("");
    setDeleteError("");
    try {
      await api.delete(
        `/api/browser-sessions/devices/${encodeURIComponent(device.id)}`
      );
      setDevices((current) => current.filter((item) => item.id !== device.id));
      const result = await load();
      if (result.superseded) return;
      setNotice(
        result.ok
          ? `电脑「${deviceName}」已删除。`
          : "电脑已删除；其他读取失败的数据保持上次值。"
      );
    } catch (err) {
      setDeleteError(`删除电脑失败：${err.message || "请稍后重试"}`);
    } finally {
      setDeviceActionLoading(device.id, false);
    }
  }

  async function handleDeleteConnection(connection) {
    const connectionKey = browserSessionConnectionKey(connection);
    if (connectionActionLoadingIds.has(connectionKey)) return;
    const sourceLabel =
      ({ compass: "罗盘", qianchuan: "千川", shop: "抖店", buyin: "buyin" }[
        connection.sourceType
      ] || connection.sourceType);
    const availableRooms = Array.isArray(connection.availableRoomNames)
      ? connection.availableRoomNames.filter(Boolean)
      : [];
    const accountLabel = connection.accountName || "未命名账号";
    const scopeLabel = availableRooms.length
      ? `可用于：${availableRooms.join("、")}`
      : connection.roomName || "历史直播间范围";
    const confirmed = window.confirm(
      `确定删除「${sourceLabel} · ${accountLabel}」？\n${scopeLabel}\n删除后将释放该连接归属和采集租约；在线插件仍可能按当前配置重新建立连接。`
    );
    if (!confirmed) return;

    setConnectionActionLoading(connectionKey, true);
    setNotice("");
    setDeleteError("");
    try {
      const query = new URLSearchParams({
        sourceType: connection.sourceType,
        roomName: connection.roomName,
        accountName: connection.accountName,
      });
      if (connection.connectionId) query.set("connectionId", String(connection.connectionId));
      await api.delete(`/api/browser-sessions/connections?${query.toString()}`);
      setConnections((current) =>
        current.filter(
          (item) => browserSessionConnectionKey(item) !== connectionKey
        )
      );
      const result = await load();
      if (result.superseded) return;
      setNotice(
        result.ok
          ? `数据连接「${sourceLabel} · ${accountLabel}」已删除。`
          : "数据连接已删除；其他读取失败的数据保持上次值。"
      );
    } catch (err) {
      setDeleteError(`删除数据连接失败：${err.message || "请稍后重试"}`);
    } finally {
      setConnectionActionLoading(connectionKey, false);
    }
  }

  async function handleMigrationComplete(result) {
    const source = result.source || migrationConnection;
    const target = result.target || null;
    setMigrationConnection(null);
    const reloadResult = await load();
    if (reloadResult.superseded) return;
    const targetLabel = target?.accountName || source?.accountName || "目标账号";
    setNotice(
      result.requiresRebind
        ? `账号已迁移到「${targetLabel}」，请在目标电脑的插件中重新绑定；浏览器不会被移动。`
        : `数据连接已迁移到全局账号「${targetLabel}」。`
    );
  }

  async function toggleMigrationHistory() {
    if (showMigrationHistory) {
      setShowMigrationHistory(false);
      return;
    }
    setShowMigrationHistory(true);
    setMigrationHistoryLoading(true);
    setMigrationHistoryError("");
    try {
      const response = await timedApiGet(
        "/api/browser-sessions/connections?includeSuperseded=true",
        "迁移记录"
      );
      setMigrationHistory(
        (response.data || []).filter((connection) => connection.lifecycleState === "superseded")
      );
    } catch (requestError) {
      setMigrationHistoryError(requestError.message || "迁移记录读取失败，请重试。");
    } finally {
      setMigrationHistoryLoading(false);
    }
  }

  async function refresh() {
    setNotice("");
    setAuthorizeError("");
    setRevokeError("");
    setDeleteError("");
    const result = await load();
    if (result.superseded) return;
    if (result.ok) {
      setNotice("浏览器会话状态已刷新。");
    } else if (result.anySucceeded) {
      setNotice("部分状态已刷新；读取失败的表格继续显示上次成功数据。");
    }
  }

  const deviceRows = useMemo(
    () =>
      devices.map((device) => ({
        ...device,
        key: device.id,
        instances: (device.instances || []).map((instance) => ({
          ...instance,
          key: `${device.id}:${instance.id}`,
          isInstanceRow: true,
          label: instance.containerLabel || "未命名浏览器实例",
          status: device.status,
          authorizedAt: null,
        })),
      })),
    [devices]
  );

  const connectionRows = useMemo(
    () =>
      connections.map((connection) => ({
        ...connection,
        key: browserSessionConnectionKey(connection),
      })),
    [connections]
  );

  const connectionById = useMemo(
    () => new Map(connectionRows.map((connection) => [Number(connection.connectionId), connection])),
    [connectionRows]
  );

  const summary = useMemo(
    () => summarizeBrowserSessions(devices, connections, clockNow),
    [clockNow, connections, devices]
  );

  const deviceColumns = useMemo(
    () => [
      {
        key: "label",
        label: "电脑 / 浏览器实例",
        fixed: true,
        width: 260,
        format: (value, row) =>
          row.isInstanceRow ? (
            <div className="min-w-0">
              <div className="truncate font-medium text-ed-ink" title={value}>
                {value}
              </div>
              <div className="mt-0.5 truncate text-xs text-ed-muted" title={row.id}>
                浏览器实例 · {row.containerMode || "unknown"}
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <div className="truncate font-semibold text-ed-ink" title={value}>
                {value || row.id}
              </div>
              <div className="mt-0.5 text-xs text-ed-muted">
                {row.instanceCount || 0} 个浏览器实例
              </div>
            </div>
          ),
      },
      {
        key: "status",
        label: "授权 / 版本",
        width: 140,
        format: (_value, row) =>
          row.isInstanceRow ? (
            <span className="text-xs text-ed-ink-soft">
              {row.extensionVersion ? `插件 v${row.extensionVersion}` : "插件实例"}
            </span>
          ) : (
            statusBadge(row.status)
          ),
      },
      {
        key: "isOnline",
        label: "在线状态",
        width: 120,
        format: (_value, row) => onlineBadge(row.isOnline),
      },
      {
        key: "authorizedAt",
        label: "授权时间",
        width: 160,
        format: (value, row) => (row.isInstanceRow ? "—" : formatDateTime(value)),
      },
      {
        key: "lastSeenAt",
        label: "最近活跃",
        width: 160,
        format: (value) => formatDateTime(value),
      },
      {
        key: "actions",
        label: "操作",
        width: 220,
        sortable: false,
        format: (_value, row) => {
          if (row.isInstanceRow) return null;
          const isLoading = actionLoadingIds.has(row.id);
          const deviceName = row.label || row.id;
          return (
            <div className="flex items-center gap-2">
              {row.status === "authorized" ? (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleRevoke(row)}
                aria-label={`撤销电脑 ${deviceName}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-ed-danger/30 bg-ed-danger-soft px-2.5 py-1.5 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft/70 disabled:opacity-60"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <XCircleIcon className="h-3.5 w-3.5" />
                )}
                撤销
              </button>
              ) : (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleAuthorize(row)}
                  aria-label={`授权电脑 ${deviceName}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft disabled:opacity-60"
                >
                  {isLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircleIcon className="h-3.5 w-3.5" />
                  )}
                  授权
                </button>
              )}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleDeleteDevice(row)}
                aria-label={`删除电脑 ${deviceName}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-ed-danger/30 bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </button>
            </div>
          );
        },
      },
    ],
    [actionLoadingIds]
  );

  const connectionColumns = useMemo(
    () => [
      {
        key: "connectionId",
        label: "连接 ID",
        width: 96,
        format: (value) => value || "—",
      },
      {
        key: "sourceType",
        label: "数据来源",
        fixed: true,
        width: 100,
        format: (value) =>
          ({ compass: "罗盘", qianchuan: "千川", buyin: "buyin" }[value] ||
            value),
      },
      {
        key: "accountName",
        label: "全局账号 / 可用直播间",
        width: 260,
        format: (value, row) => {
          const availableRooms = Array.isArray(row.availableRoomNames)
            ? row.availableRoomNames.filter(Boolean)
            : [];
          const roomText = availableRooms.length
            ? `可用于：${availableRooms.join("、")}`
            : row.roomName
              ? `历史范围：${row.roomName}`
              : "直播间范围待确认";
          return (
            <div className="min-w-0">
              <div className="font-medium text-ed-ink">{value || "待确认账号"}</div>
              <div className="mt-0.5 truncate text-xs text-ed-muted" title={roomText}>
                {roomText}
              </div>
            </div>
          );
        },
      },
      {
        key: "lifecycleState",
        label: "连接状态",
        width: 132,
        format: (_value, row) => {
          if (row.lifecycleState === "migration_pending_rebind") {
            return <span className="text-xs font-medium text-ed-warning">等待重新绑定</span>;
          }
          if (row.lifecycleState === "superseded") {
            return <span className="text-xs font-medium text-ed-muted">已归档</span>;
          }
          if (!row.accountId) {
            return <span className="text-xs font-medium text-ed-warning">待迁移</span>;
          }
          return <span className="text-xs font-medium text-ed-success">已确认</span>;
        },
      },
      {
        key: "containerLabel",
        label: "归属容器",
        width: 160,
        format: (_value, row) =>
          row.container?.label
            ? `${row.container.label} (${row.container.mode})`
            : "—",
      },
      {
        key: "pageUrl",
        label: "当前页面",
        width: 240,
        format: (value) =>
          value ? (
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="truncate text-ed-primary hover:underline"
              title={value}
            >
              {value.replace(/^https?:\/\//, "").slice(0, 48)}
            </a>
          ) : (
            "—"
          ),
      },
      {
        key: "lease",
        label: "租约状态",
        width: 160,
        format: (_value, row) => leaseBadge(row, clockNow),
      },
      {
        key: "actions",
        label: "操作",
        width: 184,
        sortable: false,
        format: (_value, row) => {
          const connectionKey = browserSessionConnectionKey(row);
          const isLoading = connectionActionLoadingIds.has(connectionKey);
          const canMigrate = !row.accountId && row.lifecycleState !== "migration_pending_rebind";
          return (
            <div className="flex items-center gap-2">
              {canMigrate ? (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => setMigrationConnection(row)}
                  aria-label={`迁移数据连接 ${row.accountName || row.roomName}`}
                  className="rounded-md border border-ed-warning/40 bg-ed-warning-soft px-2.5 py-1.5 text-xs font-semibold text-ed-warning hover:bg-ed-warning-soft/70 disabled:opacity-60"
                >
                  迁移账号
                </button>
              ) : null}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleDeleteConnection(row)}
                aria-label={`删除数据连接 ${row.accountName || row.roomName}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-ed-danger/30 bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft disabled:opacity-60"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                删除
              </button>
            </div>
          );
        },
      },
    ],
    [clockNow, connectionActionLoadingIds]
  );

  const lastSuccessfulAt =
    [deviceSuccessfulAt, connectionSuccessfulAt].filter(Boolean).sort().at(-1) ||
    null;
  const deviceInitialLoading =
    deviceLoading && !deviceRows.length && !deviceSuccessfulAt;
  const connectionInitialLoading =
    connectionLoading && !connectionRows.length && !connectionSuccessfulAt;
  const initialLoading = deviceInitialLoading || connectionInitialLoading;
  const deviceUnavailable = browserSessionSourceUnavailable(
    deviceSuccessfulAt,
    deviceLoadError
  );
  const connectionUnavailable = browserSessionSourceUnavailable(
    connectionSuccessfulAt,
    connectionLoadError
  );
  const deviceRefreshText = deviceSuccessfulAt
    ? formatDateTime(deviceSuccessfulAt)
    : "尚无成功记录";
  const connectionRefreshText = connectionSuccessfulAt
    ? formatDateTime(connectionSuccessfulAt)
    : "尚无成功记录";
  const lastRefreshText = `电脑 ${deviceRefreshText} · 连接 ${connectionRefreshText}`;

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · 浏览器会话代理
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              电脑授权
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              每台电脑只授权一次；该电脑上的全部浏览器和 Profile 自动继承授权。
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm hover:bg-ed-primary/90 disabled:opacity-60"
          >
            <RefreshCw
              className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"}
            />
            刷新状态
          </button>
        </header>

        {authorizeError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {authorizeError}
          </StatusBanner>
        ) : null}
        {revokeError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {revokeError}
          </StatusBanner>
        ) : null}
        {deleteError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {deleteError}
          </StatusBanner>
        ) : null}
        {deviceLoadError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            电脑读取失败：{deviceLoadError}。电脑最近成功刷新：{deviceRefreshText}。
          </StatusBanner>
        ) : null}
        {connectionLoadError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            连接读取失败：{connectionLoadError}。连接最近成功刷新：{connectionRefreshText}。
          </StatusBanner>
        ) : null}
        {identityAuditError ? (
          <StatusBanner tone="error" icon={AlertTriangle}>
            连接身份对账读取失败：{identityAuditError}。连接表继续显示最近成功数据。
          </StatusBanner>
        ) : null}
        {notice ? (
          <StatusBanner tone="success" icon={CheckCircle2}>
            {notice}
          </StatusBanner>
        ) : null}

        <SummaryBoard
          title="电脑汇总"
          description="先看电脑授权覆盖和在线状态，再检查浏览器实例与数据连接。"
          context={
            loading && lastSuccessfulAt && !initialLoading
              ? `后台刷新中 · 最近成功 ${lastRefreshText}`
              : `最近成功 ${lastRefreshText}`
          }
          overall={
            <AccountSummary
              account="当前代理状态"
              caption={
                deviceInitialLoading
                  ? "正在读取电脑"
                  : deviceUnavailable ? "电脑数据不可用" : `${devices.length} 台电脑`
              }
              variant="device"
              primaryLabel="电脑 / 连接"
              primaryValue={
                <MetricPair
                  left={devices.length}
                  right={connections.length}
                  leftLoading={deviceInitialLoading || deviceUnavailable}
                  rightLoading={connectionInitialLoading || connectionUnavailable}
                />
              }
              metrics={[
                {
                  key: "authorization",
                  label: "已授权 / 待授权",
                  value: (
                    <MetricPair
                      left={summary.authorized}
                      right={summary.pending}
                      loading={deviceInitialLoading || deviceUnavailable}
                    />
                  ),
                },
                {
                  key: "online",
                  label: "在线 / 离线",
                  value: (
                    <MetricPair
                      left={summary.online}
                      right={summary.offline}
                      loading={deviceInitialLoading || deviceUnavailable}
                    />
                  ),
                },
                {
                  key: "lease",
                  label: "活跃 / 过期租约",
                  value: (
                    <span className="inline-flex flex-wrap items-baseline gap-1">
                      <MetricPair
                        left={summary.activeLeases}
                        right={summary.expiredLeases}
                        loading={
                          connectionInitialLoading || connectionUnavailable || !summary.hasLeaseData
                        }
                      />
                      {!connectionInitialLoading && !connectionUnavailable && summary.unknownLeases > 0 ? (
                        <span className="text-xs font-normal text-ed-muted">
                          · {summary.unknownLeases} 未上报
                        </span>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: "identity",
                  label: "连接身份",
                  value: identityAuditLoading ? (
                    "—"
                  ) : identityAudit?.isReady ? (
                    <span className="text-ed-success">
                      已验证 {identityAudit.assigned}/{identityAudit.total}
                    </span>
                  ) : identityAudit ? (
                    <span className="text-ed-danger">
                      待处理 {identityAudit.missing + identityAudit.duplicates}
                    </span>
                  ) : (
                    "未读取"
                  ),
                },
                {
                  key: "refresh",
                  label: "最近刷新",
                  value: lastRefreshText,
                },
              ]}
            />
          }
        />

        <Card
          className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm"
          aria-busy={deviceLoading}
        >
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <Title className="text-sm font-semibold text-ed-ink md:text-base">
                电脑列表
              </Title>
              <Text className="mt-0.5 text-xs text-ed-muted">
                浏览器会话代理安装后自动登记；展开电脑可查看浏览器实例和插件版本。
              </Text>
            </div>
            {deviceLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />
            ) : null}
          </div>
          {!deviceLoading && !deviceRows.length && !deviceLoadError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border bg-ed-surface-soft px-4 py-3 text-sm text-ed-muted">
              <span>暂无电脑登记，可刷新状态检查新安装的浏览器会话代理。</span>
              <button
                type="button"
                onClick={refresh}
                className="inline-flex items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                刷新状态
              </button>
            </div>
          ) : null}
          <DataTable
            tableId="browser-session-devices"
            columns={deviceColumns}
            rows={deviceRows}
            getSubRows={(row) => row.instances || []}
            getRowKey={(row) => row.key}
            emptyText={
              deviceInitialLoading
                ? "正在读取电脑…"
                : deviceLoadError ? "电脑读取失败，请重试" : "暂无电脑登记"
            }
            maxHeight="min(40vh, 360px)"
          />
        </Card>

        <Card
          className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm"
          aria-busy={connectionLoading}
        >
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <Title className="text-sm font-semibold text-ed-ink md:text-base">
                数据连接
              </Title>
              <Text className="mt-0.5 text-xs text-ed-muted">
                每个数据连接以“平台 + 全局账号”为唯一身份；直播间只显示可排班范围。旧连接须先确认账号后迁移，不会移动浏览器。
              </Text>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleMigrationHistory}
                aria-expanded={showMigrationHistory}
                className="rounded-md border border-ed-border bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-primary hover:bg-ed-surface-soft"
              >
                {showMigrationHistory ? "收起迁移记录" : "迁移记录"}
              </button>
              {connectionLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />
              ) : null}
            </div>
          </div>
          {showMigrationHistory ? (
            <div className="border-b border-ed-border bg-ed-surface-soft px-4 py-3">
              <p className="text-xs font-semibold text-ed-ink">迁移记录</p>
              <p className="mt-1 text-xs text-ed-muted">
                已收口旧连接默认不参与上传；这里仅用于审计，不会影响浏览器会话。
              </p>
              {migrationHistoryLoading ? (
                <div className="mt-3 flex items-center gap-2 text-sm text-ed-muted">
                  <Loader2 className="h-4 w-4 animate-spin" /> 正在读取迁移记录…
                </div>
              ) : null}
              {migrationHistoryError ? (
                <p className="mt-3 text-sm text-ed-danger">{migrationHistoryError}</p>
              ) : null}
              {!migrationHistoryLoading && !migrationHistoryError && !migrationHistory.length ? (
                <p className="mt-3 text-sm text-ed-muted">暂无已收口的旧连接。</p>
              ) : null}
              {!migrationHistoryLoading && !migrationHistoryError && migrationHistory.length ? (
                <ul className="mt-3 space-y-2" aria-label="已收口的数据连接">
                  {migrationHistory.map((connection) => {
                    const target = connectionById.get(Number(connection.supersededByConnectionId));
                    return (
                      <li
                        key={connection.connectionId}
                        className="flex flex-col gap-1 rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="font-medium text-ed-ink">
                          {connection.accountName || "未命名旧账号"} → {target?.accountName || `连接 #${connection.supersededByConnectionId || "—"}`}
                        </span>
                        <span className="text-xs text-ed-muted">
                          {connection.supersededAt ? `收口于 ${formatDateTime(connection.supersededAt)}` : "已收口"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          ) : null}
          {!connectionLoading && !connectionRows.length && !connectionLoadError ? (
            <div className="border-b border-ed-border bg-ed-surface-soft px-4 py-3 text-sm text-ed-muted">
              尚未建立数据连接，电脑列表和授权操作仍可继续使用。
            </div>
          ) : null}
          <DataTable
            tableId="browser-session-connections"
            columns={connectionColumns}
            rows={connectionRows}
            emptyText={
              connectionInitialLoading
                ? "正在读取连接…"
                : connectionLoadError ? "连接读取失败，请重试" : "尚未建立数据连接"
            }
            maxHeight="min(40vh, 360px)"
          />
        </Card>

        <ConnectionIdentityMigrationDialog
          connection={migrationConnection}
          onClose={() => setMigrationConnection(null)}
          onComplete={handleMigrationComplete}
        />
      </div>
    </Layout>
  );
}
