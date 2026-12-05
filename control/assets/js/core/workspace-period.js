import {bufferedPage} from './download-pages.js';
import {requireSameRevision} from './workspace-read-recovery.js';
import {validDate} from './schedule.js';
export async function readWorkspacePeriod(api,manifest,{from,to,stores=['dispatch','transportHistory'],progress=()=>{},pageSize=2000}){
 if(!validDate(from)||!validDate(to)||from>to)throw Error('조회 기간을 확인하세요.');
 const selected=stores.filter(s=>manifest.profile.stores.includes(s));if(selected.length!==stores.length)throw Error('조회 권한이 없는 자료입니다.');
 const records={};await Promise.all(selected.map(async store=>{const rows=[],seen=new Set();let after='',pages=0;progress({store,loaded:0,done:false});do{const p=await bufferedPage(api,{p_store:store,p_access_revision:manifest.profile.accessRevision,p_revision:manifest.revision,p_after:after,p_limit:pageSize,p_from:from,p_to:to},manifest,{cache:to!==from&&typeof indexedDB!=='undefined',onRetry:retry=>progress({store,loaded:rows.length,done:false,retry})});if(p.revision!==manifest.revision||p.role!==manifest.profile.role||!Array.isArray(p.rows)||p.rows.length>pageSize||++pages>1000)throw Error('조회 중 자료·권한이 변경됐습니다.');for(const x of p.rows){if(!x.key||x.value?.id!==x.key||seen.has(x.key)||x.value.date<from||x.value.date>to||!validDate(x.value.date))throw Error('기간 조회 검증에 실패했습니다.');seen.add(x.key);rows.push(x.value);}if(p.next!==null&&(!p.rows.length||typeof p.next!=='string'||p.next!==p.rows.at(-1).key||p.next===after))throw Error('조회 페이지 연결 오류');after=p.next;progress({store,loaded:rows.length,done:after===null});}while(after!==null);records[store]=rows;}));
 const end=await api.head();if(end.baseImportId!==manifest.baseImportId||end.profile.id!==manifest.profile.id||end.profile.role!==manifest.profile.role||end.profile.accessRevision!==manifest.profile.accessRevision)throw Error('조회 중 원장이 변경되었습니다. 다시 조회하세요.');
 requireSameRevision(manifest.revision,end.revision);
 return {records,profile:end.profile,revision:end.revision,baseImportId:end.baseImportId,from,to};
}
