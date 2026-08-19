import { useEffect, useMemo, useState } from "react";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { fetchComparisonSheetReview } from "../sheetReviewApi";

const METRICS = {
  live: [
    {
      id: "business",
      label: "经营结果",
      fields: ["liveRevenue", "netRevenue", "dealItems", "dealPeople", "refundAmount"],
    },
    {
      id: "traffic",
      label: "流量与转化",
      fields: ["cumulativeViewers", "exposureCount", "onlineViewers", "viewConversionRate", "exposureEntryRate"],
    },
    {
      id: "efficiency",
      label: "效率与成本",
      fields: ["revenuePerThousandViews", "gmvAverageOrderValue", "averageOrderValue", "returnRate"],
    },
    {
      id: "hourly",
      label: "每小时效率",
      fields: ["hourlyExposure", "hourlyViewers", "hourlyOrders", "hourlyOrderPeople", "hourlyGmv", "hourlyNetRevenue"],
    },
  ],
  qianchuan: [
    {
      id: "business",
      label: "经营结果",
      fields: ["qianchuanGmv", "qianchuanTotalPaidAmount", "qianchuanNetRevenue", "qianchuanNetPaidAmount", "qianchuanTotalDealOrders", "qianchuanNetDealOrders", "qianchuanRefundAmount1h", "qianchuanLiveRefundAmount", "qianchuanCouponAmount", "qianchuanPlatformSubsidy", "qianchuanPreSaleEstimate"],
    },
    {
      id: "traffic",
      label: "流量与转化",
      fields: ["qianchuanViewers", "qianchuanExposureCount", "qianchuanOnlineViewers", "qianchuanProductExposure", "qianchuanProductClicks", "qianchuanNewFans", "qianchuanComments", "qianchuanShares", "qianchuanTips", "qianchuanExposureViewRate", "qianchuanViewConversionRate", "qianchuanProductClickRate", "qianchuanFanConversionRate", "qianchuanShareRate"],
    },
    {
      id: "efficiency",
      label: "效率与成本",
      fields: ["qianchuanSpend", "qianchuanPaymentRoi", "qianchuanNetRevenueRoi", "qianchuanGpm", "qianchuanCostPerThousandExposure", "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue", "qianchuanTotalOrderCost", "qianchuanNetOrderCost", "qianchuanRefundRate1h", "qianchuanLiveRefundRate"],
    },
    {
      id: "hourly",
      label: "每小时效率",
      fields: ["qianchuanHourlyGmv", "qianchuanHourlyNetRevenue", "qianchuanHourlySpend", "qianchuanHourlyExposure", "qianchuanHourlyViewers", "qianchuanHourlyOrders", "qianchuanHourlyNetOrders"],
    },
  ],
};

