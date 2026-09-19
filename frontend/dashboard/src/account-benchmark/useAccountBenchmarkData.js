import {useCallback,useEffect,useRef,useState} from "react";
import {api} from "@/api";
import {createLatestRequest} from "./accountBenchmarkModel";

function useRangeResource(endpoint,key,revision) {
  const [state,setState]=useState({key:null,data:null,loading:false,error:""});
  const latest=useRef(null);
  if(!latest.current) latest.current=createLatestRequest();
  useEffect(()=>{
    if(!key) return;
    const token=latest.current.next(), controller=new AbortController();
    setState(old=>({key,data:old.key===key?old.data:null,loading:true,error:""}));
    api.get(endpoint+"?"+key,{signal:controller.signal}).then(response=>{
      if(latest.current.isCurrent(token)) setState({key,data:response.data,loading:false,error:""});
    }).catch(error=>{
      if(latest.current.isCurrent(token) && error.name!=="AbortError")
        setState(old=>({key,data:old.key===key?old.data:null,loading:false,error:error.message||"读取失败"}));
    });
    return ()=>{latest.current.cancel();controller.abort();};
  },[endpoint,key,revision]);
  // Hide another range synchronously, before effect cleanup or a fast response.
  return key && state.key===key ? state : {key,data:null,loading:Boolean(key),error:""};
}
export default function useAccountBenchmarkData(filters) {
  const [revision,setRevision]=useState(0);
  const options=useRangeResource("/api/account-benchmark/options",filters.optionsKey,revision);
  const overview=useRangeResource("/api/account-benchmark/overview",filters.overviewKey,revision);
  const reload=useCallback(()=>setRevision(v=>v+1),[]);
  return {options,overview,reload};
}
