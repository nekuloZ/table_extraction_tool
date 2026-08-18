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
      fields: ["qianchuanGmv", "qianchuanNetRevenue", "qianchuanSpend", "qianchuanTotalDealOrders", "qianchuanNetDealOrders", "qianchuanRefundAmount1h", "qianchuanLiveRefundAmount"],
    },
    {
      id: "traffic",
      label: "流量与转化",
      fields: ["qianchuanViewers", "qianchuanExposureCount", "qianchuanProductExposure", "qianchuanProductClicks", "qianchuanNewFans", "qianchuanExposureViewRate", "qianchuanViewConversionRate", "qianchuanProductClickRate", "qianchuanFanConversionRate"],
    },
    {
      id: "efficiency",
      label: "效率与成本",
      fields: ["qianchuanPaymentRoi", "qianchuanNetRevenueRoi", "qianchuanGpm", "qianchuanCostPerThousandExposure", "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue", "qianchuanRefundRate1h", "qianchuanLiveRefundRate"],
    },
    {
      id: "extra",
      label: "扩展字段",
      fields: ["qianchuanComments", "qianchuanShares", "qianchuanTips", "qianchuanCouponAmount", "qianchuanPlatformSubsidy", "qianchuanPreSaleEstimate"],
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
  qianchuanNetRevenue: ["净成交金额", "currency", "来源值"],
  qianchuanSpend: ["整体消耗", "currency", "来源值"],
  qianchuanTotalDealOrders: ["整体成交订单数", "counter", "来源值"],
  qianchuanNetDealOrders: ["净成交订单数", "counter", "来源值"],
  qianchuanRefundAmount1h: ["1 小时内退款金额", "currency", "来源值"],
  qianchuanLiveRefundAmount: ["直播间退款金额", "currency", "来源值"],
  qianchuanViewers: ["观看人数", "counter", "来源值"],
  qianchuanExposureCount: ["曝光次数", "counter", "来源值"],
  qianchuanProductExposure: ["商品曝光次数", "counter", "来源值"],
  qianchuanProductClicks: ["商品点击次数", "counter", "来源值"],
  qianchuanNewFans: ["新增粉丝数", "counter", "来源值"],
  qianchuanExposureViewRate: ["曝光观看率", "percent", "系统计算"],
  qianchuanViewConversionRate: ["观看成交转化率", "percent", "系统计算"],
  qianchuanProductClickRate: ["商品点击率", "percent", "系统计算"],
  qianchuanFanConversionRate: ["粉丝转化率", "percent", "系统计算"],
  qianchuanPaymentRoi: ["整体支付 ROI", "ratio", "系统计算"],
  qianchuanNetRevenueRoi: ["净成交 ROI", "ratio", "系统计算"],
  qianchuanGpm: ["千次观看成交金额", "currency", "系统计算"],
  qianchuanCostPerThousandExposure: ["千次曝光成本", "currency", "系统计算"],
  qianchuanAverageOrderValue: ["整体成交客单价", "currency", "系统计算"],
  qianchuanNetAverageOrderValue: ["净成交客单价", "currency", "系统计算"],
  qianchuanRefundRate1h: ["1 小时内退款率", "percent", "系统计算"],
  qianchuanLiveRefundRate: ["直播间退款率", "percent", "系统计算"],
  qianchuanComments: ["评论次数", "counter", "来源值"],
  qianchuanShares: ["分享次数", "counter", "来源值"],
  qianchuanTips: ["打赏次数", "counter", "来源值"],
  qianchuanCouponAmount: ["券补贴", "currency", "来源值"],
  qianchuanPlatformSubsidy: ["平台补贴", "currency", "来源值"],
  qianchuanPreSaleEstimate: ["预售预估", "currency", "来源值"],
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

function ChainPicker({ chains, selectedIds, onSelect, onClear, notice }) {
  const [isOpen, setIsOpen] = useState(false);
  const selected = chainsForSelection(chains, selectedIds);
  const dates = useMemo(() => {
    const groups = new Map();
    for (const chain of chains) {
      const date = chain.businessDate || "日期未确认";
      groups.set(date, [...(groups.get(date) || []), chain]);
    }
    return [...groups.entries()].map(([date, entries]) => ({
      date,
      chains: entries.sort((left, right) =>
        left.accountName.localeCompare(right.accountName, "zh-CN") || left.startMinute - right.startMinute
      ),
    }));
  }, [chains]);

  return (
    <section className="comparison-panel comparison-chain-picker" aria-labelledby="comparison-chain-picker-title">
      <header className="comparison-panel-head">
        <div>
          <h2 id="comparison-chain-picker-title">对比场次</h2>
          <p>按实际续播关系分链；选择 2–4 条后并列对比。</p>
        </div>
        <div className="comparison-picker-actions">
          <span className="comparison-counter">{selected.length} / {chains.length} 已选</span>
          {selected.length ? <button type="button" className="comparison-button" onClick={onClear}>清空</button> : null}
          <button
            type="button"
            className="comparison-button is-primary"
            aria-expanded={isOpen}
            aria-controls="comparison-chain-options"
            onClick={() => setIsOpen((value) => !value)}
          >
            {isOpen ? "收起场次" : "选择场次"}
          </button>
        </div>
      </header>
      <div className="comparison-picker-summary" aria-live="polite">
        {selected.length ? selected.map((chain, index) => (
          <button key={chain.chainId} type="button" onClick={() => onSelect(chain.chainId)}>
            <em>{String(index + 1).padStart(2, "0")}</em>
            <span>{selectionLabel(chain)}</span>
            <i aria-label="移除该场次">×</i>
          </button>
        )) : <p>尚未选择场次。先选 2 条直播链，才显示指标对比。</p>}
      </div>
      {notice ? <p className="comparison-picker-notice" role="status">{notice}</p> : null}
      {isOpen ? (
        <div id="comparison-chain-options" className="comparison-chain-options" role="listbox" aria-multiselectable="true">
          {dates.map(({ date, chains: dateChains }) => (
            <section key={date} className="comparison-chain-date-group">
              <h3>{displayDate(date)}</h3>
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
      ) : null}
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

function Matrix({ selected, source, group, onGroupChange }) {
  const groups = METRICS[source] || METRICS.live;
  const activeGroup = groups.find((item) => item.id === group) || groups[0];
  const fields = metricsForGroup(source, activeGroup);

  return (
    <section className="comparison-panel comparison-matrix-panel" aria-labelledby="comparison-matrix-title">
      <header className="comparison-panel-head">
        <div>
          <h2 id="comparison-matrix-title">{activeGroup.label}</h2>
          <p>{source === "live" ? "直播数据单字段与系统衍生指标。" : "千川数据单字段与系统衍生指标。"}</p>
        </div>
        <span className="comparison-counter">{fields.length} 个字段</span>
      </header>
      <div className="comparison-selection-strip" aria-label="当前对比场次">
        <span>比较场次</span>
        {selected.map((chain, index) => <span key={chain.chainId}><em>{String(index + 1).padStart(2, "0")}</em>{selectionLabel(chain)}</span>)}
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
                  <span>{displayDate(chain.businessDate)} · {chain.topologyStatus === "confirmed" ? `续播 ${chain.segments?.length || 1} 段` : "独立/待确认"}</span>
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
      <footer>所有数值由当前来源的后端聚合返回；缺值显示“待补录”，不以 0 补齐，也不跨来源回填。</footer>
    </section>
  );
}

/**
 * 方案 C 的对比工作面：先选择真实续播链，再并列对照来源隔离的字段，最后按需打开数据单审计。
 * 组件不在浏览器中合并链、重算指标或解释异常。
 */
export function LiveComparisonWorkspace({ data }) {
  const chains = useMemo(() => flattenedChains(data), [data]);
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
      <ChainPicker
        chains={chains}
        selectedIds={selectedIds}
        onSelect={handleSelect}
        onClear={() => {
          setSelectedIds([]);
          setNotice("");
        }}
        notice={notice}
      />
      {selected.length >= 2 ? <Matrix selected={selected} source={data.source} group={groupId} onGroupChange={setGroupId} /> : null}
      {focused ? <ChainEvidence key={focused.chainId} chain={focused} source={data.source} /> : null}
    </div>
  );
}
