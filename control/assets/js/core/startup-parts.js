// The checkpoint and its pages share a transaction with the cache installation.
import {delta} from './cloud-model.js';
import {openDb,quietTransaction} from './db.js';
import {SNAPSHOT_KEY} from './workspace-startup.js';
const prefix=SNAPSHOT_KEY+':';
export function storeCheckpoint(store,saved,changedStores=null,previousRevision=null){
 if(!changedStores){writeCheckpoint(store,saved);return;}
 const check=store.get(SNAPSHOT_KEY);
 check.onsuccess=()=>{
   const old=check.result?.value,prior=old?.header?.manifest,next=saved.snapshot.manifest;
   const reusable=old?.format===2&&old.nonce===saved.nonce&&prior.baseImportId===next.baseImportId&&prior.profile?.id===next.profile?.id&&prior.profile?.accessRevision===next.profile?.accessRevision&&prior.revision===(previousRevision??next.revision);
   writeCheckpoint(store,saved,reusable?new Set(changedStores):null);
 };
}
function writeCheckpoint(store,saved,changed=null){
 const {records,versions,...header}=saved.snapshot;
 const pages={};
 if(!changed)store.delete(IDBKeyRange.bound(prefix,SNAPSHOT_KEY+';',false,true));
 for(const name of header.loadedStores){
   const rows=records[name]||[];
   pages[name]=Math.ceil(rows.length/250);
   if(changed&&!changed.has(name))continue;
   if(changed)store.delete(IDBKeyRange.bound(prefix+name+':',prefix+name+';',false,true));
   for(let i=0;i<pages[name];i++){
     const part=rows.slice(i*250,(i+1)*250);
     const stamps=part.map(row=>versions[name]?.[name==='settings'||name==='meta'?row.key:row.id]??0);
     store.put({key:prefix+name+':'+i,value:{part,stamps}});
   }
 }
 store.put({key:SNAPSHOT_KEY,value:{format:2,nonce:saved.nonce,header,pages}});
}
const keepOnStartup=new Set(['settings','drivers','equipment','assignments','products','incidents','rates']);
// A writable cache may contain an edit made just before the browser closed.
// Compare each checkpoint page to local data before discarding either copy.
export async function trimVerifiedCache(profile,nonce){
 const database=await openDb();
 const stores=Array.from(database.objectStoreNames).filter(n=>!keepOnStartup.has(n));
 return new Promise((resolve,reject)=>{
  const tx=quietTransaction(database,['settings',...stores],'readwrite'),settings=tx.objectStore('settings');
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('로컬 원장 대조가 중단됐습니다.'));
  const queued=settings.get('_supabaseOutgoing'),header=settings.get(SNAPSHOT_KEY);
  header.onsuccess=()=>{
   const saved=header.result?.value,m=saved?.header?.manifest;
   if(queued.result?.value||saved?.format!==2||saved.nonce!==nonce||m?.profile?.id!==profile.id||m.profile.role!==profile.role||m.profile.accessRevision!==profile.accessRevision)return;
   const names=saved.header.loadedStores.filter(n=>stores.includes(n));
   function nextStore(){
    const name=names.shift();if(!name)return;
    const store=tx.objectStore(name),count=store.count();let seen=0,previous=null,page=0;
    count.onsuccess=()=>{if(count.result!==m.counts[name])return nextStore();checkPage();};
    function checkPage(){
     if(page===saved.pages[name]){
      if(seen!==count.result)return nextStore();
      store.clear();settings.delete(IDBKeyRange.bound(prefix+name+':',prefix+name+';',false,true));
      saved.header.loadedStores=saved.header.loadedStores.filter(n=>n!==name);delete saved.pages[name];
      settings.put({key:SNAPSHOT_KEY,value:saved});nextStore();return;
     }
     const req=settings.get(prefix+name+':'+page++);
     req.onsuccess=()=>{
      const part=req.result?.value?.part;if(!Array.isArray(part)||!part.length)return nextStore();
      for(const row of part){const key=row[store.keyPath];if(typeof key!=='string'||(previous!==null&&indexedDB.cmp(previous,key)>=0))return nextStore();previous=key;}
      const current=store.getAll(IDBKeyRange.bound(part[0][store.keyPath],previous),part.length+1);
      current.onsuccess=()=>{if(delta({[name]:part},{[name]:current.result},[name]).length)return nextStore();seen+=part.length;checkPage();};
     };
    }
   }
   nextStore();
  };
 });
}
export async function loadCheckpoint(){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('settings','readonly'),store=tx.objectStore('settings');
   const request=store.get(SNAPSHOT_KEY);
   let result;
   tx.oncomplete=()=>resolve(result);
   tx.onabort=()=>reject(tx.error||Error('저장한 원장 확인 실패'));
   request.onsuccess=()=>{
     const saved=request.result?.value;
     if(saved?.format!==2){result=saved;return;}
     const records={},versions={};
     for(const name of saved.header.loadedStores){
       records[name]=[];versions[name]={};
       for(let i=0;i<saved.pages[name];i++){
         const page=store.get(prefix+name+':'+i);
         page.onsuccess=()=>{
           if(!page.result){tx.abort();return;}
           const {part,stamps}=page.result.value;
           records[name].push(...part);
           part.forEach((row,j)=>{versions[name][name==='settings'||name==='meta'?row.key:row.id]=stamps[j];});
         };
       }
     }
     result={format:1,nonce:saved.nonce,snapshot:{...saved.header,records,versions}};
   };
 });
}
