import {discardInstalledPages} from './download-pages.js';
import {storeCheckpoint,loadCheckpoint,trimVerifiedCache} from './startup-parts.js';
import {readWorkspacePeriod} from './workspace-period.js';
import {STARTUP_STORES,NORMAL_STORES,storesReady,mergeStoreSnapshots,readDashboardDay} from './workspace-lazy.js';
import {SNAPSHOT_KEY,savedSnapshot,resumeWorkspace} from './workspace-startup.js';
import {retryWorkspaceRead} from './workspace-read-recovery.js';
import {showQueryProgress} from './query-progress.js';
import {showRevisionTime,showStartupSheets} from './workspace-freshness.js';
import {pollManifest,pollRetryDelay,syncFailureMessage} from './workspace-poll.js';
import * as db from './db.js';
import {workspaceRpc,workspaceWrite,workspaceSession,workspaceProfile} from './supabase-session.js';
import {cacheScope} from './workspace-access.js';
import {readWorkspace,partitionChanges} from './workspace-transfer.js';
import {cleanRecords,delta,canonical,overlayChanges} from './cloud-model.js';
import {reloadAll,reloadDataStores} from './data.js';
import {downloadJson} from './utils.js';
import {installWorkspaceCache} from './workspace-cache.js';
import {canAutoRetry,onlyNewIncident,rebasePendingRecords} from './workspace-retry.js';
let loadingStores=null;
let dirtyStores=new Set();
let fastStart=false;
export function enableFastWorkspaceStart(){fastStart=true;}
let pollFailures=0,nextPollAt=0;
let snapshot=null,busy=false,dirty=false,refresh=()=>{},timer,pollTimer,writeEpoch=0,unsubscribe,lastSaveError=null,lastSaveStatus=null;
let pendingCount=null,lastWriteAt=null,leaving=false,saving=false;
export function pendingSaveInfo(){return {count:pendingCount,time:lastWriteAt};}
export function leaveAfterWarning(){leaving=true;clearTimeout(timer);clearInterval(pollTimer);}
export const hasPendingSupabase=()=>dirty||saving||db.workspaceWriting();
// Browser shutdown is best effort. Never discard a queued change or BFCache session.
window.addEventListener('pagehide',e=>{
 const current=workspaceSession();
 if(!e.persisted&&snapshot&&current&&!current.device&&!hasPendingSupabase()){
   void db.purgeWorkspaceCache().catch(()=>{});
 }
});
export function displayedWorkspaceBasis(){
 const manifest=snapshot?.manifest;
 return manifest?{revision:manifest.revision,baseImportId:manifest.baseImportId,counts:manifest.counts}:null;
}
export async function confirmSupabaseSaved({timeoutMs=90000}={}){
 let deadline=Date.now()+timeoutMs,revision=snapshot?.manifest.revision;
 while(busy){
  if(snapshot?.manifest.revision!==revision){revision=snapshot?.manifest.revision;deadline=Date.now()+timeoutMs;}
  if(Date.now()>deadline)throw Error('서버 확인이 지연됩니다. 입력은 보관되어 있습니다. 잠시 후 저장을 다시 확인하세요.');
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 if(!snapshot)throw Error('서버 연결을 먼저 확인하세요.');
 clearTimeout(timer);
 if(dirty)await flushSupabase();
 if(dirty)throw Error(lastSaveError||'추가 변경이 저장 대기 중입니다. 잠시 후 저장을 다시 확인하세요.');
}
const api={head:()=>workspaceRpc('tms_workspace_head'),manifest:()=>workspaceRpc('tms_workspace_manifest'),page:args=>workspaceRpc('tms_workspace_page_fast',args),changes:args=>workspaceRpc('tms_workspace_changes',args)};
function status(message,error=false){
 let el=document.getElementById('supabase-workspace-status');
 if(!el){
  el=document.createElement('details');el.id='supabase-workspace-status';
  el.innerHTML='<summary><span data-sync-label role="status"></span></summary><p data-sync-message></p><p data-sync-basis></p><button id="sb-save-retry" class="btn btn-xs"></button> <button id="sb-work-backup" class="btn btn-xs">작업 백업</button> <button id="sb-exit" class="btn btn-xs">로그아웃</button>';
  document.getElementById('app').after(el);
  el.ontoggle=()=>{if(el.open)showRevisionTime(el.querySelector('[data-sync-basis]'),snapshot?.manifest);};
  el.querySelector('#sb-exit').onclick=()=>window.dispatchEvent(new Event('workspace-request-logout'));
  el.querySelector('#sb-save-retry').onclick=retrySupabase;
  el.querySelector('#sb-work-backup').onclick=async()=>downloadJson(await db.exportAll(),'M&M_개인작업_복구백업.json');
 }
 el.dataset.warning=String(error);
 el.querySelector('[data-sync-label]').textContent=error?(dirty?'저장 확인 필요 · 입력 보관 중':'연결 상태 확인'):'자료 기준 · 저장 상태';
 el.querySelector('[data-sync-message]').textContent=message;
 if(el.open)showRevisionTime(el.querySelector('[data-sync-basis]'),snapshot?.manifest);
 el.querySelector('#sb-save-retry').textContent=dirty?'저장 다시 확인':'다시 연결';
}
async function persistStartup(){const database=await db.openDb();return new Promise((resolve,reject)=>{const tx=db.quietTransaction(database,['settings'],'readwrite');storeCheckpoint(tx.objectStore('settings'),{snapshot,nonce:workspaceSession().nonce});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('빠른 시작 자료 보관 실패'));});}
async function startupLocal(stores){return cleanRecords(Object.fromEntries(await Promise.all(stores.map(async store=>[store,store==='settings'?[await db.get('settings','settings')].filter(Boolean):await db.getAll(store)]))));}
async function localQueue(value){const database=await db.openDb();return new Promise((resolve,reject)=>{const tx=db.quietTransaction(database,['settings'],'readwrite');tx.objectStore('settings').put({key:'_supabaseOutgoing',value});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('저장 요청 보관 실패'));});}
export async function bootSupabase(view){
 view.innerHTML='<section class="card card-pad"><h2>운영 자료 불러오기</h2><p data-load-stage role="status"></p><p data-basis></p><p data-sheets class="sheet-lines"></p></section>';
 const tracker=showQueryProgress(view.querySelector('[data-load-stage]'),'이 PC에 보관한 작업과 로그인 권한 확인 중…');
 const basisHost=view.querySelector('[data-basis]');
 const basis=m=>showRevisionTime(basisHost,m,'조회 대상 원장');
 showStartupSheets(view.querySelector('[data-sheets]'));
 clearTimeout(timer);clearInterval(pollTimer);unsubscribe?.();dirty=false;busy=false;writeEpoch=0;pollFailures=0;nextPollAt=0;dirtyStores.clear();
 const profile=workspaceProfile();await db.selectWorkspaceCache(cacheScope(profile,workspaceSession().nonce));
 const pending=await db.getSetting('_supabaseOutgoing');
 if(fastStart&&!pending)await trimVerifiedCache(profile,workspaceSession().nonce);
 const saved=await loadCheckpoint();
 const nonce=workspaceSession().nonce;
 const initialStores=[...new Set([...(fastStart?STARTUP_STORES:NORMAL_STORES),...(pending?.changes||[]).map(c=>c.store)])];
 const observedStores=[...new Set([...initialStores,...(saved?.snapshot?.loadedStores||[])])];
 if(saved?.nonce===nonce&&saved.snapshot?.manifest.profile.id===profile.id)showRevisionTime(basisHost,saved.snapshot.manifest,'이 PC에 보관된 원장');
 tracker.stage('보관 자료와 미전송 작업 확인 중…');
 const local=await startupLocal(observedStores);
 let retryLabel='';
 const report=message=>tracker.stage(retryLabel+message);
 const result=await retryWorkspaceRead(async attempt=>{
  if(saved?.snapshot?.loadedStores){
   report('서버 변경 여부 확인 중…');
   const resumed=await resumeWorkspace({saved,profile,nonce,local,pending,api,pageSize:500/2**attempt,report,basis});
   if(resumed)return resumed;
  }
  report('운영 원장 조회 중…');
  const names={settings:'설정',drivers:'기사',assignments:'배차 편성',dispatch:'운송',equipment:'장비'};
  const fresh=await readWorkspace(api,{pageSize:2000/2**attempt,reduceOnTimeout:false,concurrency:1,stores:initialStores,basis,
   progress:p=>report(`${names[p.store]||p.store} ${p.loaded.toLocaleString()} / ${p.total.toLocaleString()}건 수신 · 원장 대조 중…`)});
  return {snapshot:fresh,dirty:!!pending,mode:'fresh'};
 },(reason,number)=>{retryLabel=`${reason} · 자동 재조회 ${number}/2 · `;report('최신 기준을 다시 확인합니다…');});
 if(result.mode==='fresh'||result.mode==='delta'){
  report('조회 완료 · 이 PC에 작업 준비 중…');
  const records=pending?overlayChanges(result.snapshot.records,pending.changes):result.snapshot.records;
  const localSettings=[{key:SNAPSHOT_KEY,value:savedSnapshot(result.snapshot,nonce)}];
  if(pending)localSettings.push({key:'_supabaseOutgoing',value:pending});
  const installed=await installWorkspaceCache(records,{expected:local,stores:observedStores,replaceStores:result.mode==='fresh'?Object.keys(db.STORES):result.snapshot.loadedStores,expectedQueue:pending,localSettings});
  if(!installed)throw Error('조회 중 이 PC의 작업이 변경되어 보존했습니다. 다시 조회하세요.');
 }
 snapshot=result.snapshot;dirty=result.dirty;
 report(dirty?'보관한 미전송 작업 복구 중…':'원장 확인 완료 · 화면과 권역 정보 준비 중…');
 status(dirty?'미전송 작업을 보존했습니다. 서버 저장 결과를 확인합니다.':`연결 확인 · ${snapshot.manifest.revision}차 · ${profile.name}`);return true;
}
async function readLocal(stores=snapshot?.loadedStores){if(!snapshot)throw Error('서버 연결을 먼저 확인하세요.');return startupLocal(stores);}
function commandChanges(changes,versions=snapshot.versions){return changes.map(c=>{
 const version=versions[c.store]?.[c.key]??0;
 if(c.after===null)return {store:c.store,key:c.key,revision:version,delete:true};
 const key=['meta','settings'].includes(c.store)?'key':'id',patch={};
 for(const field of new Set([...Object.keys(c.before||{}),...Object.keys(c.after)]))if(field!==key&&canonical(c.before?.[field])!==canonical(c.after[field]))patch[field]=c.after[field]??null;
 return {store:c.store,key:c.key,revision:version,patch};
});}
export async function flushSupabase({autoRetry=true}={}){
 if(busy||!snapshot||!dirty)return;
 saving=true;busy=true;lastSaveError=null;lastSaveStatus=null;document.getElementById('app')?.setAttribute('inert','');
 const epoch=writeEpoch;
 try{
  if(!snapshot.manifest.writeEnabled)throw Error('운영 저장 활성화 전입니다.');
  let queue=await db.getSetting('_supabaseOutgoing');const recovering=!!queue;
  if(!queue){
   const stores=dirtyStores.size?[...dirtyStores]:snapshot.loadedStores;
   const captured=await readLocal(stores),changes=delta(snapshot.records,captured,stores);
   if(!changes.length){dirty=writeEpoch!==epoch;if(!dirty)dirtyStores.clear();else {clearTimeout(timer);timer=setTimeout(flushSupabase,0);}status(`서버 저장 확인 완료 · ${snapshot.manifest.revision}차 · 변경 없음`);return;}
   const prepared=commandChanges(changes),chunks=partitionChanges(prepared);
   if(chunks.length>1&&changes.some(c=>c.store==='assignments'))throw Error('편성과 관련 운송은 한 번에 저장해야 합니다. 선택 범위를 줄이세요.');
   queue={chunks,cursor:0,changes,command:null,queuedAt:lastWriteAt||Date.now()};await localQueue(queue);
  }
  const transportCount=chunk=>chunk.reduce((n,c)=>n+Number(c.store==='dispatch'),0);
  const totals=queue.chunks.map(transportCount),total=totals.reduce((a,b)=>a+b,0);
  let acknowledged=totals.slice(0,queue.cursor).reduce((a,b)=>a+b,0);
  function report(){
   pendingCount=queue.chunks.slice(queue.cursor).reduce((n,c)=>n+c.length,0);lastWriteAt=queue.queuedAt||lastWriteAt;
   const label=total?'배차 '+acknowledged.toLocaleString()+' / '+total.toLocaleString()+'건 서버 확인':'서버 저장 확인 중';
   status(label+' · '+queue.cursor+' / '+queue.chunks.length+'묶음 완료');
   document.dispatchEvent(new CustomEvent('workspace-save-progress',{detail:{label,done:acknowledged,total,batches:queue.cursor,batchTotal:queue.chunks.length}}));
  }
  report();
  while(queue.cursor<queue.chunks.length){
   if(!queue.command){queue.command={mutationId:crypto.randomUUID(),revision:snapshot.manifest.revision,accessRevision:snapshot.manifest.profile.accessRevision,changes:queue.chunks[queue.cursor]};await localQueue(queue);}
   const receipt=await workspaceWrite(queue.command);
   if(!Number.isSafeInteger(receipt.revision)||receipt.records!==queue.command.changes.length)throw Error('저장 결과 확인이 필요합니다.');
   for(const c of queue.command.changes){snapshot.versions[c.store]||={};snapshot.versions[c.store][c.key]=receipt.revision;}
   snapshot.manifest.revision=receipt.revision;acknowledged+=totals[queue.cursor];queue.cursor++;queue.command=null;report();await localQueue(queue);
  }
  snapshot.records=overlayChanges(snapshot.records,queue.changes);
  for(const store of snapshot.loadedStores)snapshot.manifest.counts[store]=(snapshot.records[store]||[]).length;
  const remaining=recovering?delta(snapshot.records,await readLocal(),snapshot.loadedStores):[];await persistStartup();await localQueue(null);dirty=writeEpoch!==epoch||remaining.length>0;for(const change of remaining)dirtyStores.add(change.store);if(!dirty)dirtyStores.clear();
  status(dirty?'추가 변경 저장 대기':`서버 저장 완료 · ${snapshot.manifest.revision}차`);
  if(dirty){clearTimeout(timer);timer=setTimeout(flushSupabase,0);}
 }catch(e){dirty=true;lastSaveStatus=e.status;lastSaveError=syncFailureMessage(e,'save');status(lastSaveError,true);}
 finally{saving=false;busy=false;document.getElementById('app')?.removeAttribute('inert');}
 if(autoRetry&&dirty&&lastSaveStatus===409&&await rebaseRejectedQueue(true)){
  await flushSupabase({autoRetry:false});
 }
}
export function supabaseReviewBasis(){if(!snapshot||dirty||busy)throw Error('서버 저장 확인 후 평가하세요.');return {provider:'supabase',baseImportId:snapshot.manifest.baseImportId,revision:snapshot.manifest.revision};}
let pendingRefreshView=null;
function editingWorkspace(){
 return !!document.querySelector('.modal,.drawer') ||
   document.activeElement?.matches('input,textarea,select') || document.activeElement?.isContentEditable;
}
async function poll({manual=false}={}){

 if(!manual&&Date.now()<nextPollAt)return;
 if(busy||dirty||editingWorkspace())return;
 if(pendingRefreshView){
  const view=pendingRefreshView;pendingRefreshView=null;
  if(view.isConnected)refresh();
 }
 busy=true;
 try{
  if(manual||pollFailures)status('운영 원장 재조회 중… 현재 표시 자료의 기준은 아래와 같습니다.');
  const end=await pollManifest(api,snapshot.manifest);
  if(dirty)return;
  if(!end){if(pollFailures||manual)status(`연결 정상 · 최신 자료 확인 · ${snapshot.manifest.revision}차`);pollFailures=0;nextPollAt=0;return;}
  if(end.profile.id!==snapshot.manifest.profile.id||end.profile.accessRevision!==snapshot.manifest.profile.accessRevision){document.getElementById('app')?.setAttribute('inert','');throw Error('계정 권한이 변경됐습니다. 다시 로그인하세요.');}
  if(end.revision===snapshot.manifest.revision)return;
  let after=null;const changes=[];
  do{const page=await workspaceRpc('tms_workspace_changes',{p_access_revision:end.profile.accessRevision,p_since:snapshot.manifest.revision,p_revision:end.revision,p_after:after,p_limit:500});if(page.revision!==end.revision||page.role!==end.profile.role)throw Error('변경 자료 확인 필요');for(const r of page.rows)if(snapshot.loadedStores.includes(r.store))changes.push({store:r.store,key:r.key,after:r.value,revision:r.revision});after=page.next;}while(after);
  if(dirty)return;
  if(editingWorkspace())return;
  const records=overlayChanges(snapshot.records,changes);
  for(const store of snapshot.loadedStores)if((records[store]||[]).length!==end.counts[store])throw Error('변경 자료 건수 불일치');
  const touched=[...new Set(changes.map(c=>c.store))];
  const versions={...snapshot.versions};for(const store of touched)versions[store]={...versions[store]};
  for(const c of changes)versions[c.store][c.key]=c.revision;
  const next={...snapshot,records,versions,manifest:end};
  const installed=await installWorkspaceCache(records,{expected:snapshot.records,stores:touched,replaceStores:touched,expectedQueue:null,localSettings:[{key:SNAPSHOT_KEY,value:{snapshot:next,nonce:workspaceSession().nonce},changedStores:touched,previousRevision:snapshot.manifest.revision}]});
  if(!installed){dirty=true;status('입력 중인 변경을 보존했습니다. 서버 저장 확인이 필요합니다.',true);return;}
  snapshot=next;await reloadDataStores(touched);
  if(editingWorkspace())pendingRefreshView=document.getElementById('view');
  else refresh();
  pollFailures=0;nextPollAt=0;status(`최신 자료 확인 · ${end.revision}차`);
 }catch(e){pollFailures++;nextPollAt=Date.now()+pollRetryDelay(pollFailures);status(syncFailureMessage(e,'poll'),true);if(e.code==='42501'||e.status===401||e.status===403)document.getElementById('app')?.setAttribute('inert','');}
 finally{busy=false;}
}
async function rebaseRejectedQueue(automatic){
  if(busy)return false;
  busy=true;document.getElementById('app')?.setAttribute('inert','');
  try{
   const queue=await db.getSetting('_supabaseOutgoing');
   if(automatic&&!canAutoRetry(queue?.changes))return false;
   if(!queue||queue.cursor!==0||queue.chunks?.length!==1)throw Error('여러 묶음의 저장 상태를 확인해야 합니다. 작업을 백업한 뒤 관리자에게 확인하세요.');
   const local=await readLocal(),nonce=workspaceSession().nonce;
   const currentChanges=delta(snapshot.records,local,snapshot.loadedStores);
   if(automatic){
    const queued=new Map(queue.changes.map(c=>[JSON.stringify([c.store,c.key]),c]));
    if(!canAutoRetry(currentChanges)||currentChanges.length!==queued.size||
       currentChanges.some(c=>canonical(c)!==canonical(queued.get(JSON.stringify([c.store,c.key])))))return false;
   }
   status('입력을 보존하며 최신 원장과 대조 중');
   const resumed=await resumeWorkspace({saved:{format:1,nonce,snapshot:{...snapshot,manifest:{...snapshot.manifest}}},profile:workspaceProfile(),nonce,local:snapshot.records,pending:null,api});
   if(!resumed||resumed.dirty)throw Error('최신 원장 대조에 실패했습니다. 입력은 보관 중입니다.');
   const latest=resumed.snapshot,merged=rebasePendingRecords(snapshot,latest,local);
   const installed=await installWorkspaceCache(merged.records,{expected:local,expectedQueue:queue,stores:snapshot.loadedStores,localSettings:[{key:SNAPSHOT_KEY,value:savedSnapshot(latest,nonce)},{key:'_supabaseOutgoing',value:null}]});
   if(!installed)throw Error('대조 중 추가 입력이 있어 보존했습니다. 저장 다시 확인을 눌러주세요.');
   snapshot=latest;dirty=merged.changes.length>0;dirtyStores=new Set(merged.changes.map(c=>c.store));lastSaveError=null;lastSaveStatus=null;await reloadAll();return true;
  }catch(e){lastSaveError=syncFailureMessage(e,'save');status(lastSaveError,true);return false;}
  finally{busy=false;document.getElementById('app')?.removeAttribute('inert');}
}
export async function retrySupabase(){
 if(busy)return;
 if(dirty)await flushSupabase({autoRetry:false});
 if(dirty&&lastSaveStatus===409){
  if(!await rebaseRejectedQueue(false))return;
  if(dirty)await flushSupabase({autoRetry:false});
 }
 if(!dirty&&!busy){if(document.querySelector('.modal,.drawer')){status('열려 있는 입력 창을 닫고 다시 연결해 주세요.',true);return;}await poll({manual:true});}
}
export async function reloadSupabase(){
 await flushSupabase();
 if(dirty||busy){status('전송 대기 작업을 먼저 저장 확인하세요. 작업 백업도 가능합니다.',true);return;}
 return poll({manual:true});
}
export function startSupabase(onRefresh){
 refresh=onRefresh;
 unsubscribe?.();unsubscribe=db.onWrite(stores=>{if(!stores.some(s=>snapshot.loadedStores.includes(s)))return;for(const store of stores)if(snapshot.loadedStores.includes(store))dirtyStores.add(store);writeEpoch++;pendingCount=null;lastWriteAt=Date.now();dirty=true;status('서버 저장 대기 · 완료 안내 전까지 창을 닫지 마세요.');clearTimeout(timer);timer=setTimeout(flushSupabase,1200);});
 window.addEventListener('beforeunload',e=>{if(!leaving&&hasPendingSupabase()){e.preventDefault();e.returnValue='';}});
 clearInterval(pollTimer);pollTimer=setInterval(poll,30000);
 if(dirty)flushSupabase();
}

