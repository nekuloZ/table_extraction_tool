import "./analysisFilterBar.css";

// Presentation only. Each page owns scope, validation and request timing.
export default function AnalysisFilterBar({source,onSourceChange,hideSource=false,productValue,onProductChange,productOptions,beforeDate,dateFilter,children,footer,className="",onSubmit,...accessibility}) {
  const Container=onSubmit ? "form" : "section";
  return <Container {...accessibility} className={"analysis-filter-bar "+className} onSubmit={onSubmit}>
    <div className="analysis-filter-row">
      {!hideSource && <fieldset><legend>数据来源</legend><div className="analysis-source-options">
        {[["live","直播数据"],["qianchuan","千川数据"]].map(([id,label])=><button key={id} type="button"
          aria-pressed={source===id} onClick={()=>onSourceChange(id)}>{label}</button>)}
      </div></fieldset>}
      <label className="analysis-product">经营品<select value={productValue} onChange={event=>onProductChange(event.target.value)}>{productOptions}</select></label>
      {beforeDate}
      <fieldset className="analysis-date-presets"><legend>日期范围</legend>{dateFilter}</fieldset>
      {children}
    </div>
    {footer}
  </Container>;
}
