import { useMemo } from "react";
import { METRICS, METRIC_META, formatMetric } from "../comparisonMetricSchema";
import { displayDate, selectionLabel, timeRange } from "../workspaceModel";

function metricsForGroup(group) {
  return group.fields.map((key) => {
    const [label, kind, origin] = METRIC_META[key] || [key, "counter", "来源值"];
    return { key, label, kind, origin };
  });
}

function hostPeriodsForChain(chain) {
  const sessions = (chain?.hostSessions || []).filter((session) => (
    Number.isFinite(session.startMinute) && Number.isFinite(session.endMinute)
  ));
  return sessions.map((session, index) => ({
    ...chain,
    chainId: `${chain.chainId}:host:${session.hostSessionId || index}`,
    accountName: session.hostName || "主播未确认",
    startMinute: session.startMinute,
    endMinute: session.endMinute,
    identityStatus: session.identityStatus,
    metrics: session.metrics,
  }));
}

function selectedChainsForMode({ mode, chains, chain }) {
  if (mode === "single") return chain ? [chain] : [];
  if (mode === "host-sessions") return hostPeriodsForChain(chain);
  return chains || [];
}

export default function ChainMetricMatrix({ mode, chains, chain, source, group, onGroupChange }) {
  const selected = useMemo(
    () => selectedChainsForMode({ mode, chains, chain }),
    [mode, chains, chain]
  );
  const groups = METRICS[source] || METRICS.live;
  const activeGroup = groups.find((item) => item.id === group) || groups[0];
  const fields = useMemo(() => metricsForGroup(activeGroup), [activeGroup]);
  const isHostComparison = mode === "host-sessions";
  const isSingleChain = mode === "single";
  const titleId = isHostComparison ? "comparison-host-matrix-title" : (isSingleChain ? "comparison-single-matrix-title" : "comparison-matrix-title");

  if (!selected.length || (isHostComparison && selected.length < 2)) return null;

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
          ? <span><em>链</em>{selectionLabel(chain)}</span>
          : selected.map((item, index) => <span key={item.chainId}><em>{String(index + 1).padStart(2, "0")}</em>{selectionLabel(item)}</span>)}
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
              {selected.map((item) => (
                <th key={item.chainId} scope="col">
                  <strong>{item.accountName} · {timeRange(item.startMinute, item.endMinute)}</strong>
                  <span>{isHostComparison ? (item.identityStatus === "identity_unresolved" ? "身份待确认" : "当前来源时段") : `${displayDate(item.businessDate)} · ${item.topologyStatus === "confirmed" ? `续播 ${item.segments?.length || 1} 段` : "独立/待确认"}`}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field.key}>
                <th scope="row"><strong>{field.label}</strong><span>{field.origin}</span></th>
                {selected.map((item) => {
                  const metric = item.metrics?.[field.key];
                  const missing = !Number.isFinite(metric?.value);
                  return (
                    <td key={item.chainId} className={missing ? "is-missing" : ""}>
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