const METRIC_META = {
  liveRevenue: ["直播间成交金额", "currency", "来源值"],
  netRevenue: ["净成交金额", "currency", "系统计算"],
  dealItems: ["成交件数", "counter", "来源值"],
  dealPeople: ["成交人数", "counter", "来源值"],
  refundAmount: ["退款金额", "currency", "来源值"],
  cumulativeViewers: ["累计观看人数", "counter", "来源值"],
  exposureCount: ["曝光次数", "counter", "来源值"],
  onlineViewers: ["下播/接播前在线", "counter", "实时数据"],
  viewConversionRate: ["观看成交率", "percent", "系统计算"],
  exposureEntryRate: ["曝光进入率", "percent", "系统计算"],
  revenuePerThousandViews: ["千次观看成交金额", "currency", "系统计算"],
  gmvAverageOrderValue: ["GMV 客单价", "currency", "系统计算"],
  averageOrderValue: ["净成交客单价", "currency", "系统计算"],
  returnRate: ["退款率", "percent", "系统计算"],
  hourlyExposure: ["每小时曝光", "counter", "系统计算"],
  hourlyViewers: ["每小时观看", "counter", "系统计算"],
  hourlyOrders: ["每小时订单", "counter", "系统计算"],
  hourlyOrderPeople: ["每小时订单人数", "counter", "系统计算"],
  hourlyGmv: ["每小时 GMV", "currency", "系统计算"],
  hourlyNetRevenue: ["每小时净成交", "currency", "系统计算"],
  qianchuanGmv: ["整体成交金额", "currency", "来源值"],
  qianchuanTotalPaidAmount: ["用户实际支付金额", "currency", "来源值"],
  qianchuanNetRevenue: ["净成交金额", "currency", "来源值"],
  qianchuanNetPaidAmount: ["用户实际支付净成交金额", "currency", "来源值"],
  qianchuanSpend: ["整体消耗", "currency", "来源值"],
  qianchuanTotalDealOrders: ["整体成交订单数", "counter", "来源值"],
  qianchuanNetDealOrders: ["净成交订单数", "counter", "来源值"],
  qianchuanRefundAmount1h: ["1 小时内退款金额", "currency", "来源值"],
  qianchuanRefundOrders1h: ["1 小时内退款订单数", "counter", "来源值"],
  qianchuanLiveRefundAmount: ["直播间退款金额", "currency", "来源值"],
  qianchuanViewers: ["观看人数", "counter", "来源值"],
  qianchuanExposureCount: ["曝光次数", "counter", "来源值"],
  qianchuanOnlineViewers: ["下播/接播前在线", "counter", "实时数据"],
  qianchuanProductExposure: ["商品曝光次数", "counter", "来源值"],
  qianchuanProductClicks: ["商品点击次数", "counter", "来源值"],
  qianchuanNewFans: ["新增粉丝数", "counter", "来源值"],
  qianchuanExposureViewRate: ["曝光观看率", "percent", "系统计算"],
  qianchuanViewConversionRate: ["观看成交转化率", "percent", "系统计算"],
  qianchuanProductClickRate: ["商品点击率", "percent", "系统计算"],
  qianchuanFanConversionRate: ["粉丝转化率", "percent", "系统计算"],
  qianchuanShareRate: ["分享率", "percent", "系统计算"],
  qianchuanPaymentRoi: ["整体支付 ROI", "ratio", "系统计算"],
  qianchuanNetRevenueRoi: ["净成交 ROI", "ratio", "系统计算"],
  qianchuanGpm: ["千次观看成交金额", "currency", "系统计算"],
  qianchuanCostPerThousandExposure: ["千次曝光成本", "currency", "系统计算"],
  qianchuanAverageOrderValue: ["整体成交客单价", "currency", "系统计算"],
  qianchuanNetAverageOrderValue: ["净成交客单价", "currency", "系统计算"],
  qianchuanRefundRate1h: ["1 小时内退款率", "percent", "系统计算"],
  qianchuanLiveRefundRate: ["直播间退款率", "percent", "系统计算"],
  qianchuanTotalOrderCost: ["整体成交订单成本", "currency", "系统计算"],
  qianchuanNetOrderCost: ["净成交订单成本", "currency", "系统计算"],
  qianchuanComments: ["评论次数", "counter", "来源值"],
  qianchuanShares: ["分享次数", "counter", "来源值"],
  qianchuanTips: ["打赏次数", "counter", "来源值"],
  qianchuanCouponAmount: ["券补贴", "currency", "来源值"],
  qianchuanPlatformSubsidy: ["平台补贴", "currency", "来源值"],
  qianchuanPreSaleEstimate: ["预售预估", "currency", "来源值"],
  qianchuanHourlyGmv: ["每小时整体成交金额", "currency", "系统计算"],
  qianchuanHourlyNetRevenue: ["每小时净成交金额", "currency", "系统计算"],
  qianchuanHourlySpend: ["每小时消耗", "currency", "系统计算"],
  qianchuanHourlyExposure: ["每小时曝光", "counter", "系统计算"],
  qianchuanHourlyViewers: ["每小时观看", "counter", "系统计算"],
  qianchuanHourlyOrders: ["每小时整体成交订单数", "counter", "系统计算"],
  qianchuanHourlyNetOrders: ["每小时净成交订单数", "counter", "系统计算"],
};