export const loadedWorkspaceStores=()=>snapshot?.loadedStores;
export function workspaceStoresReady(stores=NORMAL_STORES){return storesReady(snapshot,stores);}
// An unchanged incident can be exported while another store is saving.
export function incidentReportSaved(item){
 if(!item?.id||!workspaceStoresReady(['incidents']))return false;
 const saved=snapshot.records.incidents?.find(row=>row.id===item.id);
 return !!saved&&canonical(saved)===canonical(item);
}
// A local proof is available only for the exact new record held after a revision conflict.
export async function incidentReportPending(item){
 if(!dirty||lastSaveStatus!==409||!item?.id||!snapshot?.loadedStores.includes('incidents'))return false;
 const queue=await db.getSetting('_supabaseOutgoing');
 return onlyNewIncident(queue?.changes)&&canonical(queue.changes[0].after)===canonical(item)&&
   canonical(await db.get('incidents',item.id))===canonical(item)&&dirty&&lastSaveStatus===409;
}
export function referenceHistoryReady(){return workspaceStoresReady(['transportHistory']);}
export function ensureReferenceHistory(progress){return ensureWorkspaceStores(['transportHistory'],progress);}
export async function ensureWorkspaceStores(stores=NORMAL_STORES,progress=()=>{},signal){
 signal?.throwIfAborted();
 if(workspaceStoresReady(stores))return;
 if(loadingStores){try{await loadingStores;}catch(e){if(e.name!=='AbortError')throw e;}return ensureWorkspaceStores(stores,progress,signal);}
 const channel=signal?{head:()=>workspaceRpc('tms_workspace_head',{}, {signal}),manifest:()=>workspaceRpc('tms_workspace_manifest',{}, {signal}),changes:args=>workspaceRpc('tms_workspace_changes',args,{signal}),page:args=>workspaceRpc('tms_workspace_page_fast',args,{signal})}:api;
 loadingStores=(async()=>{
  await confirmSupabaseSaved();
  busy=true;
  try{
   for(let attempt=0;attempt<3;attempt++){
    const expected=snapshot,nonce=workspaceSession().nonce;
    const resumed=await resumeWorkspace({saved:{format:1,nonce,snapshot:{...snapshot,manifest:{...snapshot.manifest}}},profile:workspaceProfile(),nonce,local:snapshot.records,pending:null,api:channel});
    signal?.throwIfAborted();
    if(!resumed||resumed.dirty)throw Error('최신 원장 기준을 확인하지 못했습니다. 다시 연결해 주세요.');
    const latest=resumed.snapshot,missing=stores.filter(s=>latest.manifest.profile.stores.includes(s)&&!latest.loadedStores.includes(s));
    const incoming=await readWorkspace(channel,{pageSize:2000,concurrency:1,stores:missing,progress,signal});
    signal?.throwIfAborted();
    if(incoming.manifest.revision!==latest.manifest.revision&&attempt<2)continue;
    const merged=mergeStoreSnapshots(latest,incoming);
    if(snapshot!==expected||dirty)throw Error('입력한 작업을 보존했습니다. 저장 후 다시 조회하세요.');
    progress({store:'조회 완료 · PC 작업 준비',loaded:1,total:1});
    await new Promise(resolve=>setTimeout(resolve,0));
    const touched=resumed.changedStores||[],replaceStores=[...new Set([...missing,...touched])];
    const installed=await installWorkspaceCache(merged.records,{expected:snapshot.records,stores:touched,replaceStores,expectedQueue:null,localSettings:[{key:SNAPSHOT_KEY,value:{snapshot:merged,nonce},changedStores:replaceStores,previousRevision:expected.manifest.revision}]});
    if(!installed)throw Error('입력한 작업을 보존했습니다. 저장 후 다시 조회하세요.');
    snapshot=merged;await discardInstalledPages(merged.manifest,missing);await reloadDataStores(replaceStores);
    status('메뉴 자료 확인 완료 · '+snapshot.manifest.revision+'차');return;
   }
  }finally{busy=false;}
 })().catch(e=>{signal?.throwIfAborted();throw e;}).finally(()=>{loadingStores=null;});
 return loadingStores;
}
export async function dashboardDay(date,progress,signal){
 await confirmSupabaseSaved();
 signal?.throwIfAborted();
 const channel=signal?{
   head:()=>workspaceRpc('tms_workspace_head',{},{signal}),
   page:args=>workspaceRpc('tms_workspace_page_fast',args,{signal})
 }:api;
 return readDashboardDay(channel,snapshot.manifest,date,progress);
}

