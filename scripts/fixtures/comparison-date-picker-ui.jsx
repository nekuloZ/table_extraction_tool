import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import GlobalComparisonFilters from "../../frontend/dashboard/src/comparison/components/GlobalComparisonFilters";
import DateRangeFilter from "../../frontend/dashboard/src/comparison/components/DateRangeFilter";
import {normalizeGlobalFilters} from "../../frontend/dashboard/src/comparison/globalFilters.js";
import "../../frontend/dashboard/src/styles.css";
import "../../frontend/dashboard/src/comparison/comparisonFilters.css";
import "../../frontend/dashboard/src/comparison/globalFilters.css";

function Preview() {
  const [applied,setApplied]=useState(()=>normalizeGlobalFilters({productId:"1",dateRangeType:"custom",startDate:"2026-09-06",endDate:"2026-09-12"}));
  const [updates,setUpdates]=useState(0);
  const consumer=new URLSearchParams(location.search).get("consumer");
  if(consumer)return <main style={{padding:16}}>
    <DateRangeFilter params={{date:"2026-09-12",...applied}} onChange={next=>{setApplied(next);setUpdates(n=>n+1);}}
      {...(consumer==="streamer"?{allowedTypeIds:["realtime","last1Day","last7","last30","custom"],visibleTypeIds:["realtime","last1Day","last7","last30","custom"]}:{})}/>
    <output data-updates={updates} data-scope={JSON.stringify(applied)}>{applied.startDate} — {applied.endDate}</output>
  </main>;
  return <main style={{padding:16}}>
    <GlobalComparisonFilters applied={applied} products={[{id:1,name:"华强北吹风机"}]} accounts={[{id:1,name:"吹风机大号"}]} streamers={[{id:15,name:"主播样本"}]} optionsReady
      onApply={next=>{setApplied(next);setUpdates(n=>n+1);}}/>
    <p style={{marginTop:16,fontSize:12,color:"rgb(var(--ed-muted))"}}>日期组件交互预览 · 不读取或修改业务数据</p>
    <output data-updates={updates} data-scope={JSON.stringify(applied)} aria-label="当前筛选范围">{applied.startDate} — {applied.endDate}</output>
  </main>;
}
createRoot(document.getElementById("root")).render(<Preview/>);
