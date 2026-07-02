import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import DataTable from "@/comparison/components/DataTable";
import { Layout } from "@/components/Layout";
import { shanghaiDate } from "@/lib/date";
import { Button, Card, LineChart } from "@tremor/react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Film,
  Loader2,
  MonitorPlay,
  RefreshCcw,
  SlidersHorizontal,
  TrendingUp,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart as RechartsLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const EMPTY_ANALYSIS = {
  scope: {},
  summary: {},
  trendPoints: [],
  assets: [],
  liveRoomAssets: [],
  videoAssets: [],
};

const TAB_OPTIONS = [
  { value: "all", label: "整体" },
  { value: "live_room", label: "直播间画面" },
  { value: "video", label: "视频素材" },
];

const SPEND_SCOPE_OPTIONS = [
  {
    value: "all",
    label: "总消耗",
    metricLabel: "整体消耗(元)",
    shortLabel: "总消耗",
  },
  {
    value: "live_room",
    label: "直播间消耗",
    metricLabel: "直播间画面消耗(元)",
    shortLabel: "直播间消耗",
  },
  {
    value: "video",
    label: "视频消耗",
    metricLabel: "视频素材消耗(元)",
    shortLabel: "视频消耗",
  },
];

const METRIC_OPTIONS = [
  { value: "spend", label: "整体消耗(元)", shortLabel: "消耗", formatter: formatCurrency },
  {
    value: "payRoi",
    label: "整体支付ROI",
    shortLabel: "支付 ROI",
    formatter: formatRatio,
  },
  {
    value: "revenue",
    label: "整体成交金额(元)",
    shortLabel: "成交金额",
    formatter: formatCurrency,
  },
  {
    value: "orders",
    label: "整体成交订单数",
    shortLabel: "成交订单",
    formatter: formatNumber,
  },
  { value: "impressions", label: "展现次数", shortLabel: "展现", formatter: formatNumber },
  { value: "clicks", label: "点击次数", shortLabel: "点击", formatter: formatNumber },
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
  const [leftMetric, setLeftMetric] = useState("spend");
  const [rightMetric, setRightMetric] = useState("payRoi");
  const [chartSpendScope, setChartSpendScope] = useState("all");
  const [optionAssets, setOptionAssets] = useState([]);
  const [analysis, setAnalysis] = useState(EMPTY_ANALYSIS);
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadAnalysis = useCallback(async () => {
    const params = new URLSearchParams({
      fromDate,
      toDate,
      tabType,
    });
    if (selectedRoom) params.set("roomName", selectedRoom);
    if (selectedAccount) params.set("accountName", selectedAccount);

    const optionParams = new URLSearchParams({
      fromDate,
      toDate,
      tabType: "all",
    });
    const [result, optionResult] = await Promise.all([
      api.get(`/api/qianchuan-materials/assets?${params}`),
      api.get(`/api/qianchuan-materials/assets?${optionParams}`),
    ]);
    setAnalysis(result.data || EMPTY_ANALYSIS);
    setOptionAssets(optionResult.data?.assets || []);
  }, [fromDate, toDate, selectedRoom, selectedAccount, tabType]);

  const refresh = useCallback(async ({ silent = false } = {}) => {
    setLoading(true);
    setError("");
    try {
      await loadAnalysis();
      if (!silent) setNotice("素材数据已刷新。");
    } catch (err) {
      setError(err.message || "加载素材数据失败");
      setAnalysis(EMPTY_ANALYSIS);
      setOptionAssets([]);
    } finally {
      setLoading(false);
    }
  }, [loadAnalysis]);

  useEffect(() => {
    refresh({ silent: true });
  }, [refresh]);

  const roomOptions = useMemo(
    () => uniqueText(optionAssets.map((asset) => asset.roomName)),
    [optionAssets]
  );

  const accountOptions = useMemo(() => {
    const source = optionAssets.filter(
      (asset) => !selectedRoom || asset.roomName === selectedRoom
    );
    return uniqueText(source.map((item) => item.accountName));
  }, [optionAssets, selectedRoom]);

  const accountGroups = useMemo(
    () => buildAccountGroups(analysis.assets),
    [analysis.assets]
  );
  const liveRoomSummary = useMemo(
    () => summarizeAssets(analysis.liveRoomAssets),
    [analysis.liveRoomAssets]
  );
  const videoSummary = useMemo(
    () => summarizeAssets(analysis.videoAssets),
    [analysis.videoAssets]
  );
  const chartData = useMemo(
    () => buildTrendRows(analysis.trendPoints),
    [analysis.trendPoints]
  );
  const leftMetricOption =
    METRIC_OPTIONS.find((option) => option.value === leftMetric) ||
    METRIC_OPTIONS[0];
  const rightMetricOption =
    METRIC_OPTIONS.find((option) => option.value === rightMetric) ||
    METRIC_OPTIONS[1];
  const scopedLeftMetric = useMemo(
    () => scopedTrendMetric(leftMetricOption, chartSpendScope),
    [leftMetricOption, chartSpendScope]
  );
  const scopedRightMetric = useMemo(
    () => scopedTrendMetric(rightMetricOption, chartSpendScope),
    [rightMetricOption, chartSpendScope]
  );
  const scopeLabel = useMemo(
    () =>
      [
        selectedRoom || "全部直播间",
        selectedAccount || "全部账号",
        TAB_OPTIONS.find((option) => option.value === tabType)?.label || "整体",
      ].join(" · "),
    [selectedRoom, selectedAccount, tabType]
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
              按直播间、账号、直播间画面和视频素材拆分复盘。整体模式下会把同一抓取时间的直播间画面与视频素材合并成一个经营时间点。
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

            <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_1fr_1.2fr]">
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
              <SegmentedControl
                label="数据层"
                value={tabType}
                onChange={setTabType}
                options={TAB_OPTIONS}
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

        <section className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          <MetricCell
            label="整体消耗"
            value={formatCurrency(analysis.summary.totalSpend)}
            accent="blue"
          />
          <MetricCell
            label="整体成交金额"
            value={formatCurrency(analysis.summary.totalRevenue)}
          />
          <MetricCell
            label="整体支付 ROI"
            value={formatRatio(analysis.summary.payRoi)}
          />
          <MetricCell
            label="直播间画面"
            value={`${analysis.summary.liveRoomAssets || 0} 个账号资产`}
            subValue={`${formatCurrency(liveRoomSummary.totalSpend)} / ${formatCurrency(
              liveRoomSummary.totalRevenue
            )}`}
          />
          <MetricCell
            label="视频素材"
            value={`${analysis.summary.videoAssets || 0} 个素材`}
            subValue={`有效 ${videoSummary.effectiveAssets} · 空耗 ${videoSummary.wasteAssets}`}
          />
          <MetricCell
            label="最近抓取"
            value={formatDateTime(analysis.summary.lastCapturedAt)}
            subValue={scopeLabel}
          />
        </section>

        <AccountGroupSection
          groups={accountGroups}
          selectedRoom={selectedRoom}
          selectedAccount={selectedAccount}
          loading={loading}
          onSelect={(group) => {
            setSelectedRoom(group.roomName);
            setSelectedAccount(group.accountName);
          }}
        />

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.45fr_0.75fr]">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-ed-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-ed-ink">
                    趋势对比
                  </h2>
                  <p className="mt-0.5 text-xs text-ed-ink-soft">
                    横坐标为抓取时间；整体模式会合并同一时刻的直播间画面和视频素材。
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <TrendSpendScopeToggle
                  value={chartSpendScope}
                  onChange={setChartSpendScope}
                />
                <MetricSelect
                  value={leftMetric}
                  onChange={setLeftMetric}
                  options={METRIC_OPTIONS}
                  colorClass="bg-blue-500"
                  ariaLabel="左轴趋势指标"
                />
                <MetricSelect
                  value={rightMetric}
                  onChange={setRightMetric}
                  options={METRIC_OPTIONS}
                  colorClass="bg-teal-500"
                  ariaLabel="右轴趋势指标"
                />
              </div>
            </div>
            {loading ? (
              <LoadingBlock label="正在读取素材趋势..." />
            ) : chartData.length ? (
              <TrendComparisonChart
                data={chartData}
                leftMetric={scopedLeftMetric}
                rightMetric={scopedRightMetric}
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
              <h2 className="text-sm font-semibold text-ed-ink">数据分层</h2>
            </div>
            <div className="space-y-2">
              <InsightLine
                label="直播间画面"
                value={formatCurrency(liveRoomSummary.totalSpend)}
                description={`账号级页面资产 · 成交 ${formatCurrency(
                  liveRoomSummary.totalRevenue
                )}`}
              />
              <InsightLine
                label="视频素材"
                value={formatCurrency(videoSummary.totalSpend)}
                description={`${videoSummary.totalAssets} 个素材 · 成交 ${formatCurrency(
                  videoSummary.totalRevenue
                )}`}
              />
              <InsightLine
                label="素材状态"
                value={`有效 ${analysis.summary.effectiveAssets || 0} / 空耗 ${
                  analysis.summary.wasteAssets || 0
                }`}
                description="按最近两次抓取之间的增量判断。"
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

function SegmentedControl({ label, value, onChange, options }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-xs font-medium text-ed-muted">{label}</legend>
      <div className="inline-flex h-10 rounded-lg border border-ed-border bg-white p-1">
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              className={`min-w-0 flex-1 rounded-md px-3 text-sm font-medium transition ${
                active
                  ? "bg-ed-ink text-white shadow-sm"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
              }`}
              onClick={() => onChange(option.value)}
            >
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function MetricSelect({ value, onChange, options, colorClass, ariaLabel }) {
  const selected = options.find((option) => option.value === value) || options[0];
  return (
    <label className="inline-flex items-center gap-2 rounded-lg border border-ed-border bg-white px-2 py-1.5 text-xs text-ed-ink-soft shadow-sm">
      <span className={`h-2.5 w-2.5 rounded-sm ${colorClass}`} />
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="max-w-[170px] bg-transparent text-xs font-medium text-ed-ink outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="sr-only">{selected.label}</span>
    </label>
  );
}

function TrendSpendScopeToggle({ value, onChange }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-ed-border bg-white p-1 shadow-sm">
      <span className="px-2 text-xs font-medium text-ed-muted">消耗口径</span>
      {SPEND_SCOPE_OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={`h-7 rounded-md px-2.5 text-xs font-medium transition ${
              active
                ? "bg-ed-ink text-white"
                : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function MetricCell({ label, value, subValue, accent }) {
  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface px-3 py-2 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs text-ed-muted">
        {accent && <span className="h-5 w-1 rounded-full bg-ed-primary" />}
        {label}
      </div>
      <div className="mt-1 truncate text-lg font-semibold text-ed-ink">
        {value ?? "-"}
      </div>
      {subValue && (
        <div className="mt-1 truncate text-xs text-ed-ink-soft" title={subValue}>
          {subValue}
        </div>
      )}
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

function AccountGroupSection({
  groups,
  selectedRoom,
  selectedAccount,
  loading,
  onSelect,
}) {
  return (
    <Card className="border border-ed-border bg-ed-surface p-0 shadow-sm">
      <div className="flex flex-col gap-2 border-b border-ed-border px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">账号与直播间</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">
            每个账号下分开看直播间画面和视频素材，点击卡片可快速聚焦。
          </p>
        </div>
        <span className="text-xs text-ed-muted">{groups.length} 个账号范围</span>
      </div>
      {loading ? (
        <div className="p-4">
          <LoadingBlock label="正在读取账号素材范围..." compact />
        </div>
      ) : groups.length ? (
        <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-2">
          {groups.map((group) => {
            const active =
              selectedRoom === group.roomName &&
              selectedAccount === group.accountName;
            return (
              <button
                key={group.key}
                type="button"
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-ed-primary bg-blue-50/60 shadow-sm"
                    : "border-ed-border bg-white hover:border-ed-primary/60 hover:bg-ed-surface-soft"
                }`}
                onClick={() => onSelect(group)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-ed-ink">
                      {group.roomName || "未命名直播间"}
                    </div>
                    <div className="mt-1 truncate text-xs text-ed-ink-soft">
                      {group.accountName || "未命名账号"}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      active
                        ? "bg-ed-primary text-white"
                        : "bg-ed-surface-soft text-ed-ink-soft"
                    }`}
                  >
                    {active ? "当前" : "聚焦"}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                  <LayerMiniPanel
                    icon={MonitorPlay}
                    title="直播间画面"
                    summary={group.liveRoom}
                    emptyText="未抓到账号级页面资产"
                  />
                  <LayerMiniPanel
                    icon={Film}
                    title="视频素材"
                    summary={group.video}
                    emptyText="未抓到视频素材"
                    showCount
                  />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="px-4 py-8">
          <EmptyBlock
            title="当前范围没有素材资产"
            description="确认插件页面采集执行器在线，并选择有数据的日期、直播间或账号。"
            compact
          />
        </div>
      )}
    </Card>
  );
}

function LayerMiniPanel({ icon: Icon, title, summary, emptyText, showCount = false }) {
  const hasAssets = Number(summary.totalAssets || 0) > 0;
  return (
    <div className="rounded-lg bg-ed-surface-soft px-3 py-2">
      <div className="flex items-center gap-2 text-xs font-medium text-ed-ink-soft">
        <Icon className="h-3.5 w-3.5 text-ed-primary" />
        {title}
        {showCount && hasAssets && (
          <span className="ml-auto text-ed-muted">{summary.totalAssets} 个</span>
        )}
      </div>
      {hasAssets ? (
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <MetricMini label="消耗" value={formatCurrency(summary.totalSpend)} />
          <MetricMini label="成交" value={formatCurrency(summary.totalRevenue)} />
          <MetricMini label="ROI" value={formatRatio(summary.payRoi)} />
        </div>
      ) : (
        <div className="mt-2 text-xs text-ed-muted">{emptyText}</div>
      )}
    </div>
  );
}

function MetricMini({ label, value }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-ed-muted">{label}</div>
      <div className="mt-0.5 truncate font-semibold text-ed-ink" title={value}>
        {value}
      </div>
    </div>
  );
}

function LoadingBlock({ label, compact = false }) {
  return (
    <div
      className={`flex items-center justify-center gap-2 rounded-xl border border-dashed border-ed-border bg-ed-surface-soft text-sm text-ed-muted ${
        compact ? "h-28" : "h-72"
      }`}
    >
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

function EmptyBlock({ title, description, compact = false }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-ed-border bg-ed-surface-soft px-6 text-center ${
        compact ? "min-h-28 py-6" : "h-72"
      }`}
    >
      <Film className="mb-3 h-6 w-6 text-ed-muted" />
      <div className="text-sm font-semibold text-ed-ink">{title}</div>
      <div className="mt-1 max-w-md text-sm leading-6 text-ed-ink-soft">
        {description}
      </div>
    </div>
  );
}

function TrendComparisonChart({ data, leftMetric, rightMetric }) {
  const sameMetric = leftMetric.value === rightMetric.value;
  const chartData = data.map((row) => ({
    ...row,
    leftValue: numberOrZero(trendMetricValue(row, leftMetric)),
    rightValue: numberOrZero(trendMetricValue(row, rightMetric)),
  }));
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart
          data={chartData}
          margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid stroke="#e5e1d8" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 12, fill: "#667085" }}
            tickLine={false}
            axisLine={{ stroke: "#d8d2c7" }}
            minTickGap={24}
          />
          <YAxis
            yAxisId="left"
            tick={{ fontSize: 12, fill: "#667085" }}
            tickFormatter={(value) => compactAxisValue(value)}
            axisLine={false}
            tickLine={false}
            width={64}
          />
          {!sameMetric && (
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fontSize: 12, fill: "#667085" }}
              tickFormatter={(value) => compactAxisValue(value)}
              axisLine={false}
              tickLine={false}
              width={64}
            />
          )}
          <Tooltip content={<TrendTooltip leftMetric={leftMetric} rightMetric={rightMetric} />} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line
            yAxisId="left"
            type="monotone"
            dataKey="leftValue"
            name={leftMetric.label}
            stroke="#2563eb"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
          />
          {!sameMetric && (
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="rightValue"
              name={rightMetric.label}
              stroke="#14b8a6"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          )}
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
}

