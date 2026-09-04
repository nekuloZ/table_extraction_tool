export function SheetWorkbenchFrame({ header, notices, index, tabs, children, pageFlow = false }) {
  return (
    <div className={`flex min-h-[calc(100dvh-7rem)] flex-col ${pageFlow ? "" : "md:h-[calc(100vh-3.5rem)] md:min-h-0"}`}>
      {header}
      {notices}
      {index}
      {tabs}
      {children}
    </div>
  );
}
