import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import DataTable from "@/comparison/components/DataTable";
import { Button, Card, Title, Text } from "@tremor/react";
import {
  AlertTriangle,
  CheckCircle2,
  CheckCircleIcon,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldAlert,
  XCircleIcon,
} from "lucide-react";

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function statusBadge(status) {
  if (status === "authorized") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2 py-1 text-xs font-medium text-green-700">
        <CheckCircleIcon className="h-3.5 w-3.5" />
        已授权
      </span>
    );
  }
  if (status === "revoked") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
        <XCircleIcon className="h-3.5 w-3.5" />
        已撤销
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
      <ShieldAlert className="h-3.5 w-3.5" />
      待授权
    </span>
  );
}

function onlineBadge(isOnline) {
  if (isOnline) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2 py-1 text-xs font-medium text-green-700">
        <span className="h-2 w-2 rounded-full bg-green-500" />
        在线
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600">
      <span className="h-2 w-2 rounded-full bg-gray-400" />
      离线
    </span>
  );
}

function leaseBadge(connection) {
  const expiresAt = connection.leaseExpiresAt || connection.lease_expires_at;
  if (!expiresAt) return <span className="text-ed-ink-soft">—</span>;
  const expires = new Date(expiresAt);
  const isActive = expires.getTime() > Date.now();
  return (
    <span
      className={`text-xs ${
        isActive ? "text-green-600" : "text-ed-ink-soft"
      }`}
    >
      {isActive ? "活跃至 " : "已过期 "}
      {formatDateTime(expiresAt)}
    </span>
  );
}

function StatusBanner({ tone, icon: Icon, children }) {
  const toneClass =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-800"
      : "border-green-200 bg-green-50 text-green-800";
  return (
    <div
      className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${toneClass}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

function SummaryCell({ label, value }) {
  return (
    <div className="rounded-lg border border-ed-border bg-ed-surface p-3">
      <p className="text-xs text-ed-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ed-ink">{value}</p>
    </div>
  );
}

export function BrowserSessionsView() {
  const [devices, setDevices] = useState([]);
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [devicesResult, connectionsResult] = await Promise.all([
        api.get("/api/browser-sessions/devices"),
        api.get("/api/browser-sessions/connections"),
      ]);
      setDevices(devicesResult.data || []);
      setConnections(connectionsResult.data || []);
    } catch (err) {
      setError(err.message || "加载浏览器会话数据失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAuthorize(deviceId) {
    setActionLoading(deviceId);
    setNotice("");
    try {
      await api.post(`/api/browser-sessions/devices/${encodeURIComponent(deviceId)}/authorize`);
      setNotice("设备已授权");
      await load();
    } catch (err) {
      setError(err.message || "授权失败");
    } finally {
      setActionLoading("");
    }
  }

  async function handleRevoke(deviceId) {
    setActionLoading(deviceId);
    setNotice("");
    try {
      await api.post(`/api/browser-sessions/devices/${encodeURIComponent(deviceId)}/revoke`);
      setNotice("设备已撤销");
      await load();
    } catch (err) {
      setError(err.message || "撤销失败");
    } finally {
      setActionLoading("");
    }
  }

  async function refresh() {
    setNotice("");
    await load();
    setNotice("浏览器会话状态已刷新。");
  }

  const deviceRows = useMemo(() => {
    return devices.map((device) => ({
      ...device,
      key: device.id,
    }));
  }, [devices]);

  const deviceColumns = useMemo(
    () => [
      {
        key: "label",
        label: "设备名称",
        fixed: true,
        width: 200,
      },
      {
        key: "status",
        label: "状态",
        width: 120,
        format: (_value, row) => statusBadge(row.status),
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
        format: (value) => formatDateTime(value),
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
        width: 140,
        sortable: false,
        format: (_value, row) => {
          const isLoading = actionLoading === row.id;
          if (row.status === "authorized") {
            return (
              <Button
                size="xs"
                variant="secondary"
                color="red"
                loading={isLoading}
                onClick={() => handleRevoke(row.id)}
              >
                撤销
              </Button>
            );
          }
          return (
            <Button
              size="xs"
              variant="secondary"
              loading={isLoading}
              onClick={() => handleAuthorize(row.id)}
            >
              授权
            </Button>
          );
        },
      },
    ],
    [actionLoading]
  );

  const connectionRows = useMemo(() => {
    return connections.map((connection) => ({
      ...connection,
      key: `${connection.sourceType}:${connection.roomName}:${connection.accountName}`,
    }));
  }, [connections]);

  const connectionColumns = useMemo(
    () => [
      {
        key: "sourceType",
        label: "数据来源",
        fixed: true,
        width: 100,
        format: (value) =>
          ({ compass: "罗盘", qianchuan: "千川", buyin: "buyin" }[value] || value),
      },
      {
        key: "roomName",
        label: "直播间",
        width: 160,
      },
      {
        key: "accountName",
        label: "账号",
        width: 120,
      },
      {
        key: "containerLabel",
        label: "归属容器",
        width: 160,
        format: (_value, row) =>
          row.container?.label ? `${row.container.label} (${row.container.mode})` : "—",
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
        format: (_value, row) => leaseBadge(row),
      },
    ],
    []
  );

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              直播模块 · 浏览器会话代理
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              设备授权
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              管理同事的浏览器会话代理设备、数据连接归属和采集租约。只有已授权设备才能提交结构化数据。
            </p>
          </div>
          <Button icon={RefreshCw} loading={loading} onClick={refresh}>
            刷新状态
          </Button>
        </header>

        {error && (
          <StatusBanner tone="error" icon={AlertTriangle}>
            {error}
          </StatusBanner>
        )}
        {notice && (
          <StatusBanner tone="success" icon={CheckCircle2}>
            {notice}
          </StatusBanner>
        )}

        <section className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <SummaryCell label="设备" value={devices.length} />
          <SummaryCell
            label="已授权"
            value={devices.filter((item) => item.status === "authorized").length}
          />
          <SummaryCell
            label="待授权"
            value={devices.filter((item) => item.status === "pending").length}
          />
          <SummaryCell
            label="在线"
            value={devices.filter((item) => item.isOnline).length}
          />
          <SummaryCell label="连接" value={connections.length} />
        </section>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <Title className="font-serif text-sm md:text-base text-ed-ink">
                设备列表
              </Title>
              <Text className="mt-0.5 text-xs text-ed-muted">
                插件安装后自动登记，运营授权后设备才能提交数据。
              </Text>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />}
          </div>
          <DataTable
            tableId="browser-session-devices"
            columns={deviceColumns}
            rows={deviceRows}
            emptyText="暂无设备登记"
            maxHeight="min(40vh, 360px)"
          />
        </Card>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <Title className="font-serif text-sm md:text-base text-ed-ink">
                数据连接
              </Title>
              <Text className="mt-0.5 text-xs text-ed-muted">
                每个数据来源 + 直播间 + 账号的组合只能归属一个浏览器容器。
              </Text>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />}
          </div>
          <DataTable
            tableId="browser-session-connections"
            columns={connectionColumns}
            rows={connectionRows}
            emptyText="暂无数据连接"
            maxHeight="min(40vh, 360px)"
          />
        </Card>
      </div>
    </Layout>
  );
}