function TrendTooltip({ active, payload, label, leftMetric, rightMetric }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  return (
    <div className="min-w-56 rounded-lg border border-ed-border bg-white px-3 py-2 text-xs shadow-lg">
      <div className="font-semibold text-ed-ink">{label}</div>
      <div className="mt-2 space-y-1">
        <TooltipLine
          color="bg-blue-500"
          label={leftMetric.label}
          value={leftMetric.formatter(trendMetricValue(row, leftMetric))}
        />
        {leftMetric.value !== rightMetric.value && (
          <TooltipLine
            color="bg-teal-500"
            label={rightMetric.label}
            value={rightMetric.formatter(trendMetricValue(row, rightMetric))}
          />
        )}
      </div>
      <div className="mt-2 border-t border-ed-border pt-2 text-ed-ink-soft">
        <div className="flex justify-between gap-3">
          <span>直播间画面消耗</span>
          <span>{formatCurrency(row.liveRoomSpend)}</span>
        </div>
        <div className="mt-1 flex justify-between gap-3">
          <span>视频素材消耗</span>
          <span>{formatCurrency(row.videoSpend)}</span>
        </div>
      </div>
    </div>
  );
}

function TooltipLine({ color, label, value }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="inline-flex items-center gap-2 text-ed-ink-soft">
        <span className={`h-2 w-2 rounded-sm ${color}`} />
        {label}
      </span>
      <span className="font-semibold text-ed-ink">{value}</span>
    </div>
  );
}

