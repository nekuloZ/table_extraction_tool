const HELP_ITEMS = [
  "双击空白：以该时点打开 2 小时草稿，确认后保存",
  "窄屏轻点空白：以该时点打开 2 小时草稿，确认后保存",
  "Shift + 拖动空白：新增自定义时长班次",
  "单击班次：选中时间块",
  "双击班次：打开编辑面板",
  "右键班次：编辑、复制或删除",
  "拖动班次：移动排班，上下边拖动可调整时长",
  "空白拖动：框选多选",
  "Ctrl/Cmd + 单击班次：追加或取消选择单个时间块",
  "↑ / ↓：上下移动 30 分钟，Shift + ↑ / ↓：移动 60 分钟",
  "Ctrl/Cmd + C：复制选中时间块",
  "右键空白：粘贴复制的时间块",
  "Ctrl/Cmd + V：粘贴到当前鼠标位置，后续时间块自动顺延",
  "Delete / Backspace：删除选中班次",
  "Ctrl/Cmd + Z：撤销上一次移动或粘贴",
];

export function ScheduleHelpDialog({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-help-title"
        className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="schedule-help-title"
              className="text-base font-semibold text-ed-ink"
            >
              排班操作说明
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              鼠标优先，键盘只做微调和批量操作。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            关闭
          </button>
        </div>
        <div className="mt-4 space-y-2 text-sm text-ed-ink-soft">
          {HELP_ITEMS.map((item) => (
            <p key={item}>{item}</p>
          ))}
        </div>
      </div>
    </div>
  );
}
