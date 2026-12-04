// The checkpoint and its pages share a transaction with the cache installation.
import {openDb} from './db.js';
import {SNAPSHOT_KEY} from './workspace-startup.js';
const prefix=SNAPSHOT_KEY+':';
export function storeCheckpoint(store,saved,changedStores=null){
 if(!changedStores){writeCheckpoint(store,saved);return;}
 const check=store.get(SNAPSHOT_KEY);
 check.onsuccess=()=>{
   const old=check.result?.value,prior=old?.header?.manifest,next=saved.snapshot.manifest;
   const reusable=old?.format===2&&old.nonce===saved.nonce&&prior.baseImportId===next.baseImportId&&prior.revision===next.revision;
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
