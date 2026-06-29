import { useMemo } from "react";

function sortRows(rows, sortKey, sortDirection) {
  if (!sortKey) return rows;
  return [...rows].sort((a, b) => {
    const av = a[sortKey];
    const bv = b[sortKey];
    if (!Number.isFinite(av) && !Number.isFinite(bv)) return 0;
    if (!Number.isFinite(av)) return 1;
    if (!Number.isFinite(bv)) return -1;
    return sortDirection === "asc" ? av - bv : bv - av;
  });
}

export default function DataTable({
  columns,
  rows,
  sortKey,
  sortDirection,
  onSort,
  emptyText = "暂无数据",
}) {
  const sortedRows = useMemo(
    () => sortRows(rows, sortKey, sortDirection),
    [rows, sortKey, sortDirection]
  );

  if (!rows.length) {
    return (
      <div className="rounded-xl border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-ed-border bg-ed-surface shadow-sm">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ed-surface-soft">
          <tr>
            {columns.map((col) => {
              const isSorted = sortKey === col.key;
              const sortClass = isSorted
                ? sortDirection === "asc"
                  ? "sort-asc"
                  : "sort-desc"
                : "";
              const canSort = Boolean(onSort) && col.sortable !== false;
              return (
                <th
                  key={col.key}
                  onClick={() => {
                    if (canSort) onSort(col.key);
                  }}
                  className={[
                    "whitespace-nowrap px-2 md:px-4 py-2 md:py-3 text-left text-xs font-semibold text-ed-ink-soft",
                    canSort ? "sortable" : "",
                    sortClass,
                  ].join(" ")}
                >
                  {col.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-ed-border">
          {sortedRows.map((row, rowIndex) => (
            <tr key={row.key ?? row.id ?? rowIndex} className="hover:bg-ed-surface-soft/50">
              {columns.map((col) => {
                const value = row[col.key];
                const formatted = col.format ? col.format(value, row) : value ?? "—";
                return (
                  <td
                    key={col.key}
                    className="whitespace-nowrap px-2 md:px-4 py-2 md:py-3 text-ed-ink font-mono"
                  >
                    {formatted}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
