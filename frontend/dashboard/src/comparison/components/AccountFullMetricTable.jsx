import { useMemo } from "react";
import { formatMetric } from "../comparisonMetricSchema";
import DataTable from "./DataTable";

function valueOf(entry) {
  return entry ? formatMetric(entry.metric, entry.key) : "—";
}

export default function AccountFullMetricTable({
  account,
  groups,
  groupId,
  rows,
  onGroupChange,
}) {
  const columns = useMemo(() => [
    {
      key: "left",
      label: "指标",
      width: 240,
      mono: false,
      format: (_value, row) => row.left?.label || "—",
    },
    {
      key: "leftValue",
      label: "数值",
      width: 180,
      align: "right",
      format: (_value, row) => valueOf(row.left),
    },
    {
      key: "right",
      label: "指标",
      width: 240,
      mono: false,
      format: (_value, row) => row.right?.label || "—",
    },
    {
      key: "rightValue",
      label: "数值",
      width: 180,
      align: "right",
      format: (_value, row) => valueOf(row.right),
    },
  ], []);

  return (
    <section className="comparison-full-metrics comparison-panel" aria-labelledby="comparison-full-metrics-title">
      <header className="comparison-full-metrics-head">
        <div>
          <h3 id="comparison-full-metrics-title">完整指标{account ? ` · ${account.accountName || "账号未确认"}` : ""}</h3>
          <p>按来源查看当前账号在所选周期内的全部指标。</p>
        </div>
        <nav className="comparison-account-metric-tabs" aria-label="账号完整指标分组">
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              className={group.id === groupId ? "is-active" : ""}
              onClick={() => onGroupChange?.(group.id)}
            >
              {group.label}
            </button>
          ))}
        </nav>
      </header>
      {account ? (
        <DataTable
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.key}
          emptyText="当前分组没有可展示指标"
        />
      ) : (
        <p className="comparison-account-empty">当前范围没有可展示的账号完整指标。</p>
      )}
    </section>
  );
}
