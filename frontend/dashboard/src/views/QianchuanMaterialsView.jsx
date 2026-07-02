import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { shanghaiDate } from "@/lib/date";
import { Button, Card, LineChart } from "@tremor/react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Film,
  Loader2,
  RefreshCcw,
  SlidersHorizontal,
  TrendingUp,
  X,
} from "lucide-react";

const EMPTY_ANALYSIS = {
  scope: {},
  summary: {},
  trendPoints: [],
  assets: [],
  liveRoomAssets: [],
  videoAssets: [],
};

const TAB_OPTIONS = [
  { value: "all", label: "全部素材" },
  { value: "live_room", label: "直播间画面" },
  { value: "video", label: "视频素材" },
];

const METRIC_OPTIONS = [
  { value: "spend", label: "消耗", formatter: formatCurrency },
  { value: "revenue", label: "成交金额", formatter: formatCurrency },
  { value: "payRoi", label: "支付 ROI", formatter: formatRatio },
  { value: "impressions", label: "展现", formatter: formatNumber },
  { value: "clicks", label: "点击", formatter: formatNumber },
  { value: "orders", label: "成交订单", formatter: formatNumber },
];

const STATUS_META = {
  effective: {
    label: "有效",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  waste: {
    label: "空耗",
    className: "bg-red-50 text-red-700 ring-red-200",
  },
  watch: {
    label: "观察",
    className: "bg-slate-50 text-slate-600 ring-slate-200",
  },
};

export function QianchuanMaterialsView() {
  const today = shanghaiDate();
  const [toDate, setToDate] = useState(today);
  const [fromDate, setFromDate] = useState(shiftDate(today, -6));
  const [selectedRoom, setSelectedRoom] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [tabType, setTabType] = useState("all");
  const [metric, setMetric] = useState("spend");
  const [tasks, setTasks] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const metricOption =
    METRIC_OPTIONS.find((option) => option.value === metric) || METRIC_OPTIONS[0];

  const loadTasks = useCallback(async () => {
    const result = await api.get(
      `/api/qianchuan-materials/tasks?date=${encodeURIComponent(toDate)}`
    );
    setTasks(result.data?.tasks || []);
  }, [toDate]);

  const loadAnalysis = useCallback(async () => {
    const params = new URLSearchParams({
      fromDate,
      toDate,
      tabType,
    });
    if (selectedRoom) params.set("roomName", selectedRoom);
    if (selectedAccount) params.set("accountName", selectedAccount);

    const result = await api.get(`/api/qianchuan-materials/assets?${params}`);
    setAnalysis(result.data || EMPTY_ANALYSIS);
  }, [fromDate, toDate, selectedRoom, selectedAccount, tabType]);

  const refresh = useCallback(async ({ silent = false } = {}) => {
    setLoading(true);
    setError("");
    try {
      await loadTasks();
      await loadAnalysis();
      if (!silent) setNotice("素材数据已刷新。");
    } catch (err) {
      setError(err.message || "加载素材数据失败");
      setAnalysis(EMPTY_ANALYSIS);
    } finally {
      setLoading(false);
    }
  }, [loadTasks, loadAnalysis]);

  useEffect(() => {
    refresh({ silent: true });
  }, [refresh]);

  const roomOptions = useMemo(
    () =>
      uniqueText([
        ...tasks.map((task) => task.roomName),
        ...analysis.assets.map((asset) => asset.roomName),
      ]),
    [tasks, analysis.assets]
  );

  const accountOptions = useMemo(() => {
    const source = [
      ...tasks.filter(
        (task) => !selectedRoom || task.roomName === selectedRoom
      ),
      ...analysis.assets.filter(
        (asset) => !selectedRoom || asset.roomName === selectedRoom
      ),
    ];
    return uniqueText(source.map((item) => item.accountName));
  }, [tasks, analysis.assets, selectedRoom]);

  const chartData = useMemo(
    () =>
      analysis.trendPoints.map((point) => ({
        time: formatDateTime(point.capturedAt),
        [metricOption.label]: Number(point[metric]) || 0,
      })),
    [analysis.trendPoints, metric, metricOption.label]
  );

  function applyPreset(days) {
    const nextToDate = shanghaiDate();
    setToDate(nextToDate);
    setFromDate(shiftDate(nextToDate, -(days - 1)));
  }

  return (
    <Layout>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 md:gap-5">
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              直播模块 · 素材数据
            </p>
            <h1 className="mt-1 text-xl font-bold text-ed-ink md:text-2xl">
              素材数据
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-ed-ink-soft">
              按直播间和抖音号分析素材时间序列。直播间画面按账号绑定，
              视频素材按素材 ID 绑定，横坐标为每次抓取时间。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              icon={RefreshCcw}
              loading={loading}
              onClick={() => refresh()}
            >
              刷新
            </Button>
          </div>
        </header>

        <Card className="border border-ed-border bg-ed-surface p-3 shadow-sm">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => applyPreset(1)}>
                今日
              </Button>
              <Button variant="secondary" onClick={() => applyPreset(7)}>
                近7天
              </Button>
              <Button variant="secondary" onClick={() => applyPreset(30)}>
                近30天
              </Button>
              <label className="flex items-center gap-2 rounded-lg border border-ed-border bg-white px-3 py-2 text-sm text-ed-ink-soft">
                <Calendar className="h-4 w-4 text-ed-muted" />
                <input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                  className="bg-transparent text-sm text-ed-ink outline-none"
                />
                <span>至</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                  className="bg-transparent text-sm text-ed-ink outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <FilterSelect
                label="直播间"
                value={selectedRoom}
                onChange={(value) => {
                  setSelectedRoom(value);
                  setSelectedAccount("");
                }}
                options={roomOptions}
                allLabel="全部直播间"
              />
              <FilterSelect
                label="抖音号 / 账号"
                value={selectedAccount}
                onChange={setSelectedAccount}
                options={accountOptions}
                allLabel="全部账号"
              />
              <FilterSelect
                label="素材类型"
                value={tabType}
                onChange={setTabType}
                options={TAB_OPTIONS}
                allLabel=""
              />
              <FilterSelect
                label="趋势指标"
                value={metric}
                onChange={setMetric}
                options={METRIC_OPTIONS}
                allLabel=""
              />
            </div>
          </div>
        </Card>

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

        <section className="grid grid-cols-2 gap-2 lg:grid-cols-7">
          <MetricCell label="素材资产" value={analysis.summary.totalAssets} />
          <MetricCell
            label="直播间画面"
            value={analysis.summary.liveRoomAssets}
          />
          <MetricCell label="视频素材" value={analysis.summary.videoAssets} />
          <MetricCell label="有效素材" value={analysis.summary.effectiveAssets} />
          <MetricCell label="空耗素材" value={analysis.summary.wasteAssets} />
          <MetricCell
            label="累计消耗"
            value={formatCurrency(analysis.summary.totalSpend)}
          />
          <MetricCell
            label="支付 ROI"
            value={formatRatio(analysis.summary.payRoi)}
          />
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_0.8fr]">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-ed-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-ed-ink">
                    账号素材趋势
                  </h2>
                  <p className="mt-0.5 text-xs text-ed-ink-soft">
                    横坐标为抓取时间；切换指标查看不同走势。
                  </p>
                </div>
              </div>
              <span className="text-xs text-ed-muted">
                最近抓取：{formatDateTime(analysis.summary.lastCapturedAt)}
              </span>
            </div>
            {loading ? (
              <LoadingBlock label="正在读取素材趋势..." />
            ) : chartData.length ? (
              <LineChart
                className="h-72"
                data={chartData}
                index="time"
                categories={[metricOption.label]}
                colors={["blue"]}
                valueFormatter={metricOption.formatter}
                yAxisWidth={72}
              />
            ) : (
              <EmptyBlock
                title="暂无素材趋势"
                description="请保持对应千川素材页执行器在线，等下一次整点/半点抓取后再查看。"
              />
            )}
          </Card>

          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-ed-primary" />
              <h2 className="text-sm font-semibold text-ed-ink">当前判断</h2>
            </div>
            <div className="space-y-2">
              <InsightLine
                label="有效素材"
                value={analysis.summary.effectiveAssets}
                description="有成交金额或成交订单。"
              />
              <InsightLine
                label="空耗素材"
                value={analysis.summary.wasteAssets}
                description="有消耗但暂无成交。"
              />
              <InsightLine
                label="总成交金额"
                value={formatCurrency(analysis.summary.totalRevenue)}
                description="当前范围内最新抓取值汇总。"
              />
            </div>
          </Card>
        </section>

        {(tabType === "all" || tabType === "live_room") && (
          <AssetTable
            title="直播间画面表现"
            description="一个直播间账号只有一条直播间画面时间序列，不展示素材 ID。"
            assets={analysis.liveRoomAssets}
            emptyText="当前范围还没有直播间画面数据。"
            onOpen={setSelectedAsset}
          />
        )}

        {(tabType === "all" || tabType === "video") && (
          <AssetTable
            title="视频素材表现"
            description="视频素材按素材 ID 绑定，默认按增量消耗或最新消耗排序。"
            assets={analysis.videoAssets}
            emptyText="当前范围还没有视频素材数据。"
            onOpen={setSelectedAsset}
            showMaterialId
          />
        )}

        {selectedAsset && (
          <AssetDrawer
            asset={selectedAsset}
            onClose={() => setSelectedAsset(null)}
          />
        )}
      </div>
    </Layout>
  );
}