export async function rotationDay(date){
 await confirmSupabaseSaved();
 const manifest=await api.manifest();
 const page=args=>workspaceRpc('tms_rotation_dispatch_page',{p_day:date,p_access_revision:args.p_access_revision,p_revision:args.p_revision,p_after:args.p_after,p_limit:args.p_limit});
 const result=await readWorkspacePeriod({head:api.head,page},manifest,{from:date,to:date,stores:['dispatch'],pageSize:500});
 return result.records.dispatch;
}
// Period views never enter the writable whole-store cache.
export async function readServerPeriod(from,to,progress=()=>{},stores,pageSize,signal){
 const channel=signal?{head:()=>workspaceRpc('tms_workspace_head',{}, {signal}),manifest:()=>workspaceRpc('tms_workspace_manifest',{}, {signal}),page:args=>workspaceRpc('tms_workspace_page_fast',args,{signal})}:api;
 const head=await channel.head(),known=snapshot?.manifest;
 const sameAccess=known?.baseImportId===head.baseImportId&&['id','role','accessRevision'].every(key=>known.profile[key]===head.profile[key]);
 const manifest=sameAccess?{...head,profile:{...head.profile,stores:known.profile.stores}}:await channel.manifest();
 return readWorkspacePeriod(channel,manifest,{from,to,progress,stores,pageSize});
}
// Import and reconciliation callers still wait for outstanding local writes.
export async function referencePeriod(from,to,progress,stores){
 await confirmSupabaseSaved();
 return readServerPeriod(from,to,progress,stores);
}

