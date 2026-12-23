import {storeCheckpoint} from './startup-parts.js';
import {SNAPSHOT_KEY} from './workspace-startup.js';
import * as db from './db.js';
import {canonical,cleanRecords,delta} from './cloud-model.js';

// Compare and replace under ONE IndexedDB transaction. A preceding user write
// must be observed before replacing the cache; a following write remains queued
// after this transaction. No asynchronous network work belongs inside this lock.
export async function installWorkspaceCache(records,{expected=null,stores=Object.keys(db.STORES),localSettings=[],expectedQueue,replaceStores=stores}={}){
 const database=await db.openDb();
 return new Promise((resolve,reject)=>{
  const names=[...new Set(['settings',...stores,...replaceStores])],current={};let remaining=names.length,conflict=false;
  const tx=db.quietTransaction(database,names,'readwrite');
  tx.oncomplete=()=>resolve(true);
  tx.onabort=()=>conflict?resolve(false):reject(tx.error||Error('조회 자료 저장 취소'));
  tx.onerror=()=>reject(tx.error||Error('조회 자료 저장 실패'));
  for(const name of names){
   const target=tx.objectStore(name);
   const pending=name==='settings'&&expectedQueue!==undefined?target.get('_supabaseOutgoing'):null;
   const collected=rows=>{
    current[name]=rows;
    if(pending?.result)current.settings.push(pending.result);
    if(--remaining)return;
    if(expectedQueue!==undefined && canonical(current.settings.find(row=>row.key==='_supabaseOutgoing')?.value??null)!==canonical(expectedQueue)){conflict=true;tx.abort();return;}
    if(expected&&stores.length&&delta(cleanRecords(Object.fromEntries(stores.map(s=>[s,expected[s]]))),cleanRecords(current),stores).length){conflict=true;tx.abort();return;}
    try{
     for(const store of replaceStores){
      const target=tx.objectStore(store);
      if(store==='settings'){
       const row=structuredClone((records.settings||[]).find(r=>r.key==='settings'));
       const google=current.settings.find(r=>r.key==='settings')?.value?.google;
       if(row||google)target.put({key:'settings',value:{...row?.value,...(google?{google}:{})}});
       else target.delete('settings');
      }else if(expected&&stores.includes(store)){
       const key=db.STORES[store].keyPath;
       const previous=new Map(current[store].map(row=>[row[key],row]));
       for(const row of records[store]||[]){
        const id=row[key],old=previous.get(id);
        if(!old||canonical(old)!==canonical(row))target.put(row);
        previous.delete(id);
       }
       for(const id of previous.keys())target.delete(id);
      }else{target.clear();for(const row of records[store]||[])target.put(row);}
     }
     const settings=tx.objectStore('settings');
     for(const row of localSettings){if(row.key===SNAPSHOT_KEY)storeCheckpoint(settings,row.value,row.changedStores,row.previousRevision);else settings.put(row);}
    }catch(error){tx.abort();reject(error);}
   };
   if(name!=='settings'&&expected&&stores.includes(name))db.readStorePages(target,collected,reject);
   else{
     const req=name==='settings'?target.getAll(IDBKeyRange.only('settings')):target.count();
     req.onsuccess=()=>collected(name==='settings'?req.result:[]);
   }
  }
 });
}
