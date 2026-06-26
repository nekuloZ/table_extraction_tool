import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, ClipboardPaste } from "lucide-react";

export function UploadZone({ sheet, uploading, onUpload }) {
  const dropRef = useRef(null);
  const fileRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const hasSnapshot = Boolean(sheet?.currentSnapshotId);

  const handleFile = useCallback(
    (file) => {
      if (!file) return;
      if (!["image/png", "image/jpeg"].includes(file.type)) {
        onUpload(null, "文件格式不支持，请选择 PNG 或 JPEG");
        return;
      }
      onUpload(file);
    },
    [onUpload]
  );

  const handlePaste = useCallback(
    async () => {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imageType = item.types.find((type) =>
            type.startsWith("image/")
          );
          if (!imageType) continue;
          const blob = await item.getType(imageType);
          handleFile(new File([blob], "clipboard.png", { type: imageType }));
          return;
        }
        onUpload(null, "剪贴板中没有图片");
      } catch (err) {
        onUpload(null, `无法直接读取剪贴板：${err.message}`);
      }
    },
    [handleFile, onUpload]
  );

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
    if (sheet?.status === "failed")
      return { mode: "error", text: "上次识别失败", detail: "请重新上传清晰原图" };
    if (sheet?.status === "processing" || uploading)
      return {
        mode: "busy",
        text: uploading ? "正在上传并识别" : "正在识别",
        detail: "通常需要几秒钟",
      };
    if (hasSnapshot) return { mode: "success", text: "截图已识别", detail: "请核对下方指标" };
    return { mode: "", text: "等待上传", detail: "" };
  })();

  return (
    <div className="bg-white rounded-lg border border-ed-border p-4">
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
        className={`flex flex-col sm:flex-row items-center justify-between gap-4 p-6 rounded-lg border-2 border-dashed transition-colors cursor-pointer ${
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
        <div className="flex items-center gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-full bg-white border border-ed-border text-ed-primary">
            <Upload className="w-5 h-5" />
          </span>
          <div>
            <strong className="block text-sm text-ed-ink">
              {hasSnapshot ? "重新上传这场直播的截图" : "选择这场直播的截图"}
            </strong>
            <span className="text-xs text-ed-muted">
              {hasSnapshot
                ? "当前已有识别结果，重新上传会替换当前结果"
                : "支持 PNG、JPEG，最低 600 × 400"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePaste();
            }}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-ed-border bg-white text-sm text-ed-ink hover:bg-ed-surface-soft disabled:opacity-50"
          >
            <ClipboardPaste className="w-4 h-4" />
            粘贴截图 <kbd className="hidden sm:inline text-xs">Ctrl+V</kbd>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            disabled={uploading}
            className="inline-flex items-center px-4 py-2 rounded-md bg-ed-primary text-white text-sm font-medium hover:bg-ed-primary/90 disabled:opacity-50"
          >
            选择文件
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 text-sm">
        <span
          className={`w-2 h-2 rounded-full ${
            status.mode === "error"
              ? "bg-red-500"
              : status.mode === "busy"
                ? "bg-blue-500 animate-pulse"
                : status.mode === "success"
                  ? "bg-green-500"
                  : "bg-gray-300"
          }`}
        />
        <span className="font-medium text-ed-ink">{status.text}</span>
        {status.detail && (
          <span className="text-ed-muted">{status.detail}</span>
        )}
      </div>
    </div>
  );
}
