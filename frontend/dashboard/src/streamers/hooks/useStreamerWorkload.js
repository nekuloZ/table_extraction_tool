import {useCallback,useEffect,useRef,useState} from 'react';

function validate(data,id,range,page) {
  if(data?.streamerId!==id||data.range?.startDate!==range.startDate||data.range?.endDate!==range.endDate||
    data.page!==page||!data.resultToken||!Array.isArray(data.items)||!Array.isArray(data.undatedSources)||
    !data.summary||!['broadcastDays','verifiedDurationMinutes','actualSheetCount','pendingSheetCount'].every(key=>Number.isFinite(data.summary[key])&&data.summary[key]>=0))
    throw new Error('工作量读取结果不完整，请重试。');
  return data;
}
export function useStreamerWorkload(api,streamerId,range,pendingOnly) {
  const key=JSON.stringify([streamerId,range.startDate,range.endDate,pendingOnly]);
  const sequence=useRef(0),controller=useRef(null);
  const [state,setState]=useState({key,data:null,loading:true,error:null,stale:false});
  const load=useCallback(async(page=1,resultToken)=>{
    const request=++sequence.current;controller.current?.abort();
    const abort=new AbortController();controller.current=abort;
    setState(old=>({key,data:old.key===key?old.data:null,loading:true,error:null,stale:old.key===key&&old.stale}));
    try {
      const params=new URLSearchParams({startDate:range.startDate,endDate:range.endDate,pendingOnly:String(pendingOnly),page:String(page),pageSize:'50'});
      if(resultToken) params.set('resultToken',resultToken);
      const response=await api.get('/api/schedules/streamers/'+streamerId+'/workload?'+params,{signal:abort.signal});
      const data=validate(response.data,streamerId,range,page);
      if(request===sequence.current&&!abort.signal.aborted) setState({key,data,loading:false,error:null,stale:false});
    } catch(error) {
      if(request!==sequence.current||abort.signal.aborted) return;
      setState(old=>({...old,loading:false,error,stale:Boolean(old.data)}));
    }
  },[api,key,streamerId,range.startDate,range.endDate,pendingOnly]);
  useEffect(()=>{
    load();
    return ()=>{sequence.current++;controller.current?.abort();};
  },[load]);
  const visible=state.key===key?state:{key,data:null,loading:true,error:null,stale:false};
  return {...visible,refresh:()=>load(),goToPage:page=>{
    if(!visible.loading&&!visible.stale&&visible.data) load(page,visible.data.resultToken);
  }};
}