function number(value, digits = 0) {
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatMetric(metric, fallbackKey) {
  const value = metric?.value;
  if (!Number.isFinite(value)) return "待补录";
  const kind = metric?.kind || METRIC_META[fallbackKey]?.[1] || "counter";
  if (kind === "currency") return `¥${number(value, Math.abs(value) % 1 ? 2 : 0)}`;
  if (kind === "percent") return `${number(value, 2)}%`;
  if (kind === "ratio") return number(value, 2);
  return number(value, Math.abs(value) % 1 ? 2 : 0);
}

function minuteLabel(value) {
  if (!Number.isFinite(value)) return "--:--";
  const normalized = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

function timeRange(startMinute, endMinute) {
  const suffix = Number(endMinute) >= 1440 ? " 次日" : "";
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}${suffix}`;
}

function displayDate(date) {
  const [, , month, day] = String(date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  return month && day ? `${month}/${day}` : date || "日期未确认";
}

function flattenedChains(data) {
  return (data?.accounts || []).flatMap((account) =>
    (account.dates || []).flatMap((date) =>
      (date.chains || []).map((chain) => ({
        ...chain,
        accountName: account.accountName || chain.accountName || "账号未确认",
        roomName: account.roomName || chain.roomName || "直播间未确认",
        businessDate: date.businessDate || chain.businessDate || "",
      }))
    )
  );
}

function selectionLabel(chain) {
  return `${chain.accountName} · ${displayDate(chain.businessDate)} · ${timeRange(chain.startMinute, chain.endMinute)}`;
}

function chainsForSelection(chains, selectedIds) {
  const byId = new Map(chains.map((chain) => [chain.chainId, chain]));
  return selectedIds.map((id) => byId.get(id)).filter(Boolean);
}

function coverageLabel(coverage = {}) {
  const labels = [
    ["included", "已纳入"],
    ["pending", "待补录"],
    ["needs_review", "待核对"],
    ["missing_source", "缺少来源"],
  ];
  return labels
    .filter(([key]) => Number(coverage[key]) > 0)
    .map(([key, label]) => `${label} ${coverage[key]}`)
    .join(" · ");
}

function metricsForGroup(source, group) {
  return group.fields.map((key) => {
    const [label, kind, origin] = METRIC_META[key] || [key, "counter", "来源值"];
    return { key, label, kind, origin };
  });
}

function hostSequence(chain) {
  const names = (chain.hostSessions || [])
    .map((session) => String(session.hostName || "").trim())
    .filter(Boolean);
  return names.length ? names.join(" → ") : "主播未确认";
}

const INLINE_CHAIN_LIMIT = 12;
const CHAIN_MAP_START_MINUTE = 6 * 60;
const CHAIN_MAP_END_MINUTE = 26 * 60;
const CHAIN_MAP_TICKS = [6, 9, 12, 15, 18, 21, 24, 26].map((hour) => hour * 60);

function displayDateWithWeekday(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return displayDate(value);
  return `${displayDate(value)} 周${["日", "一", "二", "三", "四", "五", "六"][date.getDay()]}`;
}

function chainMapPosition(minute) {
  const numeric = Number(minute);
  if (!Number.isFinite(numeric)) return 0;
  const bounded = Math.max(CHAIN_MAP_START_MINUTE, Math.min(CHAIN_MAP_END_MINUTE, numeric));
  return ((bounded - CHAIN_MAP_START_MINUTE) / (CHAIN_MAP_END_MINUTE - CHAIN_MAP_START_MINUTE)) * 100;
}

function chainMapWidth(startMinute, endMinute) {
  return Math.max(3, chainMapPosition(endMinute) - chainMapPosition(startMinute));
}

function timelineHostSessions(chain) {
  const sessions = (chain.hostSessions || []).filter((session) => (
    Number.isFinite(session.startMinute) && Number.isFinite(session.endMinute)
  ));
  if (sessions.length) return sessions;
  return [{
    hostSessionId: `${chain.chainId}:fallback`,
    hostName: hostSequence(chain),
    startMinute: chain.startMinute,
    endMinute: chain.endMinute,
  }];
}

function summaryState(coverage = {}) {
  const included = Number(coverage.included || 0);
  const partial = Number(coverage.pending || 0) + Number(coverage.needs_review || 0) + Number(coverage.missing_source || 0);
  return partial ? `已纳入 ${included} · 待补 ${partial}` : `已纳入 ${included}`;
}

function SummaryMatrix({ summary, source, group, onGroupChange }) {
  const groups = METRICS[source] || METRICS.live;
  const activeGroup = groups.find((item) => item.id === group) || groups[0];
  const fields = metricsForGroup(source, activeGroup);
  const roomTotal = summary?.roomTotal || {};
  const accounts = summary?.accountTotals || [];

  return (
    <section className="comparison-panel comparison-summary-matrix" aria-labelledby="comparison-summary-title">
      <header className="comparison-panel-head">
        <div>
          <h2 id="comparison-summary-title">账号汇总对比</h2>
          <p>当前日期与直播间范围内的总值；比率和每小时指标由后端按总基础值重算。</p>
        </div>
        <span className="comparison-counter">{accounts.length} 个账号</span>
      </header>
      <nav className="comparison-field-tabs" aria-label="汇总指标分组">
        {groups.map((item) => (
          <button key={item.id} type="button" className={item.id === activeGroup.id ? "is-active" : ""} onClick={() => onGroupChange(item.id)}>
            {item.label}<span>{item.fields.length}</span>
          </button>
        ))}
      </nav>
      <div className="comparison-matrix-scroll">
        <table className="comparison-matrix comparison-summary-table">
          <thead>
            <tr>
              <th scope="col">指标</th>
              <th scope="col" className="is-room-total">
                <strong>直播间总计</strong>
                <span>{summaryState(roomTotal.coverage)} · {roomTotal.chainCount || 0} 条直播链</span>
              </th>
              {accounts.map((account) => (
                <th key={account.accountName} scope="col">
                  <strong>{account.accountName || "账号未确认"}</strong>
                  <span>{summaryState(account.coverage)} · {account.chainCount || 0} 条直播链</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const roomMetric = roomTotal.metrics?.[field.key];
              return (
                <tr key={field.key}>
                  <th scope="row"><strong>{field.label}</strong><span>{field.origin}</span></th>
                  <td className={Number.isFinite(roomMetric?.value) ? "is-room-total" : "is-missing"}>
                    {formatMetric(roomMetric || { kind: field.kind }, field.key)}
                  </td>
                  {accounts.map((account) => {
                    const metric = account.metrics?.[field.key];
                    return <td key={account.accountName} className={Number.isFinite(metric?.value) ? "" : "is-missing"}>{formatMetric(metric || { kind: field.kind }, field.key)}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <footer>直播与千川分别按各自来源汇总；缺值保持“待补录”，不会跨来源补齐。</footer>
    </section>
  );
}

function CompactChainSelector({ chains, accounts, selectedIds, onSelect }) {
  const [accountFilter, setAccountFilter] = useState("all");
  const visibleChains = accountFilter === "all"
    ? chains
    : chains.filter((chain) => chain.accountName === accountFilter);
  const dates = visibleChains.reduce((groups, chain) => {
    const key = chain.businessDate || "未确认日期";
    groups.set(key, [...(groups.get(key) || []), chain]);
    return groups;
  }, new Map());

  return (
    <div className="comparison-chain-selector">
      <nav className="comparison-chain-filter" aria-label="按账号缩窄直播链">
        <button type="button" className={accountFilter === "all" ? "is-active" : ""} onClick={() => setAccountFilter("all")}>全部账号 <span>{chains.length}</span></button>
        {accounts.map((account) => {
          const name = account.accountName || "账号未确认";
          const count = chains.filter((chain) => chain.accountName === name).length;
          if (!count) return null;
          return <button key={name} type="button" className={accountFilter === name ? "is-active" : ""} onClick={() => setAccountFilter(name)}>{name} <span>{count}</span></button>;
        })}
      </nav>
      <div className="comparison-chain-options" role="listbox" aria-multiselectable="true">
        {[...dates.entries()].map(([businessDate, dateChains]) => (
          <section key={businessDate} className="comparison-chain-date-group">
            <h3>{displayDateWithWeekday(businessDate)} <span>{dateChains.length} 条</span></h3>
            {dateChains.map((chain) => {
            const isSelected = selectedIds.includes(chain.chainId);
            const confirmed = chain.topologyStatus === "confirmed";
            return (
              <button
                key={chain.chainId}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`comparison-chain-option ${isSelected ? "is-selected" : ""}`}
                onClick={() => onSelect(chain.chainId)}
              >
                <span className="comparison-chain-option-check" aria-hidden="true">{isSelected ? "✓" : ""}</span>
                <span className="comparison-chain-option-main">
                  <strong>{chain.accountName} · {timeRange(chain.startMinute, chain.endMinute)}</strong>
                  <small>{hostSequence(chain)} · {confirmed ? `实际续播 ${chain.segments?.length || 1} 段` : "独立开播 / 关系待确认"}</small>
                </span>
                <span className={confirmed ? "is-confirmed" : ""}>{confirmed ? "已确认" : "待确认"}</span>
              </button>
            );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}

function InlineChainMap({ chains, selectedIds, onSelect }) {
  const orderedChains = [...chains].sort((left, right) => (
    String(left.businessDate).localeCompare(String(right.businessDate))
    || String(left.accountName).localeCompare(String(right.accountName))
    || Number(left.startMinute) - Number(right.startMinute)
  ));
  const rows = orderedChains.reduce((groups, chain) => {
    const key = `${chain.businessDate}\u0000${chain.accountName}`;
    const row = groups.get(key) || {
      businessDate: chain.businessDate,
      accountName: chain.accountName,
      chains: [],
    };
    row.chains.push(chain);
    groups.set(key, row);
    return groups;
  }, new Map());

  return (
    <div className="comparison-chain-map" role="listbox" aria-label="当前范围的连续直播链" aria-multiselectable="true">
      <div className="comparison-chain-map-axis" aria-hidden="true">
        <span>账号 / 日期</span>
        <div>
          {CHAIN_MAP_TICKS.map((tick) => (
            <span key={tick} style={{ left: `${chainMapPosition(tick)}%` }}>{tick === 26 * 60 ? "次日 02:00" : minuteLabel(tick)}</span>
          ))}
        </div>
      </div>
      {[...rows.values()].map((row) => (
        <div className="comparison-chain-map-row" key={`${row.businessDate}:${row.accountName}`}>
          <div className="comparison-chain-map-row-label">
            <strong>{displayDateWithWeekday(row.businessDate)}</strong>
            <span>{row.accountName || "账号未确认"}</span>
          </div>
          <div className="comparison-chain-map-track">
            {CHAIN_MAP_TICKS.map((tick) => <i key={tick} style={{ left: `${chainMapPosition(tick)}%` }} />)}
            {row.chains.map((chain) => {
              const isSelected = selectedIds.includes(chain.chainId);
              const sessions = timelineHostSessions(chain);
              const showHostSegments = isSelected && sessions.length > 1;
              return (
                <button
                  key={chain.chainId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  title={`${selectionLabel(chain)} · ${hostSequence(chain)}`}
                  className={`comparison-chain-map-block ${isSelected ? "is-selected" : ""} ${chain.topologyStatus === "confirmed" ? "is-confirmed" : "is-unconfirmed"}`}
                  style={{ left: `${chainMapPosition(chain.startMinute)}%`, width: `${chainMapWidth(chain.startMinute, chain.endMinute)}%` }}
                  onClick={() => onSelect(chain.chainId)}
                >
                  {showHostSegments ? sessions.map((session, index) => {
                    const duration = Math.max(1, Number(chain.endMinute) - Number(chain.startMinute));
                    const left = ((Number(session.startMinute) - Number(chain.startMinute)) / duration) * 100;
                    const width = ((Number(session.endMinute) - Number(session.startMinute)) / duration) * 100;
                    return <span key={session.hostSessionId || `${chain.chainId}:${index}`} className="comparison-chain-map-host" style={{ left: `${Math.max(0, left)}%`, width: `${Math.max(8, width)}%` }}>{session.hostName || "主播未确认"}</span>;
                  }) : <span>{hostSequence(chain)} · {timeRange(chain.startMinute, chain.endMinute)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <footer><span className="is-selected">■ 已选择</span><span>□ 独立开播 / 关系待确认</span><span>点击场次加入或移出对比</span></footer>
    </div>
  );
}

function AccountDetails({ accounts, chains, selectedIds, onSelect, onClear, notice }) {
  const selected = chainsForSelection(chains, selectedIds);
  const useInlineMap = chains.length > 0 && chains.length <= INLINE_CHAIN_LIMIT;

  return (
    <section className="comparison-panel comparison-account-details" aria-labelledby="comparison-account-details-title">
      <header className="comparison-panel-head">
        <div>
          <h2 id="comparison-account-details-title">连续直播链</h2>
          <p>{useInlineMap ? "当前范围链量较少，直接按账号、日期和真实时段展示；可跨账号手动选择对比。" : "当前范围链量较多，默认显示全部账号的紧凑列表；需要时再按账号缩窄。"}</p>
        </div>
        <div className="comparison-picker-actions">
          <span className="comparison-counter">{selected.length} / 4 场次对比</span>
          {selected.length ? <button type="button" className="comparison-button" onClick={onClear}>清空场次</button> : null}
        </div>
      </header>
      {!chains.length ? <p className="comparison-account-empty">当前范围没有可选择的连续直播链。</p> : (
        useInlineMap
          ? <InlineChainMap chains={chains} selectedIds={selectedIds} onSelect={onSelect} />
          : <CompactChainSelector chains={chains} accounts={accounts} selectedIds={selectedIds} onSelect={onSelect} />
      )}
      {notice ? <p className="comparison-picker-notice" role="status">{notice}</p> : null}
    </section>
  );
}

function ReviewAuditTrail({ review }) {
  const fields = new Map((review?.metricRegistry?.fields || []).map((field) => [field.key, field]));
  const continuation = Object.entries(review?.continuationAudits || {}).map(([key, audit]) => ({ key, audit, type: "continuation" }));
  const corrections = Object.entries(review?.legacyCorrectionAudits || {}).map(([key, audit]) => ({ key, audit, type: "correction" }));
  const entries = [...corrections, ...continuation];

  if (!entries.length) {
    return <p className="comparison-audit-empty">本数据单没有修正或接播扣减审计项。</p>;
  }

  const readable = (value, kind) => {
    const candidate = value && typeof value === "object" ? value.value : value;
    return Number.isFinite(Number(candidate))
      ? formatMetric({ value: Number(candidate), kind }, "")
      : "-";
  };

  return (
    <div className="comparison-audit-grid">
      {entries.map(({ key, audit, type }) => {
        const field = fields.get(key);
        const values = type === "correction"
          ? [["OCR 原值", audit.originalValue], ["修正值", audit.correctedValue], ["前序值", audit.predecessorValue], ["系统计算值", audit.calculatedValue]]
          : [["本场累计值", audit.sourceValue], ["前序值", audit.predecessorValue], ["系统计算值", audit.calculatedValue]];
        return (
          <article key={`${type}:${key}`} className={`comparison-audit-card ${type === "correction" ? "is-correction" : ""}`}>
            <strong>{field?.label || key}</strong>
            <span>{type === "correction" ? "已修正" : "接播扣减"}</span>
            <p>{values.map(([label, value]) => `${label} ${readable(value, field?.kind)}`).join(" → ")}</p>
          </article>
        );
      })}
    </div>
  );
}

function ChainEvidence({ chain, source }) {
  const sheets = (chain.segments || []).filter((sheet) => Number.isInteger(sheet.sourceSheetId));
  const [selectedSheetId, setSelectedSheetId] = useState(sheets[0]?.sourceSheetId || null);
  const [audit, setAudit] = useState({ status: "idle", review: null, error: "" });

  useEffect(() => {
    setSelectedSheetId(sheets[0]?.sourceSheetId || null);
    setAudit({ status: "idle", review: null, error: "" });
  }, [chain.chainId]); // A different chain is a different audit context.

  const selectedSheet = sheets.find((sheet) => sheet.sourceSheetId === selectedSheetId) || sheets[0] || null;

  async function loadAudit() {
    if (!selectedSheet || audit.status === "loading") return;
    setAudit({ status: "loading", review: null, error: "" });
    try {
      const response = await fetchComparisonSheetReview(source, selectedSheet.sourceSheetId);
      setAudit({ status: "ready", review: response?.data || response, error: "" });
    } catch (error) {
      setAudit({ status: "error", review: null, error: error?.message || "审计读取失败" });
    }
  }

  return (
    <section className="comparison-evidence" aria-label="来源数据单与审计证据">
      <div className="comparison-evidence-mark">链</div>
      <div className="comparison-evidence-copy">
        <strong>{selectionLabel(chain)}</strong>
        <span>{chain.topologyStatus === "confirmed" ? `实际续播 ${chain.segments?.length || 0} 段；${coverageLabel(chain.coverage) || "暂无已确认来源值"}` : "续播关系待确认；保留单场证据，不按时间自动合并。"}</span>
      </div>
      <button type="button" className="comparison-button" onClick={loadAudit} disabled={!selectedSheet || audit.status === "loading"}>
        {audit.status === "loading" ? <LoaderCircle size={15} className="animate-spin" /> : <ExternalLink size={15} />}
        查看审计与数据单
      </button>
      {sheets.length > 1 ? (
        <div className="comparison-evidence-sheets">
          {sheets.map((sheet) => (
            <button
              key={sheet.sourceSheetId}
              type="button"
              className={sheet.sourceSheetId === selectedSheet?.sourceSheetId ? "is-selected" : ""}
              onClick={() => {
                setSelectedSheetId(sheet.sourceSheetId);
                setAudit({ status: "idle", review: null, error: "" });
              }}
            >
              数据单 #{sheet.sourceSheetId} · {timeRange(sheet.startMinute, sheet.endMinute)}
            </button>
          ))}
        </div>
      ) : null}
      {audit.status === "error" ? <p role="alert" className="comparison-audit-error">审计链未能读取：{audit.error}</p> : null}
      {audit.status === "ready" ? <ReviewAuditTrail review={audit.review} /> : null}
    </section>
  );
}

function SessionComparisonMatrix({ selected, source, group, onGroupChange, compareMode = "chains", parentChain = null }) {
  const groups = METRICS[source] || METRICS.live;
  const activeGroup = groups.find((item) => item.id === group) || groups[0];
  const fields = metricsForGroup(source, activeGroup);
  const isHostComparison = compareMode === "hosts";
  const isSingleChain = compareMode === "single";
  const titleId = isHostComparison ? "comparison-host-matrix-title" : (isSingleChain ? "comparison-single-matrix-title" : "comparison-matrix-title");

  return (
    <section className="comparison-panel comparison-matrix-panel" aria-labelledby={titleId}>
      <header className="comparison-panel-head">
        <div>
          <h2 id={titleId}>{isHostComparison ? "链内主播时段对比" : (isSingleChain ? "单场数据" : "场次对比")} · {activeGroup.label}</h2>
          <p>{isHostComparison ? "同一条连续直播链内，各主播时段的当前来源指标。" : (isSingleChain ? "当前连续直播链的来源字段与系统衍生指标。" : (source === "live" ? "直播数据单字段与系统衍生指标。" : "千川数据单字段与系统衍生指标。"))}</p>
        </div>
        <span className="comparison-counter">{fields.length} 个字段</span>
      </header>
      <div className="comparison-selection-strip" aria-label="当前对比场次">
        <span>{isHostComparison ? "当前直播链" : (isSingleChain ? "当前场次" : "比较场次")}</span>
        {isHostComparison
          ? <span><em>链</em>{selectionLabel(parentChain || {})}</span>
          : selected.map((chain, index) => <span key={chain.chainId}><em>{String(index + 1).padStart(2, "0")}</em>{selectionLabel(chain)}</span>)}
      </div>
      <nav className="comparison-field-tabs" aria-label="指标分组">
        {groups.map((item) => (
          <button key={item.id} type="button" className={item.id === activeGroup.id ? "is-active" : ""} onClick={() => onGroupChange(item.id)}>
            {item.label}<span>{item.fields.length}</span>
          </button>
        ))}
      </nav>
      <div className="comparison-matrix-scroll">
        <table className="comparison-matrix">
          <thead>
            <tr>
              <th scope="col">指标</th>
              {selected.map((chain) => (
                <th key={chain.chainId} scope="col">
                  <strong>{chain.accountName} · {timeRange(chain.startMinute, chain.endMinute)}</strong>
                  <span>{isHostComparison ? (chain.identityStatus === "identity_unresolved" ? "身份待确认" : "当前来源时段") : `${displayDate(chain.businessDate)} · ${chain.topologyStatus === "confirmed" ? `续播 ${chain.segments?.length || 1} 段` : "独立/待确认"}`}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field.key}>
                <th scope="row"><strong>{field.label}</strong><span>{field.origin}</span></th>
                {selected.map((chain) => {
                  const metric = chain.metrics?.[field.key];
                  const missing = !Number.isFinite(metric?.value);
                  return (
                    <td key={chain.chainId} className={missing ? "is-missing" : ""}>
                      {formatMetric(metric || { kind: field.kind }, field.key)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer>{isHostComparison ? "仅比较该条直播链内的主播时段；指标来自当前来源，不跨来源补齐。" : (isSingleChain ? "当前链的所有数值由当前来源的后端聚合返回；缺值显示“待补录”，不以 0 补齐，也不跨来源回填。" : "所有数值由当前来源的后端聚合返回；缺值显示“待补录”，不以 0 补齐，也不跨来源回填。")}</footer>
    </section>
  );
}

function HostSessionComparisonMatrix({ chain, source, group, onGroupChange }) {
  const sessions = (chain.hostSessions || []).filter((session) => (
    Number.isFinite(session.startMinute) && Number.isFinite(session.endMinute)
  ));
  if (sessions.length < 2) return null;

  const hostPeriods = sessions.map((session, index) => ({
    ...chain,
    chainId: `${chain.chainId}:host:${session.hostSessionId || index}`,
    accountName: session.hostName || "主播未确认",
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    identityStatus: session.identityStatus,
    metrics: session.metrics,
  }));

  return <SessionComparisonMatrix selected={hostPeriods} source={source} group={group} onGroupChange={onGroupChange} compareMode="hosts" parentChain={chain} />;
}

function SingleChainMatrix({ chain, source, group, onGroupChange }) {
  return <SessionComparisonMatrix selected={[chain]} source={source} group={group} onGroupChange={onGroupChange} compareMode="single" />;
}

/**
 * 对比页以范围与账号汇总为主，场次链只承担细粒度比较和审计证据。
 * 组件不在浏览器中合并链、重算指标或解释异常。
 */
export function LiveComparisonWorkspace({ data }) {
  const chains = useMemo(() => flattenedChains(data), [data]);
  const accounts = data?.accounts || [];
  const availableIds = useMemo(() => chains.map((chain) => chain.chainId).join("|"), [chains]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [groupId, setGroupId] = useState("business");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const available = chains.map((chain) => chain.chainId);
    // 范围切换后只保留仍在当前返回集中的用户显式选择，绝不自动把多日场次塞进对比。
    setSelectedIds((current) => current.filter((id) => available.includes(id)).slice(0, 4));
    setGroupId("business");
    setNotice("");
  }, [availableIds]);

  const selected = chainsForSelection(chains, selectedIds);
  const focused = selected[0] || null;

  function handleSelect(chainId) {
    setSelectedIds((current) => {
      if (current.includes(chainId)) {
        setNotice("");
        return current.filter((id) => id !== chainId);
      }
      if (current.length >= 4) {
        setNotice("一次最多对比 4 条直播链。");
        return current;
      }
      setNotice("");
      return [...current, chainId];
    });
  }

  if (!chains.length) return null;

  return (
    <div className="comparison-workspace">
      <SummaryMatrix
        summary={data.summary}
        source={data.source}
        group={groupId}
        onGroupChange={setGroupId}
      />
      <AccountDetails
        accounts={accounts}
        chains={chains}
        selectedIds={selectedIds}
        onSelect={handleSelect}
        onClear={() => {
          setSelectedIds([]);
          setNotice("");
        }}
        notice={notice}
      />
      {selected.length >= 2 ? <SessionComparisonMatrix selected={selected} source={data.source} group={groupId} onGroupChange={setGroupId} /> : null}
      {selected.length === 1 ? <SingleChainMatrix chain={selected[0]} source={data.source} group={groupId} onGroupChange={setGroupId} /> : null}
      {selected.length === 1 ? <HostSessionComparisonMatrix chain={selected[0]} source={data.source} group={groupId} onGroupChange={setGroupId} /> : null}
      {focused ? <ChainEvidence key={focused.chainId} chain={focused} source={data.source} /> : null}
    </div>
  );
}