// Only selected days enter the planner. Never install a period as the full editable store.
export async function saveSheetPeriod({period,from,to,verify,plan,progress,active,needsOrders}){
 await confirmSupabaseSaved();
 const nonce=workspaceSession()?.nonce,profile=period?.profile;
 const same=m=>m?.baseImportId===period.baseImportId&&['id','role','accessRevision'].every(k=>m.profile?.[k]===profile[k]);
 const ready=()=>active()&&nonce&&workspaceSession()?.nonce===nonce&&profile?.role==='admin'&&workspaceProfile()?.id===profile.id&&!dirty&&!db.workspaceWriting();
 if(!ready()||!period||from!==period.from||to!==period.to||busy)throw Error('저장 상태와 조회 기간을 확인하고 다시 미리보기 하세요.');
 busy=true;saving=true;
 let done=0,sending=false;
 try{
  progress('선택 기간 · 원장 변경 및 마감 확인 중');
  const head=await api.head();
  if(!same(head)||!head.writeEnabled)throw Error('저장 권한 또는 원장이 변경되었습니다. 다시 조회하세요.');
  const stores=['assignments','drivers','equipment','closings','settlements'];
  const cached=snapshot?.manifest.revision===head.revision&&same(snapshot.manifest)&&stores.every(k=>snapshot.loadedStores.includes(k)&&Array.isArray(snapshot.records[k]));
  const readMasters=async()=>{
   if(!needsOrders)return {};
   if(cached)return snapshot.records;
   const data=await readWorkspace(api,{stores,concurrency:2,pageSize:1000});
   if(!same(data.manifest)||data.manifest.revision!==head.revision||stores.some(s=>!Array.isArray(data.records[s])))throw Error('보호 자료가 변경됐습니다. 다시 미리보기 하세요.');
   return data.records;
  };
  const checks=await Promise.allSettled([
   !needsOrders||head.revision===period.revision?period:readServerPeriod(from,to,({loaded})=>progress('선택 기간 다시 대조 · '+loaded+'건'),['dispatch']),
   readMasters(),verify()
  ]);
  const failure=checks.find(x=>x.status==='rejected');
  if(failure)throw failure.reason;
  const [fresh,masters,closedOrders]=checks.map(x=>x.value);
  if(!ready()||!same(fresh)||(needsOrders&&fresh.revision!==head.revision))throw Error('저장 전에 자료가 변경됐습니다. 다시 미리보기 하세요.');
  const {changes,record,out}=plan({...masters,dispatch:fresh.records.dispatch},closedOrders);
  for(const c of changes){
   if(c.store!=='dispatch'||c.after.date<from||c.after.date>to||c.before&&!Number.isSafeInteger(fresh.versions.dispatch[c.key]))throw Error('저장 대상의 날짜와 변경 이력을 다시 확인하세요.');
  }
  const prepared=commandChanges(changes,fresh.versions);
  const history=commandChanges([{store:'imports',key:record.id,before:null,after:record}],{})[0];
  const size=new TextEncoder().encode(JSON.stringify(history)).length;
  if(size>640000)throw Error('대조 내역이 너무 큽니다. 조회 기간을 나눠주세요.');
  const chunks=partitionChanges(prepared,{maxRows:249,maxBytes:740000-size});
  if(!chunks.length)chunks.push([]);
  let revision=head.revision,inserted=0,updated=0;
  for(const [index,chunk] of chunks.entries()){
   if(!ready())throw Error('저장 상태가 바뀌어 다음 묶음을 중단했습니다.');
   const count=chunk.length;
   for(const change of changes.slice(done,done+count))change.before?updated++:inserted++;
   const log={...history,revision:index?revision:0,patch:{...history.patch,inserted,updated}};
   const cmd={mutationId:crypto.randomUUID(),revision,accessRevision:profile.accessRevision,changes:[...chunk,log]};
   progress('서버 저장 · '+(index+1)+'/'+chunks.length+'묶음',done,changes.length);
   sending=true;
   let receipt;
   try{receipt=await workspaceWrite(cmd);}
   catch(error){
    if(error.status&&error.status<500||!ready())throw error;
    progress('같은 저장 요청의 접수 결과 확인 중');
    receipt=await workspaceWrite(cmd);
   }
   if(!Number.isSafeInteger(receipt.revision)||receipt.revision!==revision+1||receipt.records!==cmd.changes.length)throw Error('저장 결과 확인이 필요합니다.');
   revision=receipt.revision;done+=count;sending=false;
  }
  return out;
 }catch(error){
  if(sending||done)throw Error('저장 확인 '+done+'건 · '+error.message+' 최신 원장과 다시 대조하세요.');
  throw error;
 }finally{
  busy=false;saving=false;
  // Regular change polling advances the cache from its original revision, including other users' changes.
  if(done||sending){nextPollAt=0;setTimeout(()=>poll(),600);}
 }
}
export function committedReportMasters(period){
 const m=snapshot?.manifest;
 if(busy||dirty||!m||m.baseImportId!==period.baseImportId||m.revision!==period.revision||
    !['id','role','accessRevision'].every(key=>m.profile[key]===period.profile?.[key])||
    !storesReady(snapshot,['assignments','drivers']))return null;
 return {assignments:snapshot.records.assignments,drivers:snapshot.records.drivers};
}