function scopedTrendMetric(option, spendScope) {
  if (option.value !== "spend") return option;
  const scope =
    SPEND_SCOPE_OPTIONS.find((item) => item.value === spendScope) ||
    SPEND_SCOPE_OPTIONS[0];
  return {
    ...option,
    label: scope.metricLabel,
    shortLabel: scope.shortLabel,
    spendScope: scope.value,
  };
}

function trendMetricValue(row, metric) {
  if (metric.value !== "spend") return row[metric.value];
  if (metric.spendScope === "live_room") return row.liveRoomSpend;
  if (metric.spendScope === "video") return row.videoSpend;
  return row.spend;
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
  const [sortKey, setSortKey] = useState("deltaSpend");
  const [sortDirection, setSortDirection] = useState("desc");
  const rows = useMemo(
    () => assets.map((asset) => assetToTableRow(asset)),
    [assets]
  );
  const columns = useMemo(
    () => buildAssetTableColumns({ showMaterialId, onOpen }),
    [showMaterialId, onOpen]
  );

  function handleSort(nextKey) {
    if (sortKey === nextKey) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(nextKey);
    setSortDirection("desc");
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h2 className="text-sm font-semibold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs text-ed-ink-soft">{description}</p>
        </div>
        <span className="text-xs text-ed-muted">{assets.length} 条</span>
      </div>
      <DataTable
        tableId={
          showMaterialId
            ? "qianchuan-materials.video-assets"
            : "qianchuan-materials.live-room-assets"
        }
        columns={columns}
        rows={rows}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={handleSort}
        emptyText={emptyText}
        maxHeight="520px"
      />
    </section>
  );
}

