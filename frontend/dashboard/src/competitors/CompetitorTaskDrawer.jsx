import { Fragment, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X } from "lucide-react";

export function CompetitorTaskDrawer({
  open,
  onClose,
  initialFocusRef,
  children,
  title = "同行采集任务",
  description = "导入、插件状态、定时计划和批量采集都在这里执行；关闭面板不会中断任务。",
  panelId = "competitor-task-drawer",
  wide = false,
}) {
  const closeButtonRef = useRef(null);

  return (
    <Transition show={open} as={Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        initialFocus={initialFocusRef || closeButtonRef}
        onClose={onClose}
      >
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-ed-ink/35" aria-hidden="true" />
        </Transition.Child>

        <div className="fixed inset-0 overflow-hidden">
          <div className="absolute inset-0 overflow-hidden">
            <div className="pointer-events-none fixed inset-y-0 right-0 flex max-w-full pl-0 sm:pl-10">
              <Transition.Child
                as={Fragment}
                enter="transform transition ease-out duration-200"
                enterFrom="translate-x-full"
                enterTo="translate-x-0"
                leave="transform transition ease-in duration-150"
                leaveFrom="translate-x-0"
                leaveTo="translate-x-full"
              >
                <Dialog.Panel
                  id={panelId}
                  className={`pointer-events-auto flex h-full w-screen ${wide ? "max-w-[1320px]" : "max-w-2xl"} flex-col border-l border-ed-border bg-ed-background shadow-2xl sm:rounded-l-lg`}
                >
                  <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ed-border bg-ed-surface px-4 py-3 sm:px-5">
                    <div>
                      <Dialog.Title className="text-base font-bold text-ed-ink">
                        {title}
                      </Dialog.Title>
                      <Dialog.Description className="mt-1 text-xs text-ed-muted">
                        {description}
                      </Dialog.Description>
                    </div>
                    <button
                      ref={closeButtonRef}
                      type="button"
                      onClick={onClose}
                      title={"关闭" + title}
                      aria-label={"关闭" + title}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink transition hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                    {children}
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
}