// Read-only, revision-pinned projections. Never install these rows in editable stores.
const scoreFields=['id','date','arrivalDate','origin','destination','customer','model','brand','vin','driver','driverId','vehicleNo','turn','count','status',
 'driverPhone','turnBasis','sourceRecordType','archivedAt','duplicateOf','confirmedPlanId','manualAssignmentClearedAt','performancePlanId','note'];
export async function readScorePeriod(range,{history=false,progress=()=>{},signal,preset='',rpc=workspaceRpc}={}){
 const call=(name,args={})=>rpc(name,args,{timeoutMs:15000,signal});
 const head=await call('tms_workspace_head');
 let {from,to}=range;
 const shift=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
 if(['3m','6m','all'].includes(preset)){
   const bounds=await call('mm_performance_dates',{p_revision:head.revision,p_history:history&&preset==='all'});
   to=bounds.last||to;
   from=preset==='all'?(bounds.first||to):shift(to,preset==='3m'?-89:-181);
 }
 const valid=d=>/^20\d{2}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d;
 if(!valid(from)||!valid(to)||from>to)throw Error('평가 조회 기간을 확인하세요.');
 const records={dispatch:[],transportHistory:[]};
 const changed=()=>Object.assign(Error('조회 중 원장이 변경됐습니다. 다시 조회하세요.'),{code:'PT409'});
 for(const store of history?['dispatch','transportHistory']:['dispatch']){
  const rows=records[store],seen=new Set();
  for(let start=from;start<=to;){
   const end=shift(start,30)<to?shift(start,30):to;
   let after='';
   do{
    signal?.throwIfAborted();
    const page=await call('mm_performance_page',{p_store:store,p_from:start,p_to:end,p_revision:head.revision,p_access_revision:head.profile.accessRevision,p_after:after});
    if(page.role!==head.profile.role||page.revision!==head.revision)throw changed();
    if(!Array.isArray(page.rows)||page.rows.length>4000)throw Error('집계 응답 오류');
    for(const a of page.rows){
     if(!Array.isArray(a)||a.length!==scoreFields.length+1||!a[0]||a[0]!==a[1]||seen.has(a[0])||!valid(a[2])||a[2]<start||a[2]>end)throw Error('집계 자료의 중복 또는 일자 오류입니다.');
     const row={};
     for(let i=0;i<scoreFields.length;i++)if(a[i+1]!=null)row[scoreFields[i]]=a[i+1];
     rows.push(row);seen.add(a[0]);
    }
    if(page.next!==null&&(page.rows.length!==4000||typeof page.next!=='string'||page.next!==page.rows.at(-1)[0]))throw Error('집계 자료의 연결을 확인하세요.');
    after=page.next;
    progress({store,loaded:rows.length,from:start,to:end});
   }while(after!==null);
   start=shift(end,1);
  }
  // Match the order returned by the original keyset reader across period boundaries.
  rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 }
 const last=await call('tms_workspace_head');
 if(last.baseImportId!==head.baseImportId||last.revision!==head.revision||!['role','id','accessRevision'].every(k=>last.profile[k]===head.profile[k]))throw changed();
 return {records,profile:head.profile,revision:head.revision,baseImportId:head.baseImportId,from,to};
}
