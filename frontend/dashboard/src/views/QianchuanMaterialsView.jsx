import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Layout } from "@/components/Layout";
import { shanghaiDate } from "@/lib/date";
import { Button, Card } from "@tremor/react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileJson,
  Film,
  History,
  Loader2,
  Puzzle,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";

const EMPTY_MATERIALS = { batches: [], items: [] };

const workflowSteps = [
  "排班会自动生成当天素材抓取任务，不需要手动创建",
  "选择某一场后点击「一键抓取当前场次」",
  "浏览器扩展打开千川推广页，抓取「直播间画面」和「视频」第一页",
  "插件上传后，本页刷新即可看到该场素材明细和汇总",
];

export function QianchuanMaterialsView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const [sheets, setSheets] = useState([]);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [selectedSheetId, setSelectedSheetId] = useState("");
  const [materials, setMaterials] = useState(EMPTY_MATERIALS);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importTabType, setImportTabType] = useState("video");

  const roomsInSheets = useMemo(() => {
    const roomCounts = new Map();
    sheets.forEach((sheet) => {
      const roomName = sheetRoomName(sheet);
      roomCounts.set(roomName, (roomCounts.get(roomName) || 0) + 1);
    });
    return Array.from(roomCounts, ([name, count]) => ({ name, count }));
  }, [sheets]);
  const roomSheets = useMemo(() => {
    if (!selectedRoom) return sheets;
    return sheets.filter((sheet) => sheetRoomName(sheet) === selectedRoom);
  }, [sheets, selectedRoom]);
  const selectedSheet = useMemo(
    () =>
      roomSheets.find((sheet) => String(sheet.id) === String(selectedSheetId)) ||
      null,
    [roomSheets, selectedSheetId]
  );
  const latestBatch = materials.batches[0] || null;
  const summary = latestBatch?.summary || {};

  const loadMaterials = useCallback(async (sheetId) => {
    if (!sheetId) {
      setMaterials(EMPTY_MATERIALS);
      return;
    }
    const result = await api.get(
      `/api/qianchuan-materials?qianchuanDataSheetId=${encodeURIComponent(
        sheetId
      )}`
    );
    setMaterials(result.data || EMPTY_MATERIALS);
  }, []);

  const loadSheets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api.get(
        `/api/qianchuan-materials/tasks?date=${encodeURIComponent(selectedDate)}`
      );
      const nextSheets = result.data?.tasks || [];
      setSheets(nextSheets);
    } catch (err) {
      setError(err.message || "加载千川数据单失败");
      setSheets([]);
      setSelectedRoom("");
      setSelectedSheetId("");
      setMaterials(EMPTY_MATERIALS);
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadSheets();
  }, [loadSheets]);

  useEffect(() => {
    if (roomsInSheets.length === 0) {
      if (selectedRoom) setSelectedRoom("");
      return;
    }
    const currentRoomExists = roomsInSheets.some(
      (room) => room.name === selectedRoom
    );
    if (!currentRoomExists) setSelectedRoom(roomsInSheets[0].name);
  }, [roomsInSheets, selectedRoom]);

  useEffect(() => {
    setSelectedSheetId((previous) => {
      const stillExists = roomSheets.some(
        (sheet) => String(sheet.id) === String(previous)
      );
      if (stillExists) return previous;
      return roomSheets[0]?.id !== undefined ? String(roomSheets[0].id) : "";
    });
  }, [roomSheets]);

  useEffect(() => {
    setNotice("");
    loadMaterials(selectedSheetId).catch((err) => {
      setError(err.message || "加载素材数据失败");
      setMaterials(EMPTY_MATERIALS);
    });
  }, [selectedSheetId, loadMaterials]);

  async function startCaptureTask() {
    if (!selectedSheetId) return;
    if (!selectedSheet?.qianchuanUrl) {
      setError(
        "当前直播间和账号还没有配置千川推广详情页链接。请先到「千川数据」页的「千川账号链接配置」保存链接。"
      );
      return;
    }
    setActionLoading("task");
    setError("");
    setNotice("");
    const targetWindow = window.open("about:blank", "_blank");
    try {
      const result = await api.post("/api/qianchuan-materials/tasks", {
        qianchuanDataSheetId: Number(selectedSheetId),
        tabs: ["live_room", "video"],
      });
      const launchTask = {
        baseUrl: window.location.origin,
        token: result.data.token,
        uploadPath: result.data.uploadPath,
        qianchuanUrl: result.data.qianchuanUrl,
        tabs: ["live_room", "video"],
        sheet: result.data.sheet,
      };
      const extensionAccepted = await sendTaskToExtension(launchTask);
      if (targetWindow) {
        targetWindow.location.href = result.data.qianchuanUrl;
      } else {
        window.open(result.data.qianchuanUrl, "_blank", "noopener,noreferrer");
      }
      setNotice(
        extensionAccepted
          ? "已打开千川页面。请确认已登录千川，插件会自动抓取直播间画面和视频第一页。"
          : "已打开千川页面。如果没有自动抓取，请确认浏览器插件已安装并刷新工作台后重试。"
      );
    } catch (err) {
      if (targetWindow) targetWindow.close();
      setError(err.message || "启动素材抓取失败");
    } finally {
      setActionLoading("");
    }
  }

  async function importMaterials() {
    if (!selectedSheetId || !importText.trim()) return;
    setActionLoading("import");
    setError("");
    setNotice("");
    try {
      let payload;
      try {
        const parsed = JSON.parse(importText);
        payload = Array.isArray(parsed) ? { records: parsed } : parsed;
      } catch {
        payload = { csvText: importText, source: "manual_csv" };
      }

      await api.post("/api/qianchuan-materials/import", {
        ...payload,
        qianchuanDataSheetId: Number(selectedSheetId),
        tabType: payload.tabType || importTabType,
        source: payload.source || (payload.csvText ? "manual_csv" : "manual_json"),
      });
      setImportOpen(false);
      setImportText("");
      setNotice("素材数据已导入。");
      await loadMaterials(selectedSheetId);
    } catch (err) {
      setError(err.message || "导入素材数据失败");
    } finally {
      setActionLoading("");
    }
  }

  async function refresh() {
    setActionLoading("refresh");
    setError("");
    try {
      await loadSheets();
      await loadMaterials(selectedSheetId);
      setNotice("素材数据已刷新。");
    } catch (err) {
      setError(err.message || "刷新失败");
    } finally {
      setActionLoading("");
    }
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
              按排班自动生成素材抓取任务。选择直播间和场次后，一键打开千川并抓取
              直播间画面、视频两个区域的第一页数据。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ed-border bg-ed-surface p-2">
            <label className="flex items-center gap-2 rounded-lg bg-ed-surface-soft px-3 py-2 text-sm text-ed-ink-soft">
              <Calendar className="h-4 w-4 text-ed-muted" />
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="bg-transparent text-sm text-ed-ink outline-none"
              />
            </label>
            <select
              value={selectedSheetId}
              onChange={(event) => setSelectedSheetId(event.target.value)}
              className="min-w-[18rem] rounded-lg border border-ed-border bg-white px-3 py-2 text-sm text-ed-ink outline-none"
            >
              {roomSheets.length === 0 && (
                <option value="">
                  {sheets.length === 0
                    ? "暂无千川数据单"
                    : "当前直播间暂无千川数据单"}
                </option>
              )}
              {roomSheets.map((sheet) => (
                <option key={sheet.id} value={sheet.id}>
                  {sheetRoomName(sheet)} · {sheet.accountName} · {sheet.hostName} ·{" "}
                  {formatMinute(sheet.startMinute)}-{formatMinute(sheet.endMinute)}
                  {sheet.captureStatus === "missing_url" ? " · 缺千川链接" : ""}
                </option>
              ))}
            </select>
          </div>
        </header>

        {roomsInSheets.length > 0 && (
          <section className="flex flex-wrap items-center gap-2 rounded-xl border border-ed-border bg-ed-surface p-2">
            <span className="px-2 text-xs font-semibold text-ed-muted">
              直播间
            </span>
            {roomsInSheets.map((room) => (
              <button
                key={room.name}
                type="button"
                onClick={() => setSelectedRoom(room.name)}
                className={[
                  "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
                  selectedRoom === room.name
                    ? "bg-ed-primary text-white shadow-sm"
                    : "bg-ed-surface-soft text-ed-ink-soft hover:bg-ed-primary/10 hover:text-ed-primary",
                ].join(" ")}
              >
                <span>{room.name}</span>
                <span
                  className={[
                    "rounded-full px-1.5 py-0.5 text-[11px]",
                    selectedRoom === room.name
                      ? "bg-white/20 text-white"
                      : "bg-white text-ed-muted",
                  ].join(" ")}
                >
                  {room.count}
                </span>
              </button>
            ))}
          </section>
        )}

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

        <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1.15fr_0.85fr]">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ed-ink">
                  当前素材抓取任务
                </h2>
                <p className="mt-1 text-xs text-ed-ink-soft">
                  由排班自动生成。确认场次后，只需点击当前场次的一键抓取。
                </p>
              </div>
              {loading && (
                <Loader2 className="h-4 w-4 animate-spin text-ed-muted" />
              )}
            </div>

            {selectedSheet ? (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                <InfoCell label="直播间" value={sheetRoomName(selectedSheet)} />
                <InfoCell label="账号" value={selectedSheet.accountName} />
                <InfoCell label="主播" value={selectedSheet.hostName} />
                <InfoCell
                  label="时段"
                  value={`${formatMinute(selectedSheet.startMinute)}-${formatMinute(
                    selectedSheet.endMinute
                  )}`}
                />
                <InfoCell
                  label="抓取状态"
                  value={captureStatusLabel(selectedSheet.captureStatus)}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-ed-border bg-ed-surface-soft px-4 py-8 text-center text-sm text-ed-muted">
                {sheets.length === 0
                  ? "当天没有千川数据单。请先确认排班和千川数据单生成情况。"
                  : "当前直播间暂无千川数据单。请切换直播间，或确认该直播间当天是否生成千川数据单。"}
              </div>
            )}
          </Card>

          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <Film className="h-4 w-4 text-ed-primary" />
              <h2 className="text-sm font-semibold text-ed-ink">最新素材汇总</h2>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <InfoCell label="素材数" value={summary.totalItems ?? 0} />
              <InfoCell label="有成交素材" value={summary.activeItems ?? 0} />
              <InfoCell
                label="整体消耗"
                value={formatCurrency(summary.totalSpend)}
              />
              <InfoCell
                label="整体成交金额"
                value={formatCurrency(summary.totalRevenue)}
              />
              <InfoCell label="整体支付 ROI" value={summary.payRoi ?? "-"} />
              <InfoCell label="空耗素材" value={summary.wasteItems ?? 0} />
            </div>
          </Card>
        </section>

        <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <ActionCard
            title={selectedSheet?.qianchuanUrl ? "一键抓取当前场次" : "缺千川账号链接"}
            description={
              selectedSheet?.qianchuanUrl
                ? "打开对应千川推广页，插件自动抓取直播间画面和视频第一页。"
                : "账号链接统一在千川数据模块配置，素材页只负责执行当前场次抓取。"
            }
            icon={Puzzle}
            button={selectedSheet?.qianchuanUrl ? "一键抓取当前场次" : "去千川数据配置"}
            primary
            loading={actionLoading === "task"}
            disabled={!selectedSheet}
            onClick={
              selectedSheet?.qianchuanUrl
                ? startCaptureTask
                : () => {
                    window.location.href = `/qianchuan-data?date=${encodeURIComponent(
                      selectedDate
                    )}`;
                  }
            }
          />
          <ActionCard
            title="导入抓取 JSON / CSV"
            description="本地脚本、扩展或你现有的 CSV 结果，都可以先粘贴导入到当前数据单。"
            icon={FileJson}
            button="导入数据"
            disabled={!selectedSheet}
            onClick={() => setImportOpen((value) => !value)}
          />
          <ActionCard
            title="查看抓取记录"
            description="刷新当前数据单下的批次和素材明细，核对插件上传是否成功。"
            icon={History}
            button="刷新记录"
            loading={actionLoading === "refresh"}
            disabled={!selectedSheet}
            onClick={refresh}
          />
        </section>

        {importOpen && (
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ed-ink">
                  导入素材数据
                </h2>
                <p className="mt-1 text-xs text-ed-ink-soft">
                  支持标准 JSON 数组、包含 records 的 JSON 对象，也兼容当前
                  qianchuan_materials.csv 这类文本。
                </p>
              </div>
              <select
                value={importTabType}
                onChange={(event) => setImportTabType(event.target.value)}
                className="rounded-lg border border-ed-border bg-white px-3 py-2 text-sm text-ed-ink outline-none"
              >
                <option value="video">视频</option>
                <option value="live_room">直播间画面</option>
              </select>
            </div>
            <textarea
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              placeholder='粘贴 JSON，例如 [{"标题":"...", "素材ID":"...", "展现":"1,000"}]；或直接粘贴 CSV 文本。'
              className="h-48 w-full resize-y rounded-xl border border-ed-border bg-white p-3 font-mono text-xs leading-5 text-ed-ink outline-none focus:border-ed-primary"
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setImportOpen(false)}>
                取消
              </Button>
              <Button
                icon={UploadCloud}
                onClick={importMaterials}
                loading={actionLoading === "import"}
                disabled={!importText.trim()}
              >
                保存导入
              </Button>
            </div>
          </Card>
        )}

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-semibold text-ed-ink">
                插件方案边界
              </h2>
            </div>
            <div className="space-y-3 text-sm leading-6 text-ed-ink-soft">
              <p>
                需要开发浏览器插件。云端后端不能读取用户千川登录态，也不能直接访问用户浏览器里的页面 DOM。
              </p>
              <p>
                第一版插件只负责抓取当前登录用户可见页面，并把直播间画面、视频第一页数据上传到本系统。
              </p>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 text-xs text-ed-muted">
              <Tip icon={ExternalLink}>
                插件只允许访问工作台域名和 qianchuan.jinritemai.com
              </Tip>
              <Tip icon={UploadCloud}>
                token 由系统自动交给插件，不上传 Cookie、不保存千川账号密码
              </Tip>
            </div>
          </Card>

          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <Film className="h-4 w-4 text-ed-primary" />
              <h2 className="text-sm font-semibold text-ed-ink">推荐抓取流程</h2>
            </div>
            <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {workflowSteps.map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ed-primary/10 text-xs font-semibold text-ed-primary">
                    {index + 1}
                  </span>
                  <span className="pt-0.5 text-sm text-ed-ink-soft">{step}</span>
                </li>
              ))}
            </ol>
          </Card>
        </section>

        <Card className="overflow-hidden border border-ed-border bg-ed-surface p-0 shadow-sm">
          <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ed-ink">素材明细</h2>
              <p className="mt-1 text-xs text-ed-ink-soft">
                默认按最近批次和消耗排序，用于先判断素材是否有成交、是否空耗。
              </p>
            </div>
            <span className="text-xs text-ed-muted">
              {materials.items.length} 条
            </span>
          </div>
          <MaterialTable items={materials.items} />
        </Card>
      </div>
    </Layout>
  );
}

