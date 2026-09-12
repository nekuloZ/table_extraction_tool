import {useCallback,useEffect,useReducer,useRef} from "react";
import {fetchStreamerPerformance} from "./api";
import {initialPerformanceState,performanceScopeKey,reducePerformanceRequest} from "./performanceState";

// One request per committed scope. Expansion, sorting and source evidence are local.
export default function useStreamerPerformance(scope) {
  const [state,dispatch]=useReducer(reducePerformanceRequest,undefined,initialPerformanceState);
  const sequence=useRef(0),active=useRef(null);
  const key=performanceScopeKey(scope);
  const reload=useCallback(async () => {
    active.current?.abort();
    const controller=new AbortController(),id=++sequence.current;
    active.current=controller;
    dispatch({type:"start",id,scope});
    if (!scope) return false;
    try {
      const response=await fetchStreamerPerformance({...scope,signal:controller.signal});
      if(controller.signal.aborted) return false;
      dispatch({type:"success",id,data:response.data,receivedAt:Date.now()});
      return true;
    } catch(error) {
      if(!controller.signal.aborted) dispatch({type:"error",id,error:error.message});
      return false;
    }
  // Scope identity includes the optional account as well as product/source/dates.
  },[key]);
  useEffect(()=>{
    reload();
    return ()=>{
      active.current?.abort();
      dispatch({type:"cancel",id:sequence.current});
    };
  },[reload]);
  return {state,reload};
}