function FilterSelect({ label, value, onChange, options, allLabel }) {
  const normalizedOptions = Array.isArray(options) ? options : [];
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-ed-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-lg border border-ed-border bg-white px-3 text-sm text-ed-ink outline-none focus:border-ed-primary"
      >
        {allLabel !== "" && <option value="">{allLabel}</option>}
        {normalizedOptions.map((option) => {
          const optionValue =
            typeof option === "string" ? option : option.value || "";
          const optionLabel =
            typeof option === "string" ? option : option.label || option.value;
          return (
            <option key={optionValue} value={optionValue}>
              {optionLabel}
            </option>
          );
        })}
      </select>
    </label>
  );
}

function MetricCell({ label, value }) {
  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface px-3 py-2 shadow-sm">
      <div className="text-xs text-ed-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold text-ed-ink">
        {value ?? "-"}
      </div>
    </div>
  );
}

function StatusBanner({ tone, icon: Icon, children }) {
  const className =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${className}`}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{children}</span>
      </div>
    </div>
  );
}

function LoadingBlock({ label }) {
  return (
    <div className="flex h-72 items-center justify-center gap-2 rounded-xl border border-dashed border-ed-border bg-ed-surface-soft text-sm text-ed-muted">
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

function EmptyBlock({ title, description }) {
  return (
    <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-ed-border bg-ed-surface-soft px-6 text-center">
      <Film className="mb-3 h-6 w-6 text-ed-muted" />
      <div className="text-sm font-semibold text-ed-ink">{title}</div>
      <div className="mt-1 max-w-md text-sm leading-6 text-ed-ink-soft">
        {description}
      </div>
    </div>
  );
}

function InsightLine({ label, value, description }) {
  return (
    <div className="rounded-lg bg-ed-surface-soft px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-ed-muted">{label}</span>
        <span className="text-base font-semibold text-ed-ink">{value ?? "-"}</span>
      </div>
      <p className="mt-1 text-xs text-ed-ink-soft">{description}</p>
    </div>
  );
}

function AssetTable({
  title,
  description,
  assets,
  emptyText,
  onOpen,
  showMaterialId = false,
}) {
  return (
    <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-ed-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">{description}</p>
        </div>
        <span className="text-xs text-ed-muted">{assets.length} 条</span>
      </div>
      {assets.length === 0 ? (
        <div className="px-4 py-10 text-center text-sm text-ed-muted">
          {emptyText}
        </div>
      ) : (
        <div className="overflow-auto">
          <table className="min-w-[1760px] w-full text-left text-sm">
            <thead className="bg-ed-surface-soft text-xs text-ed-muted">
              <tr>
                <th className="sticky left-0 z-10 bg-ed-surface-soft px-4 py-3 font-medium">
                  {showMaterialId ? "素材 / 素材ID" : "资产"}
                </th>
                <th className="px-3 py-3 font-medium">直播间</th>
                <th className="px-3 py-3 font-medium">抖音号 / 账号</th>
                <th className="px-3 py-3 font-medium">状态</th>
                <th className="px-3 py-3 text-right font-medium">累计消耗</th>
                <th className="px-3 py-3 text-right font-medium">增量消耗</th>
                <th className="px-3 py-3 text-right font-medium">消耗占比</th>
                <th className="px-3 py-3 text-right font-medium">成交金额</th>
                <th className="px-3 py-3 text-right font-medium">成交金额占比</th>
                <th className="px-3 py-3 text-right font-medium">支付 ROI</th>
                <th className="px-3 py-3 text-right font-medium">展现</th>
                <th className="px-3 py-3 text-right font-medium">点击</th>
                <th className="px-3 py-3 text-right font-medium">点击率</th>
                <th className="px-3 py-3 text-right font-medium">转化率</th>
                <th className="px-3 py-3 text-right font-medium">成交订单</th>
                <th className="px-3 py-3 text-right font-medium">客单价</th>
                <th className="px-3 py-3 text-right font-medium">成交订单成本</th>
                <th className="px-3 py-3 text-right font-medium">
                  千次展现成交金额
                </th>
                <th className="px-3 py-3 text-right font-medium">
                  千次展现成交订单
                </th>
                <th className="px-3 py-3 text-right font-medium">1小时退款率</th>
                <th className="px-4 py-3 text-right font-medium">最近抓取</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ed-border">
              {assets.map((asset) => (
                <AssetRow
                  key={asset.assetKey}
                  asset={asset}
                  showMaterialId={showMaterialId}
                  onOpen={onOpen}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AssetRow({ asset, showMaterialId, onOpen }) {
  const latest = asset.latest || {};
  const delta = asset.delta || {};
  return (
    <tr
      className="cursor-pointer hover:bg-ed-surface-soft/70"
      onClick={() => onOpen(asset)}
    >
      <td className="sticky left-0 z-10 max-w-[360px] bg-ed-surface px-4 py-3">
        <div className="truncate font-semibold text-ed-ink">
          {asset.assetType === "live_room" ? "直播间画面" : asset.title || "-"}
        </div>
        {showMaterialId ? (
          <div className="mt-1 truncate text-xs text-ed-muted">
            {asset.materialId || "无素材 ID"}
          </div>
        ) : (
          <div className="mt-1 text-xs text-ed-muted">账号级页面资产</div>
        )}
      </td>
      <td className="px-3 py-3 text-ed-ink-soft">{asset.roomName || "-"}</td>
      <td className="px-3 py-3 text-ed-ink-soft">{asset.accountName || "-"}</td>
      <td className="px-3 py-3">
        <StatusPill status={asset.status} />
      </td>
      <td className="px-3 py-3 text-right">{formatCurrency(latest.spend)}</td>
      <td className="px-3 py-3 text-right">{formatSignedCurrency(delta.spend)}</td>
      <td className="px-3 py-3 text-right">{formatPercent(latest.spendShare)}</td>
      <td className="px-3 py-3 text-right">{formatCurrency(latest.revenue)}</td>
      <td className="px-3 py-3 text-right">
        {formatPercent(latest.revenueShare)}
      </td>
      <td className="px-3 py-3 text-right">{formatRatio(latest.payRoi)}</td>
      <td className="px-3 py-3 text-right">{formatNumber(latest.impressions)}</td>
      <td className="px-3 py-3 text-right">{formatNumber(latest.clicks)}</td>
      <td className="px-3 py-3 text-right">{formatPercent(latest.clickRate)}</td>
      <td className="px-3 py-3 text-right">
        {formatPercent(latest.conversionRate)}
      </td>
      <td className="px-3 py-3 text-right">{formatNumber(latest.orders)}</td>
      <td className="px-3 py-3 text-right">
        {formatCurrency(latest.averageOrderValue)}
      </td>
      <td className="px-3 py-3 text-right">{formatCurrency(latest.costPerOrder)}</td>
      <td className="px-3 py-3 text-right">
        {formatCurrency(latest.thousandImpressionRevenue)}
      </td>
      <td className="px-3 py-3 text-right">
        {formatNumber(latest.thousandImpressionOrders)}
      </td>
      <td className="px-3 py-3 text-right">
        {formatPercent(latest.oneHourRefundRate)}
      </td>
      <td className="px-4 py-3 text-right text-ed-ink-soft">
        {formatDateTime(latest.capturedAt)}
      </td>
    </tr>
  );
}

function StatusPill({ status }) {
  const meta = STATUS_META[status] || STATUS_META.watch;
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function AssetDrawer({ asset, onClose }) {
  const latest = asset.latest || {};
  const chartData = asset.history.map((item) => ({
    time: formatDateTime(item.capturedAt),
    消耗: Number(item.spend) || 0,
    成交金额: Number(item.revenue) || 0,
  }));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20">
      <button
        type="button"
        aria-label="关闭素材详情"
        className="absolute inset-0"
        onClick={onClose}
      />
      <aside className="relative h-full w-full max-w-3xl overflow-auto bg-ed-bg shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-ed-border bg-ed-bg px-5 py-4">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              {asset.assetType === "live_room" ? "直播间画面详情" : "视频素材详情"}
            </p>
            <h2 className="mt-1 text-lg font-bold text-ed-ink">
              {asset.assetType === "live_room" ? "直播间画面" : asset.title || "-"}
            </h2>
            <p className="mt-1 text-xs text-ed-ink-soft">
              {asset.roomName} · {asset.accountName}
              {asset.materialId ? ` · 素材ID ${asset.materialId}` : ""}
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            className="rounded-lg p-2 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MetricCell label="状态" value={STATUS_META[asset.status]?.label} />
            <MetricCell label="抓取次数" value={asset.captureCount} />
            <MetricCell label="累计消耗" value={formatCurrency(latest.spend)} />
            <MetricCell label="支付 ROI" value={formatRatio(latest.payRoi)} />
          </section>

          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-semibold text-ed-ink">
              单资产趋势
            </h3>
            {chartData.length > 1 ? (
              <LineChart
                className="h-64"
                data={chartData}
                index="time"
                categories={["消耗", "成交金额"]}
                colors={["blue", "emerald"]}
                valueFormatter={formatCurrency}
                yAxisWidth={72}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-ed-border bg-ed-surface-soft px-4 py-8 text-center text-sm text-ed-muted">
                当前只有一次抓取，下一次抓取后会显示趋势。
              </div>
            )}
          </Card>

          <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
            <div className="border-b border-ed-border px-4 py-3">
              <h3 className="text-sm font-semibold text-ed-ink">抓取历史</h3>
            </div>
            <div className="overflow-auto">
              <table className="min-w-[760px] w-full text-sm">
                <thead className="bg-ed-surface-soft text-xs text-ed-muted">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">抓取时间</th>
                    <th className="px-3 py-3 text-right font-medium">消耗</th>
                    <th className="px-3 py-3 text-right font-medium">成交金额</th>
                    <th className="px-3 py-3 text-right font-medium">ROI</th>
                    <th className="px-3 py-3 text-right font-medium">展现</th>
                    <th className="px-3 py-3 text-right font-medium">点击</th>
                    <th className="px-4 py-3 text-right font-medium">成交订单</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ed-border">
                  {[...asset.history].reverse().map((item) => (
                    <tr key={`${item.batchId}-${item.id}`}>
                      <td className="px-4 py-3 text-ed-ink-soft">
                        {formatDateTime(item.capturedAt)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatCurrency(item.spend)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatCurrency(item.revenue)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatRatio(item.payRoi)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatNumber(item.impressions)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatNumber(item.clicks)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatNumber(item.orders)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </aside>
    </div>
  );
}

function uniqueText(values) {
  return Array.from(
    new Set(
      values
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    )
  );
}

function shiftDate(value, days) {
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toLocaleString("zh-CN");
}

function formatCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return `¥${Number(value).toLocaleString("zh-CN", {
    maximumFractionDigits: 2,
  })}`;
}

function formatSignedCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  const number = Number(value);
  const prefix = number > 0 ? "+" : "";
  return `${prefix}${formatCurrency(number)}`;
}

function formatRatio(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toFixed(2);
}

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return `${Number(value).toFixed(2)}%`;
}

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