function sheetRoomName(sheet) {
  return sheet?.roomName || "未命名直播间";
}

function sendTaskToExtension(task) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", handleAck);
      resolve(false);
    }, 900);

    function handleAck(event) {
      if (event.source !== window) return;
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== "QIANCHUAN_MATERIAL_EXTENSION_ACK") return;
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", handleAck);
      resolve(Boolean(event.data.ok));
    }

    window.addEventListener("message", handleAck);
    window.postMessage(
      {
        type: "QIANCHUAN_MATERIAL_START_CAPTURE",
        task,
      },
      window.location.origin
    );
  });
}

function ActionCard({
  title,
  description,
  icon: Icon,
  button,
  primary = false,
  loading = false,
  disabled = false,
  onClick,
}) {
  return (
    <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span
          className={[
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            primary
              ? "bg-ed-primary/10 text-ed-primary"
              : "bg-ed-surface-soft text-ed-ink-soft",
          ].join(" ")}
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ed-ink">{title}</h2>
          <p className="mt-1 min-h-[3.5rem] text-sm leading-6 text-ed-ink-soft">
            {description}
          </p>
        </div>
      </div>
      <Button
        disabled={disabled}
        icon={Icon}
        loading={loading}
        onClick={onClick}
        className="mt-4 w-full"
        variant={primary ? "primary" : "secondary"}
      >
        {button}
      </Button>
    </Card>
  );
}

