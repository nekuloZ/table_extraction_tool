import { Fragment, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";

const isDemo = import.meta.env.VITE_DEMO_MODE;

function demoSnapshotUrl(snapshotId) {
  const files = ["live-dashboard.svg", "qianchuan-dashboard.svg", "materials-page.svg"];
  return `/demo-snapshots/${files[snapshotId % files.length]}`;
}

export function SnapshotImage({ snapshotId }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  if (!snapshotId) {
    return <div className="text-sm text-ed-muted">没有可查看的截图</div>;
  }

  const src = isDemo
    ? demoSnapshotUrl(snapshotId)
    : `/api/snapshots/${snapshotId}/image`;

  return (
    <>
      {loading && !error ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex items-center justify-center text-sm text-ed-muted"
        >
          正在读取私有图片…
        </div>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center text-sm text-ed-danger"
        >
          图片读取失败，请稍后重试
        </div>
      ) : null}
      <img
        src={src}
        alt="当前数据单的中控截图"
        className={`max-h-full max-w-full object-contain ${
          loading || error ? "opacity-0" : "opacity-100"
        }`}
        aria-hidden={loading || error}
        onLoad={() => {
          setLoading(false);
          setError(false);
        }}
        onError={() => {
          setLoading(false);
          setError(true);
        }}
      />
    </>
  );
}

export function ImageDialog({ isOpen, onClose, snapshotId }) {
  return (
    <Transition show={isOpen} as={Fragment}>
      <Dialog onClose={onClose} className="relative z-50">
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
        </Transition.Child>
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-200"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-150"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <Dialog.Panel className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl border border-ed-border bg-ed-surface p-4 text-ed-ink shadow-xl">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <Dialog.Title className="text-lg font-bold text-ed-ink">
                    中控原图
                  </Dialog.Title>
                  <Dialog.Description className="text-sm text-ed-muted">
                    当前数据单的中控截图
                  </Dialog.Description>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="text-2xl text-ed-muted hover:text-ed-ink focus:outline-none focus:ring-2 focus:ring-ed-accent"
                  aria-label="关闭"
                >
                  ×
                </button>
              </div>
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-ed-surface-soft">
                <SnapshotImage key={snapshotId || "empty"} snapshotId={snapshotId} />
              </div>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
