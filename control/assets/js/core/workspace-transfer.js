// Transport independent. The UI installs a snapshot only after every page and
// the final manifest match; partial downloads must never replace the live cache.
import {bufferedPage} from './download-pages.js';
import {requireSameRevision} from './workspace-read-recovery.js';
const keyField=store=>['meta','settings'].includes(store)?'key':'id';
export async function readWorkspace(api,{progress=()=>{},basis=()=>{},signal,stores=null,pageSize=500,concurrency=1,reduceOnTimeout=true}={}){
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>2000||!Number.isInteger(concurrency)||concurrency<1||concurrency>3)throw Error('조회 설정 오류');
 const start=await api.manifest();
 if(start.provider!=='supabase'||start.protocol!==1||!start.profile?.id||!Array.isArray(start.profile.stores))throw Error('운영 원장 응답 형식 오류');
 const records={},versions={};
 const selected=stores===null?start.profile.stores:start.profile.stores.filter(s=>stores.includes(s));
 basis(start);
 let nextStore=0,failed=false;
 async function loadStore(store){
  const expected=start.counts[store];
  if(!Number.isSafeInteger(expected)||expected<0)throw Error('원장 건수 확인 필요');
  const rows=[],revs={},seen=new Set();let after='',limit=['safety','meta','photos'].includes(store)?Math.min(100,pageSize):pageSize;const started=Date.now();
  do{
   if(failed)return;
   signal?.throwIfAborted();
   let page;
   try{page=await bufferedPage(api,{p_store:store,p_access_revision:start.profile.accessRevision,p_revision:start.revision,p_after:after,p_limit:limit},start,{resizeOnTimeout:reduceOnTimeout&&limit>50,cache:expected>limit&&typeof indexedDB!=='undefined',onRetry:retry=>progress({store,loaded:rows.length,total:expected,retry})});}
   catch(e){if(reduceOnTimeout&&e.code==='57014'&&limit>50){limit=Math.max(50,Math.floor(limit/2));continue;}throw e;}
   if(page.revision!==start.revision||page.role!==start.profile.role||!Array.isArray(page.rows)||page.rows.length>limit)throw Error('조회 중 자료·권한이 변경됐습니다');
   let last=after;
   for(const row of page.rows){
    // Do not impose JavaScript ordering on PostgreSQL's locale-aware collation.
    if(typeof row.key!=='string'||!row.key||seen.has(row.key)||String(row.value?.[keyField(store)])!==row.key||!Number.isSafeInteger(row.revision)||row.revision<0)throw Error('중복 또는 잘못된 조회 행');
    seen.add(row.key);rows.push(row.value);revs[row.key]=row.revision;last=row.key;
   }
   if(page.next!==null&&(typeof page.next!=='string'||!page.rows.length||page.next!==last||page.next===after))throw Error('페이지 연결 오류');
   after=page.next;progress({store,loaded:rows.length,total:expected,secondsLeft:rows.length?Math.ceil((Date.now()-started)*(expected-rows.length)/rows.length/1000):null});
   if(rows.length>expected)throw Error('조회 건수가 원장과 다릅니다');
  }while(after!==null);
  if(rows.length!==expected)throw Error('조회 건수가 원장과 일치하지 않습니다.');
  records[store]=rows;versions[store]=revs;
 }
 const workers=Array.from({length:Math.min(concurrency,selected.length)},async()=>{
  try{while(!failed && nextStore<selected.length)await loadStore(selected[nextStore++]);}
  catch(error){failed=true;throw error;}
 });
 const failures=(await Promise.allSettled(workers)).filter(result=>result.status==='rejected');
 if(failures.length)throw (failures.find(result=>!['40001','PT409','57014'].includes(result.reason?.code))||failures[0]).reason;
 const end=await api.manifest();
 if(end.baseImportId!==start.baseImportId||end.profile.id!==start.profile.id||end.profile.accessRevision!==start.profile.accessRevision||end.profile.role!==start.profile.role)throw Error('조회 중 자료·권한이 변경됐습니다. 다시 조회하세요');
 requireSameRevision(start.revision,end.revision);
 return {manifest:end,records,versions,loadedStores:selected};
}

// Batch boundaries are explicit. Persist the immutable request before send;
// on ambiguous failure retry that same mutation, never make a new identifier.
export function partitionChanges(changes,{maxRows=250,maxBytes=750000}={}){
 if(!Number.isInteger(maxRows)||maxRows<1||maxRows>500||!Number.isInteger(maxBytes)||maxBytes<256||maxBytes>900000)throw Error('분할 기준 오류');
 const chunks=[];let chunk=[],bytes=2;const seen=new Set();
 for(const change of changes){
  const id=JSON.stringify([change.store,change.key]);if(seen.has(id))throw Error('중복 저장 대상');seen.add(id);
  const size=new TextEncoder().encode(JSON.stringify(change)).length+1;
  if(size+2>maxBytes)throw Error('단일 자료가 너무 큽니다 ('+change.store+' / '+change.key+' / '+Math.ceil(size/1024)+'KB). 사진은 파일 저장소로 분리하세요');
  if(chunk.length&&(chunk.length>=maxRows||bytes+size>maxBytes)){chunks.push(chunk);chunk=[];bytes=2;}
  chunk.push(change);bytes+=size;
 }
 if(chunk.length)chunks.push(chunk);return chunks;
}
