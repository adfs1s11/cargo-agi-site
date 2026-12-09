import {openDb} from './db.js';
import {readRetryDelay} from './workspace-read-recovery.js';

let handle;
async function pageDatabase(){
 const name=(await openDb()).name+'-read-pages';
 if(handle?.name===name)return handle.promise;
 const request=indexedDB.open(name,1);
 const promise=new Promise((resolve,reject)=>{
   request.onupgradeneeded=()=>request.result.createObjectStore('pages');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>resolve(request.result);
 });
 handle={name,promise};return promise;
}
// Cached pages are scoped to the authenticated workspace, revision and exact query.
// The caller still validates row identity, totals and the final server revision.
export async function bufferedPage(api,args,manifest,{cache=true,resizeOnTimeout=false,onRetry=()=>{}}={}){
 let database,key,previous;
 if(cache){
   try{
     database=await pageDatabase();
     key=[args.p_store,manifest.baseImportId,manifest.revision,manifest.profile.accessRevision,args.p_from||'',args.p_to||'',args.p_limit,args.p_after||''];
     const tx=database.transaction('pages','readonly'),r=tx.objectStore('pages').get(key);
     previous=await new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
   }catch{database=null;}
 }
 if(previous)return previous;
 let page;
 for(let attempt=0;;attempt++){
   try{page=await api.page(args);break;}
   catch(e){
     if(resizeOnTimeout&&e.code==='57014')throw e;
     const transient=e.code==='57014'||e.name==='AbortError'||e instanceof TypeError||[408,429,500,502,503,504].includes(e.status)||/네트워크|연결하지 못|시간 초과|statement timeout|failed to fetch/i.test(e.message||'');
     if(!transient&&e.code!=='PGRST003')throw e;
     if(attempt>=2){e.pageRetriesExhausted=true;throw e;}
     onRetry(attempt+1,e.status>=500||e.code==='PGRST003'?'자료 서버가 혼잡합니다 (재시도 '+(attempt+1)+'/2)':'');
     await new Promise(ok=>setTimeout(ok,readRetryDelay(e,attempt)));
   }
 }
 if(database&&page?.revision===manifest.revision&&page.role===manifest.profile.role&&Array.isArray(page.rows)){
   try{
     const tx=database.transaction('pages','readwrite'),store=tx.objectStore('pages');
     // An older revision or a replaced import cannot be resumed.
     const basis=[args.p_store,manifest.baseImportId,manifest.revision];
     if(!args.p_after)store.delete(IDBKeyRange.bound([args.p_store],basis,false,true));
     store.put(page,key);
     await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);});
   }catch{/* The downloaded page remains usable if this device is out of space. */}
 }
 return page;
}

export async function discardInstalledPages(manifest,stores){
 if(!stores.length||typeof indexedDB==='undefined')return;
 try{
   const database=await pageDatabase();
   const tx=database.transaction('pages','readwrite'),pages=tx.objectStore('pages');
   for(const store of stores){
     // Delete only completed full-store download pages for this exact version.
     // Period queries and unfinished downloads use different key prefixes.
     const prefix=[store,manifest.baseImportId,manifest.revision,manifest.profile.accessRevision,'',''];
     pages.delete(IDBKeyRange.bound(prefix,[...prefix,[]]));
   }
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
 }catch{/* Read-cache housekeeping must not interrupt a successful install. */}
}