function buildAssetTableColumns({ showMaterialId, onOpen }) {
  return [
    {
      key: "assetName",
      label: showMaterialId ? "素材 / 素材ID" : "资产",
      width: 360,
      fixed: true,
      mono: false,
      hideable: false,
      format: (_value, row) => (
        <button
          type="button"
          className="block min-w-0 text-left"
          onClick={() => onOpen(row.asset)}
        >
          <span className="block truncate font-semibold text-ed-ink">
            {row.assetName}
          </span>
          <span className="mt-1 block truncate text-xs text-ed-muted">
            {showMaterialId ? row.materialIdText : "账号级页面资产"}
          </span>
        </button>
      ),
    },
    {
      key: "roomName",
      label: "直播间",
      width: 130,
      mono: false,
    },
    {
      key: "accountName",
      label: "抖音号 / 账号",
      width: 130,
      mono: false,
    },
    {
      key: "status",
      label: "状态",
      width: 86,
      align: "center",
      mono: false,
      format: (value) => <StatusPill status={value} />,
    },
    {
      key: "totalSpend",
      label: "累计消耗",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "deltaSpend",
      label: "增量消耗",
      width: 112,
      align: "right",
      format: formatSignedCurrency,
    },
    {
      key: "spendShare",
      label: "消耗占比",
      width: 100,
      align: "right",
      format: formatPercent,
    },
    {
      key: "revenue",
      label: "成交金额",
      width: 112,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "revenueShare",
      label: "成交金额占比",
      width: 124,
      align: "right",
      format: formatPercent,
    },
    {
      key: "payRoi",
      label: "支付 ROI",
      width: 98,
      align: "right",
      format: formatRatio,
    },
    {
      key: "impressions",
      label: "展现",
      width: 112,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clicks",
      label: "点击",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "clickRate",
      label: "点击率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "conversionRate",
      label: "转化率",
      width: 92,
      align: "right",
      format: formatPercent,
    },
    {
      key: "orders",
      label: "成交订单",
      width: 100,
      align: "right",
      format: formatNumber,
    },
    {
      key: "averageOrderValue",
      label: "客单价",
      width: 98,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "costPerOrder",
      label: "成交订单成本",
      width: 124,
      align: "right",
      format: formatCurrency,
    },
    {
      key: "thousandImpressionRevenue",
      label: "千次展现成交金额",
      width: 150,
      align: "right",
      format: formatCurrency,
      defaultHidden: true,
    },
    {
      key: "thousandImpressionOrders",
      label: "千次展现成交订单",
      width: 150,
      align: "right",
      format: formatNumber,
      defaultHidden: true,
    },
    {
      key: "oneHourRefundRate",
      label: "1小时退款率",
      width: 112,
      align: "right",
      format: formatPercent,
      defaultHidden: true,
    },
    {
      key: "capturedAt",
      label: "最近抓取",
      width: 122,
      align: "right",
      mono: false,
      format: formatDateTime,
    },
    {
      key: "detail",
      label: "详情",
      width: 78,
      align: "center",
      sortable: false,
      draggable: false,
      mono: false,
      format: (_value, row) => (
        <button
          type="button"
          className="rounded-md px-2 py-1 text-xs font-medium text-ed-primary hover:bg-blue-50"
          onClick={() => onOpen(row.asset)}
        >
          查看
        </button>
      ),
    },
  ];
}

