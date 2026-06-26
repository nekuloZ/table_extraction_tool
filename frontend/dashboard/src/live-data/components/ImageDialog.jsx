import { Fragment, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";

export function ImageDialog({ isOpen, onClose, snapshotId }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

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
            <Dialog.Panel className="w-full max-w-5xl rounded-xl bg-white p-4 shadow-xl flex flex-col max-h-[90vh]">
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
                  className="text-2xl text-ed-muted hover:text-ed-ink"
                  aria-label="关闭"
                >
                  ×
                </button>
              </div>
              <div className="flex-1 min-h-0 flex items-center justify-center bg-ed-surface-soft rounded-lg overflow-hidden">
                {snapshotId ? (
                  <>
                    {loading && !error && (
                      <div className="absolute text-sm text-ed-muted">
                        正在读取私有图片…
                      </div>
                    )}
                    {error && (
                      <div className="text-sm text-red-600">
                        图片读取失败，请稍后重试
                      </div>
                    )}
                    <img
                      src={`/api/snapshots/${snapshotId}/image`}
                      alt="当前数据单的中控截图"
                      className={`max-w-full max-h-full object-contain ${
                        loading ? "opacity-0" : "opacity-100"
                      }`}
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
                ) : (
                  <div className="text-sm text-ed-muted">没有可查看的截图</div>
                )}
              </div>
            </Dialog.Panel>
          </Transition.Child>
        </div>
      </Dialog>
    </Transition>
  );
}