function InfoCell({ label, value }) {
  return (
    <div className="rounded-lg bg-ed-surface-soft px-3 py-2">
      <div className="text-xs text-ed-muted">{label}</div>
      <div className="mt-1 truncate text-sm font-semibold text-ed-ink">
        {value || "-"}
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

function Tip({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-ed-surface-soft px-3 py-2">
      <Icon className="h-3.5 w-3.5" />
      {children}
    </div>
  );
}

function MaterialTable({ items }) {
  if (!items.length) {
    return (
      <div className="px-4 py-12 text-center text-sm text-ed-muted">
        暂无素材明细。请先点击一键抓取当前场次，或导入 JSON/CSV。
      </div>
    );
  }

  return (
    <div className="overflow-auto">
      <table className="min-w-[1480px] w-full text-left text-sm">
        <thead className="bg-ed-surface-soft text-xs text-ed-muted">
          <tr>
            <th className="px-4 py-3 font-medium">素材</th>
            <th className="px-3 py-3 font-medium">tab</th>
            <th className="px-3 py-3 text-right font-medium">展现</th>
            <th className="px-3 py-3 text-right font-medium">点击</th>
            <th className="px-3 py-3 text-right font-medium">点击率</th>
            <th className="px-3 py-3 text-right font-medium">成交订单</th>
            <th className="px-3 py-3 text-right font-medium">成交金额</th>
            <th className="px-3 py-3 text-right font-medium">成交金额占比</th>
            <th className="px-3 py-3 text-right font-medium">消耗</th>
            <th className="px-3 py-3 text-right font-medium">消耗占比</th>
            <th className="px-3 py-3 text-right font-medium">支付 ROI</th>
            <th className="px-3 py-3 text-right font-medium">客单价</th>
            <th className="px-3 py-3 text-right font-medium">成交订单成本</th>
            <th className="px-3 py-3 text-right font-medium">千次展现成交金额</th>
            <th className="px-3 py-3 text-right font-medium">千次展现成交订单</th>
            <th className="px-4 py-3 text-right font-medium">1小时退款率</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ed-border">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-ed-surface-soft/60">
              <td className="max-w-[360px] px-4 py-3">
                <div className="truncate font-medium text-ed-ink">
                  {item.title || "-"}
                </div>
                <div className="mt-1 text-xs text-ed-muted">
                  {item.materialId || "无素材 ID"}
                </div>
              </td>
              <td className="px-3 py-3 text-ed-ink-soft">
                {item.tabType === "live_room" ? "直播间画面" : "视频"}
              </td>
              <td className="px-3 py-3 text-right">{formatNumber(item.impressions)}</td>
              <td className="px-3 py-3 text-right">{formatNumber(item.clicks)}</td>
              <td className="px-3 py-3 text-right">{formatPercent(item.clickRate)}</td>
              <td className="px-3 py-3 text-right">{formatNumber(item.orders)}</td>
              <td className="px-3 py-3 text-right">{formatCurrency(item.revenue)}</td>
              <td className="px-3 py-3 text-right">
                {formatPercent(item.revenueShare)}
              </td>
              <td className="px-3 py-3 text-right">{formatCurrency(item.spend)}</td>
              <td className="px-3 py-3 text-right">
                {formatPercent(item.spendShare)}
              </td>
              <td className="px-3 py-3 text-right">{item.payRoi ?? "-"}</td>
              <td className="px-3 py-3 text-right">
                {formatCurrency(item.averageOrderValue)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatCurrency(item.costPerOrder)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatCurrency(item.thousandImpressionRevenue)}
              </td>
              <td className="px-3 py-3 text-right">
                {formatNumber(item.thousandImpressionOrders)}
              </td>
              <td className="px-4 py-3 text-right">
                {formatPercent(item.oneHourRefundRate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatMinute(value) {
  const minute = Number(value || 0);
  const hourText = String(Math.floor(minute / 60)).padStart(2, "0");
  const minuteText = String(minute % 60).padStart(2, "0");
  return `${hourText}:${minuteText}`;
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

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return `${Number(value).toFixed(2)}%`;
}

function captureStatusLabel(status) {
  const labels = {
    pending: "待抓取",
    processing: "处理中",
    failed: "失败",
    completed: "已抓取",
    missing_url: "缺千川链接",
  };
  return labels[status] || status || "-";
}