function assetToTableRow(asset) {
  const latest = asset.latest || {};
  const delta = asset.delta || {};
  return {
    key: asset.assetKey,
    asset,
    assetName:
      asset.assetType === "live_room" ? "直播间画面" : asset.title || "-",
    materialIdText: asset.materialId || "无素材 ID",
    roomName: asset.roomName || "-",
    accountName: asset.accountName || "-",
    status: asset.status,
    totalSpend: latest.spend,
    deltaSpend: delta.spend,
    spendShare: latest.spendShare,
    revenue: latest.revenue,
    revenueShare: latest.revenueShare,
    payRoi: latest.payRoi,
    impressions: latest.impressions,
    clicks: latest.clicks,
    clickRate: latest.clickRate,
    conversionRate: latest.conversionRate,
    orders: latest.orders,
    averageOrderValue: latest.averageOrderValue,
    costPerOrder: latest.costPerOrder,
    thousandImpressionRevenue: latest.thousandImpressionRevenue,
    thousandImpressionOrders: latest.thousandImpressionOrders,
    oneHourRefundRate: latest.oneHourRefundRate,
    capturedAt: latest.capturedAt,
    detail: "查看",
  };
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

function buildAccountGroups(assets) {
  const groups = new Map();
  for (const asset of assets || []) {
    const roomName = asset.roomName || "";
    const accountName = asset.accountName || "";
    const key = `${roomName}::${accountName}`;
    const group = groups.get(key) || {
      key,
      roomName,
      accountName,
      assets: [],
      liveRoomAssets: [],
      videoAssets: [],
    };
    group.assets.push(asset);
    if (asset.assetType === "live_room") group.liveRoomAssets.push(asset);
    if (asset.assetType === "video") group.videoAssets.push(asset);
    groups.set(key, group);
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      summary: summarizeAssets(group.assets),
      liveRoom: summarizeAssets(group.liveRoomAssets),
      video: summarizeAssets(group.videoAssets),
    }))
    .sort((left, right) => right.summary.totalSpend - left.summary.totalSpend);
}

