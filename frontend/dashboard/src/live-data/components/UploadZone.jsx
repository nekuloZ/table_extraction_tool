import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, ClipboardPaste } from "lucide-react";
import { isImageFile } from "@/live-data/lib/localScreenshots";

export function UploadZone({
  sheet,
  uploading,
  onUpload,
}) {
  const dropRef = useRef(null);
  const fileRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const hasSnapshot = Boolean(sheet?.currentSnapshotId);

  const handleFile = useCallback(
    (file) => {
      if (!file) return;
      if (!isImageFile(file)) {
        onUpload(null, "文件格式不支持，请选择 PNG 或 JPEG");
        return;
      }
      onUpload(file);
    },
    [onUpload]
  );

  const handlePaste = useCallback(async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        handleFile(new File([blob], "clipboard.png", { type: imageType }));
        return;
      }
      onUpload(null, "剪贴板中没有图片");
    } catch (err) {
      onUpload(null, `无法直接读取剪贴板：${err.message}`);
    }
  }, [handleFile, onUpload]);

  useEffect(() => {
    const onDocumentPaste = (event) => {
      const file = [...(event.clipboardData?.files || [])].find((item) =>
        item.type.startsWith("image/")
      );
      if (file) {
        event.preventDefault();
        handleFile(file);
      }
    };
    document.addEventListener("paste", onDocumentPaste);
    return () => document.removeEventListener("paste", onDocumentPaste);
  }, [handleFile]);

  const status = (() => {
    if (sheet?.status === "failed") {
      return { mode: "error", text: "上次识别失败", detail: "请重新上传清晰原图" };
    }
    if (sheet?.status === "processing" || uploading) {
      return {
        mode: "busy",
        text: uploading ? "正在上传并识别" : "正在识别",
        detail: "识别结果将作为待采用候选保留",
      };
    }
    if (hasSnapshot) {
      return { mode: "success", text: "已有关联截图", detail: "可在上方截图池切换" };
    }
    return { mode: "", text: "等待上传", detail: "" };
  })();

  return (
    <section className="rounded-lg border border-ed-border bg-ed-surface p-3">
      <div
        ref={dropRef}
        role="button"
        tabIndex={0}
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files[0]);
        }}
        className={`flex min-h-[7.5rem] flex-col justify-between gap-3 rounded-md border border-dashed px-3 py-3 transition-colors cursor-pointer ${
          isDragging
            ? "border-ed-primary bg-ed-primary/5"
            : "border-ed-border bg-ed-surface-soft"
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          onChange={(e) => {
            handleFile(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ed-border bg-ed-surface text-ed-primary">
            <Upload className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <strong className="block truncate text-sm text-ed-ink">
              OCR 人工补录
            </strong>
            <span className="block text-xs text-ed-muted">
              {hasSnapshot
                ? "上传后生成候选，不会覆盖当前数据或已关联截图。"
                : "支持 PNG、JPEG，识别结果会作为待采用候选保留。"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            disabled={uploading}
            className="inline-flex h-8 items-center rounded-md bg-ed-primary px-3 text-sm font-medium text-ed-surface hover:bg-ed-primary/90 disabled:opacity-50"
          >
            上传补录截图
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePaste();
            }}
            disabled={uploading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
          >
            <ClipboardPaste className="w-4 h-4" />
            粘贴截图 <kbd className="hidden sm:inline text-xs">Ctrl+V</kbd>
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-2 text-xs">
        <span
          className={`w-2 h-2 rounded-full ${
            status.mode === "error"
              ? "bg-ed-danger"
              : status.mode === "busy"
                ? "bg-ed-info animate-pulse"
                : status.mode === "success"
                  ? "bg-ed-success"
                  : "bg-ed-border"
          }`}
        />
        <span className="font-medium text-ed-ink">{status.text}</span>
        {status.detail && <span className="text-ed-muted">{status.detail}</span>}
      </div>
    </section>
  );
}
