const RETURN_KEYS=['productId','scope','stage','query','selected','scrollY'];
export function stableStreamerId(value) {
  return /^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;
}
export function streamerReturnTarget(value) {
  if(typeof value!=='string'||!/^\/streamers(?:\?|$)/.test(value)) return '/streamers';
  const input=new URLSearchParams(value.split('?')[1]||''), result=new URLSearchParams();
  for(const key of RETURN_KEYS) if(input.has(key)) result.set(key,input.get(key));
  return '/streamers'+(result.size?'?'+result.toString():'');
}
export function streamerDetailHref(id,returnTo='/streamers') {
  const stable=stableStreamerId(id);
  if(!stable) return '/streamers';
  return '/streamers/'+stable+'?'+new URLSearchParams({returnTo:streamerReturnTarget(returnTo)});
}
export function streamerSheetHref(row) {
  const params=new URLSearchParams({liveSheetId:String(row.liveSheetId)});
  if(row.businessDate) params.set('date',row.businessDate);
  if(row.actualRoomName) params.set('room',row.actualRoomName);
  return '/live-data?'+params;
}
