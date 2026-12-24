// The service returns one response. Report observed stages and elapsed time.
export function showQueryProgress(container, initialStage, {cancel}={}) {
  const started = performance.now();
  const bar = document.createElement('progress');
  bar.setAttribute('aria-hidden', 'true');
  bar.classList.add('layout-width-3-5rem-ca3c6f');
  const stage = document.createElement('span');
  const elapsed = document.createElement('span');
  elapsed.setAttribute('aria-hidden', 'true');
  stage.textContent = initialStage;
  container.replaceChildren(bar, stage, elapsed);
  let cancelButton;
  function tick() {
    if (!container.isConnected||!container.contains(stage)) return stop();
    if(cancel&&!cancelButton&&performance.now()-started>=10000){
      cancelButton=document.createElement('button');
      cancelButton.type='button';cancelButton.className='btn btn-sm';cancelButton.textContent='조회 취소';
      cancelButton.onclick=()=>{stop();cancel();};
      container.append(' ',cancelButton);
    }
    const seconds = Math.floor((performance.now() - started) / 1000);
    if (seconds >= 2) {
      elapsed.textContent = ' · ' + seconds + '초 경과';
      container.dataset.queryDelayed = 'true';
    }
  }
  const timer = setInterval(tick, 1000);
  function stop() {
    clearInterval(timer);
    cancelButton?.remove();
    delete container.dataset.queryDelayed;
  }
  return {stage(text) { stage.textContent = text; }, stop};
}

// Store durations only. Never persist route parameters, search terms or workspace rows.
const recent=new Map(),heapSamples=[];
let scope;
export function menuTimings(session){
 if(scope!==session){scope=session;recent.clear();heapSamples.length=0;}
 return [...recent.values()];
}
export function heapTrend(session){
 menuTimings(session);
 return heapSamples.slice();
}
export function measureMenu(id,session){
 menuTimings(session);
 const start=performance.now();
 return ()=>{
  if(scope!==session)return;
  const ms=Math.round(performance.now()-start);
  const heap=performance.memory?.usedJSHeapSize;
  if(Number.isFinite(heap)){
   heapSamples.push({at:Date.now(),bytes:heap});
   if(heapSamples.length>30)heapSamples.shift();
  }
  const previous=recent.get(id);
  recent.set(id,{id,first:previous?.first??ms,last:ms,visits:(previous?.visits||0)+1});
  if(recent.size>80)recent.delete(recent.keys().next().value);
 };
}
export const querySkeleton='<div class="query-skeleton" aria-hidden="true"></div>';
export function loadingCard(){
 return '<section class="card card-pad" data-menu-preparing><h3>자료 준비 중</h3><p role="status">자동으로 불러오고 있습니다.</p>'+querySkeleton+'</section>';
}

// A preview contains only verified counts, never orders, DOM nodes or action links.
export function createSummaryPreview(){
 let last;
 return ({session,profile,date,basis})=>{
  const key=session&&profile?.id&&basis?.baseImportId!=null&&profile.accessRevision!=null
    ?JSON.stringify([session,profile.id,profile.role,profile.accessRevision,basis.baseImportId,date]):null;
  if(!key||last?.key!==key||Date.now()-last.time>120000)last=null;
  return {
   mount(host){
    host.innerHTML='<div role="status"></div>'+(last?
     '<section class="card card-pad"><strong>이전 조회 · 갱신 중…</strong><p></p></section>':querySkeleton);
    if(last)host.querySelector('p').textContent=date+' · '+last.revision+'차 기준 · 유효 운송 '+last.units.toLocaleString('ko-KR')+'대 · 배정 '+last.assigned.toLocaleString('ko-KR')+'대 · 배정 미확정 '+last.pending.toLocaleString('ko-KR')+'대';
    return host.firstElementChild;
   },
   remember(revision,summary){
    const {units,assignedUnits:assigned,pendingUnits:pending}=summary;
    if(key&&revision!=null&&[units,assigned,pending].every(n=>Number.isFinite(n)&&n>=0))
      last={key,revision,units,assigned,pending,time:Date.now()};
   },
   clear(){if(last?.key===key)last=null;}
  };
 };
}
