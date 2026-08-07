import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";

export function buildPlatformCategoryTree(rows = []) {
  const byId = new Map();
  rows.forEach((row) => {
    const nodes = Array.isArray(row?.platformCategoryNodes) ? row.platformCategoryNodes : [];
    nodes.forEach((node) => {
      const id = String(node?.id || "").trim();
      const name = String(node?.name || "").trim();
      if (!id || !name || byId.has(id)) return;
      byId.set(id, {
        id,
        name,
        parentId: String(node?.parentId || "").trim() || null,
        level: Number(node?.level) || 0,
      });
    });
  });

  const childrenByParentId = new Map();
  byId.forEach((node) => {
    const parentId = node.parentId && byId.has(node.parentId) ? node.parentId : null;
    const siblings = childrenByParentId.get(parentId) || [];
    siblings.push(node);
    childrenByParentId.set(parentId, siblings);
  });
  childrenByParentId.forEach((nodes) =>
    nodes.sort((left, right) => left.name.localeCompare(right.name, "zh-CN"))
  );

  function pathFor(nodeId) {
    const path = [];
    const seen = new Set();
    let current = byId.get(nodeId);
    while (current && !seen.has(current.id)) {
      path.unshift(current);
      seen.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : null;
    }
    return path;
  }

  return { byId, childrenByParentId, pathFor };
}

export function PlatformCategoryCascade({ rows = [], value = "", onChange }) {
  const [open, setOpen] = useState(false);
  const [trail, setTrail] = useState([]);
  const tree = useMemo(() => buildPlatformCategoryTree(rows), [rows]);
  const selectedPath = value && value !== "__unclassified__" ? tree.pathFor(value) : [];
  const selectedLabel = selectedPath.map((node) => node.name).join(" / ");

  useEffect(() => {
    if (!open) return;
    setTrail(selectedPath.map((node) => node.id));
  }, [open, value]); // trail intentionally resets only when the menu opens or selection changes.

  function selectNode(nodeId) {
    onChange(nodeId);
    setOpen(false);
  }

  function enterNode(nodeId) {
    setTrail(tree.pathFor(nodeId).map((node) => node.id));
  }

  const parentIds = [null, ...trail];
  const columns = parentIds
    .map((parentId) => tree.childrenByParentId.get(parentId) || [])
    .filter((nodes, index) => index === 0 || nodes.length);

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-9 min-w-40 max-w-72 items-center justify-between gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-left text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"
      >
        <span className="truncate">{value === "__unclassified__" ? "未归类（历史）" : selectedLabel || "全部平台类目"}</span>
        <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="选择平台类目"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
            }
          }}
          className="absolute right-0 z-30 mt-2 w-[min(44rem,calc(100vw-2rem))] rounded-xl border border-ed-border bg-ed-surface p-2 shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-ed-border px-2 pb-2">
            <p className="min-w-0 truncate text-xs text-ed-muted">{selectedLabel || "选择任一级平台类目，父级会包含其后代"}</p>
            <button
              type="button"
              onClick={() => selectNode("")}
              className="shrink-0 text-xs font-semibold text-ed-primary hover:underline"
            >
              清除筛选
            </button>
          </div>
          {columns.length ? (
            <div className="mt-2 flex max-h-72 flex-col overflow-auto sm:flex-row">
              {columns.map((nodes, columnIndex) => (
                <div key={parentIds[columnIndex] || "root"} className="min-w-44 border-b border-ed-border p-1 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
                  {nodes.map((node) => {
                    const hasChildren = (tree.childrenByParentId.get(node.id) || []).length > 0;
                    const selected = value === node.id;
                    return (
                      <div key={node.id} className="flex items-center rounded-md hover:bg-ed-surface-soft">
                        <button
                          type="button"
                          onClick={() => selectNode(node.id)}
                          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 px-2 text-left text-xs text-ed-ink"
                        >
                          <span className="truncate">{node.name}</span>
                          {selected ? <Check aria-label="已选" className="ml-auto h-3.5 w-3.5 shrink-0 text-ed-primary" /> : null}
                        </button>
                        {hasChildren ? (
                          <button
                            type="button"
                            aria-label={`展开 ${node.name}`}
                            onClick={() => enterNode(node.id)}
                            className="flex h-9 w-9 shrink-0 items-center justify-center text-ed-muted hover:text-ed-ink"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <p className="px-2 py-6 text-center text-xs text-ed-muted">当前范围还没有已确认的平台类目。</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
