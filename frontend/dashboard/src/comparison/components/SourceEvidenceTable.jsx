import {useMemo,useState} from "react";
import {Link} from "react-router-dom";
import DataTable from "./DataTable";
import {METRIC_META,formatMetric} from "../comparisonMetricSchema.js";
import {evidenceMetricFields,evidenceDefaultMetrics,evidenceSheetDestination} from "../objectComparisonModel.js";
import {timeRange} from "../workspaceModel.js";

export default function SourceEvidenceTable({source,evidence,onAudit}) {
  const [sort,setSort]=useState({key:"",direction:"asc"});
  const columns=useMemo(()=>[
    {key:"sessionInfo",label:"场次信息",width:230,fixed:true,fixedLocked:true,mono:false,truncate:false,
      sortValue:row=>`${row.sheet.businessDate} ${String(row.sheet.startMinute??0).padStart(4,"0")}`,
      format:(_,row)=><div className="object-source-actions">
        <strong>{row.sheet.accountName||"账号未确认"} · {row.sheet.hostName||"主播未确认"}</strong>
        <span>{row.sheet.businessDate}</span>
        <span>{timeRange(row.sheet.startMinute,row.sheet.endMinute)}</span>
        <div className="object-source-links">
        <Link to={evidenceSheetDestination(source,row.sheet)} target="_blank" rel="noopener noreferrer"
          aria-label={`打开完整数据单 #${row.sheet.sourceSheetId}（新窗口）`}>数据单 #{row.sheet.sourceSheetId} ↗</Link>
        <button type="button" onClick={()=>onAudit(row)}>审计</button></div></div>},
    ...evidenceMetricFields(source).map(key=>({key,label:METRIC_META[key]?.[0]||key,width:150,
      defaultHidden:!evidenceDefaultMetrics(source).includes(key),
      sortValue:row=>row.sheet.metrics?.[key]?.value,
      format:(_,row)=><span className={Number.isFinite(row.sheet.metrics?.[key]?.value)?"":"text-ed-danger"}>{formatMetric(row.sheet.metrics?.[key],key)}</span>})),
  ],[source,onAudit]);
  return <div className="object-source-details">
    <DataTable key={source} tableId={`comparison-source-evidence-session-${source}`} columnOrderVersion="session-info-v1"
      columns={columns} rows={evidence} getRowKey={row=>row.sheet.sourceSheetId} maxHeight="420px"
      sortKey={sort.key} sortDirection={sort.direction} onSort={key=>setSort(current=>({key,direction:current.key===key && current.direction==="asc"?"desc":"asc"}))}
      emptyText="当前范围没有所选对象的来源数据。"/>
    <p className="object-scroll-hint">场次信息固定在左侧；默认展示常用指标，其他指标在列设置开启，数据列可自行拖拽排序。</p>
  </div>;
}
