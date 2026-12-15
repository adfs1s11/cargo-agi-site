import {bufferedPage} from './download-pages.js';
import {requireSameRevision} from './workspace-read-recovery.js';
import {validDate} from './schedule.js';
export async function readWorkspacePeriod(api,manifest,{from,to,stores=['dispatch','transportHistory'],progress=()=>{},pageSize=500}){
 if(!validDate(from)||!validDate(to)||from>to)throw Error('조회 기간을 확인하세요.');
 const selected=stores.filter(s=>manifest.profile.stores.includes(s));if(selected.length!==stores.length)throw Error('조회 권한이 없는 자료입니다.');
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>2000)throw Error('페이지 크기를 확인하세요.');
 const records={},versions={};
 for(const store of selected){
  const rows=[],seen=new Set(),revs=Object.create(null);
  let after='',limit=pageSize;
  progress({store,loaded:0,done:false});
  do{
   let page;
   try{
    page=await bufferedPage(api,{p_store:store,p_access_revision:manifest.profile.accessRevision,p_revision:manifest.revision,p_after:after,p_limit:limit,p_from:from,p_to:to},manifest,{
     cache:to!==from&&typeof indexedDB!=='undefined',resizeOnTimeout:limit>50,
     onRetry:(retry,message)=>progress({store,loaded:rows.length,done:false,retry,message})
    });
   }catch(error){
    if(error.code!=='57014'||limit<=50)throw error;
    limit=Math.max(50,Math.floor(limit/2));
    continue;
   }
   if(page.revision!==manifest.revision||page.role!==manifest.profile.role||!Array.isArray(page.rows)||page.rows.length>limit)throw Error('조회 중 자료·권한이 변경됐습니다.');
   for(const row of page.rows){
    if(!row.key||row.value?.id!==row.key||seen.has(row.key)||!validDate(row.value.date)||row.value.date<from||row.value.date>to)throw Error('기간 조회 검증에 실패했습니다.');
    seen.add(row.key);rows.push(row.value);revs[row.key]=row.revision;
   }
   if(page.next!==null&&(!page.rows.length||typeof page.next!=='string'||page.next!==page.rows.at(-1).key||page.next===after))throw Error('조회 페이지 연결 오류');
   after=page.next;
   progress({store,loaded:rows.length,done:after===null});
  }while(after!==null);
  records[store]=rows;versions[store]=revs;
 }
 const end=await api.head();if(end.baseImportId!==manifest.baseImportId||end.profile.id!==manifest.profile.id||end.profile.role!==manifest.profile.role||end.profile.accessRevision!==manifest.profile.accessRevision)throw Error('조회 중 원장이 변경되었습니다. 다시 조회하세요.');
 requireSameRevision(manifest.revision,end.revision);
 return {records,versions,profile:end.profile,revision:end.revision,baseImportId:end.baseImportId,from,to};
}