function summarizeAssets(assets = []) {
  const latestItems = assets.map((asset) => asset.latest).filter(Boolean);
  const totalSpend = round(sumBy(latestItems, "spend"));
  const totalRevenue = round(sumBy(latestItems, "revenue"));
  const totalOrders = round(sumBy(latestItems, "orders"));
  const totalImpressions = round(sumBy(latestItems, "impressions"));
  const totalClicks = round(sumBy(latestItems, "clicks"));
  const lastCapturedAt = latestItems
    .map((item) => item.capturedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  return {
    totalAssets: assets.length,
    effectiveAssets: assets.filter((asset) => asset.status === "effective").length,
    wasteAssets: assets.filter((asset) => asset.status === "waste").length,
    watchAssets: assets.filter((asset) => asset.status === "watch").length,
    totalSpend,
    totalRevenue,
    totalOrders,
    totalImpressions,
    totalClicks,
    payRoi: totalSpend > 0 ? round(totalRevenue / totalSpend, 4) : null,
    lastCapturedAt: lastCapturedAt || null,
  };
}

function buildTrendRows(points = []) {
  const groups = new Map();
  for (const point of points) {
    const key = captureMinuteKey(point.capturedAt);
    const row = groups.get(key) || {
      key,
      capturedAt: point.capturedAt,
      time: formatDateTime(point.capturedAt),
      spend: 0,
      revenue: 0,
      orders: 0,
      impressions: 0,
      clicks: 0,
      totalItems: 0,
      liveRoomSpend: 0,
      videoSpend: 0,
      liveRoomRevenue: 0,
      videoRevenue: 0,
    };
    row.capturedAt = earlierDateText(row.capturedAt, point.capturedAt);
    row.time = formatDateTime(row.capturedAt);
    row.spend += numberOrZero(point.spend);
    row.revenue += numberOrZero(point.revenue);
    row.orders += numberOrZero(point.orders);
    row.impressions += numberOrZero(point.impressions);
    row.clicks += numberOrZero(point.clicks);
    row.totalItems += numberOrZero(point.totalItems);
    if (point.tabType === "live_room") {
      row.liveRoomSpend += numberOrZero(point.spend);
      row.liveRoomRevenue += numberOrZero(point.revenue);
    }
    if (point.tabType === "video") {
      row.videoSpend += numberOrZero(point.spend);
      row.videoRevenue += numberOrZero(point.revenue);
    }
    row.payRoi = row.spend > 0 ? round(row.revenue / row.spend, 4) : null;
    groups.set(key, row);
  }
  return Array.from(groups.values()).sort(
    (left, right) => new Date(left.capturedAt) - new Date(right.capturedAt)
  );
}

function captureMinuteKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");
  date.setSeconds(0, 0);
  return date.toISOString();
}

function earlierDateText(left, right) {
  const leftDate = new Date(left);
  const rightDate = new Date(right);
  if (Number.isNaN(leftDate.getTime())) return right;
  if (Number.isNaN(rightDate.getTime())) return left;
  return leftDate <= rightDate ? left : right;
}

function sumBy(items, key) {
  return items.reduce((sum, item) => sum + numberOrZero(item[key]), 0);
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) || 0) * factor) / factor;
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

function compactAxisValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  if (Math.abs(number) >= 10000) return `${Math.round(number / 10000)}万`;
  if (Math.abs(number) >= 1000) return `${Math.round(number / 1000)}k`;
  if (Math.abs(number) > 0 && Math.abs(number) < 1) return number.toFixed(2);
  return String(Math.round(number));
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
