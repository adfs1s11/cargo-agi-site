import {createReleaseView} from './release-view.js';
import {esc,openModal,loadWorkbookLibrary} from '../core/utils.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {parseReport,sonaDay,sonaFreshness,vehiclesByRelease,locationOf,releaseStatus} from '../core/mvms-report.js';
import {commissionKey} from '../core/mvms-sheet-rows.js';
import {mountPls} from './pls-report.js';
import {mountPh} from './tesla-ph.js';
import {yardIndex} from '../core/product-yard.js';
import {returnDepot,releaseBrand} from '../core/release-return.js';
const reportUrl='https://mvms.sonavpckorea.co.kr/report/report_out_req_list.asp';
// This device preference contains no login details.
const deviceKey='mnm.sona.localReport.v1';
function bindSonaReport(root,day,webUrl){
  const web=root.querySelector('[data-sona-link]');
  const local=root.querySelector('[data-sona-local]');
  const help=root.querySelector('[data-sona-help]');
  const enabled=/^\d{4}-\d{2}-\d{2}$/.test(day)&&/Windows/i.test(navigator.userAgent);
  web.href=webUrl;
  web.onclick=()=>{
    help.textContent='일반 창에서 로그인 후 출고 리포트의 딜러도착일을 '+day+'로 선택하세요. 로그인 후에는 이 버튼을 다시 눌러도 됩니다.';
  };
  if(!enabled){local.remove();return;}
  local.href='mnm-sona-report://open/'+day;
  local.textContent='전용 창 · '+day.slice(5)+' 자동 로그인';
  local.onclick=()=>{
    help.textContent='브라우저에서 열기를 허용하세요. 창이 열리지 않으면 “SONA 출고 리포트 · 일반 창”을 누르세요.';
  };
  // Keep the old device preference as a visual hint. Never launch a protocol automatically.
  try{if(localStorage.getItem(deviceKey)==='1')web.before(local);}catch{}
}

const formatTime=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
const kstInput=value=>new Date(new Date(value).getTime()+9*3600000).toISOString().slice(0,16);
const minute=60000;
function kstStart(now){return Math.floor((now+9*3600000)/86400000)*86400000-9*3600000;}
// Compare sheet metadata and server receipts separately. A successful reread is not an upstream refresh.
export function sonaClocks(sync,snap,now=Date.now(),day=kstInput(now).slice(0,10)){
  const start=kstStart(now),elapsed=Math.floor((now-start)/minute);
  const due=Math.min(1020,Math.floor((elapsed-5)/30)*30);
  const verified=Number.isFinite(Date.parse(sync.sourceAt))&&!sync.sourceUnverified;
  const clocks=[],warnings=[];
  const current=sonaFreshness(day,{...snap,sync},now);
  const direct=snap.source!=='sheet'&&snap.at;
  if(direct)clocks.push('적용 중 · SONA 출고 보고서 '+formatTime(snap.at));
  clocks.push('구글시트 원본 수정 '+(verified?formatTime(sync.sourceAt):'확인 불가'),
    '시트 수신 '+(sync.at?formatTime(sync.at):'수신 전'));
  if(!verified&&sync.changedAt)clocks.push('선택일 내용 변경 감지 '+formatTime(sync.changedAt));
  if(direct&&!current.stale&&day===kstInput(now).slice(0,10)&&elapsed>=370&&elapsed<1020&&
    now-Date.parse(direct)>10*minute&&snap.rows?.some(r=>r.release===''))warnings.push('SONA 원본 갱신 지연 · 출고 리포트에서 현재 상태를 확인하세요.');
  if(current.stale)warnings.push(current.reason+' · SONA 원본 확인 후 최신 엑셀로 복구하세요.');
  if(sync.error)warnings.push('시트 조회 실패 · '+sync.error);
  else if(due>=360&&!(Date.parse(sync.at)>=start+due*minute))warnings.push('구글시트 수신 지연');
  if(direct&&!current.stale)warnings.push('표시 기준은 SONA 보고서입니다. 구글시트 수신 시각과 다를 수 있습니다.');
  else if(snap.source==='sheet'&&current.stale)warnings.push('시트를 다시 읽어도 원본이 같으면 출고 상태는 갱신되지 않습니다.');
  return {clocks,warnings,attention:current.stale||warnings.some(w=>w.startsWith('SONA 원본 갱신 지연'))||(!direct&&warnings.length>0)};
}

const cell=value=>esc(value||'—');
function lines(values){return values.filter(Boolean).map(esc).join('<br>')||'—';}
function showReturns(root,rows){
  const brands={MBK:'벤츠',TESLA:'테슬라',ZEEKR:'지커',VOLVO:'볼보',BYD:'BYD'};
  const sites=['전체','SONA','PH선광','PLS'];
  const options=sites.map(name=>({name,items:rows.filter(o=>name==='전체'||returnDepot(o)===name)}));
  function paint(index){
    const selected=options[index].items;
    root.innerHTML='<p>출고장으로 돌아오는 배차입니다. 출고 여부 대조와 미출고 집계에서 제외합니다.</p>'+
      '<div class="toolbar" role="group" aria-label="회송 도착지">'+options.map(({name,items},i)=>
        '<button type="button" class="btn '+(index===i?'btn-primary':'btn-ghost')+'" data-depot="'+i+'" aria-pressed="'+(index===i)+'">'+name+' '+items.length+'건</button>').join('')+'</div>'+
      (selected.length?'<div class="scroll-x"><table class="data"><thead><tr><th>편성 기사 · 회전</th><th>운송차량</th><th>브랜드 · 차종</th><th>VIN / Commission</th><th>출발지 → 도착지</th><th>구분</th></tr></thead><tbody>'+
        selected.map(o=>{
          const slot=o.formationSlot,turn=slot?.turn||o.turn,brand=brands[releaseBrand(o)];
          return '<tr><td>'+lines([slot?.driver||o.driver||'기사 미지정',Number(turn)>0&&turn+'회전'])+'</td><td>'+cell(o.vehicleNo)+'</td><td>'+lines([brand,o.model])+'</td><td>'+cell(o.vin||o.commission)+'</td><td>'+cell(o.origin)+' → '+cell(o.destination)+'</td><td><span class="badge gray">회송 · '+esc(returnDepot(o))+'</span></td></tr>';
        }).join('')+'</tbody></table></div>':'<p>해당하는 회송 배차가 없습니다.</p>');
    root.querySelectorAll('[data-depot]').forEach(b=>b.onclick=()=>paint(Number(b.dataset.depot)));
  }
  paint(0);
}
function tableRow(item,stale,yardFailed){
  const {order:o,changes,notes}=item,source=item.row||item.old;
  const slot=o?.formationSlot,turn=slot?.turn||o?.turn;
  const sameNumber=source?.commission&&commissionKey(source.commission)===commissionKey(o?.vin);
  const crew=slot?.driver||o?.driver||(o?'기사 미지정':'배차 미연결');
  const status=item.category==='route'?'출고 대상 확인':item.conflict?'연결 보류':stale?'현재 출고 미확인':releaseStatus(item.row);
  const badge=item.reason?'<span class="badge '+(item.conflict?'red':item.category==='route'?'gray':'amber')+'">'+esc(item.reason)+'</span><br>':'';
  return '<tr><td><strong>'+cell(crew)+'</strong><br>'+lines([[Number(turn)>0&&turn+'회전',o?.vehicleNo].filter(Boolean).join(' · '),[source?.tp&&'SONA T/P '+source.tp,source?.truck,source?.driver].filter(Boolean).join(' · '),[item.truckCheck,item.driverCheck].filter(Boolean).join(' · ')])+'</td>'+
    '<td><strong>'+cell(o?.vin||source?.vin)+'</strong><br>'+lines([source?.vin!==o?.vin&&o&&source?.vin,source?.commission!==String(o?.vin)&&source?.commission&&(sameNumber?'SONA '+source.commission+' · 앞자리 0 보정 일치':source.commission),o?.model||source?.model])+'</td>'+
    '<td>'+lines([o&&'배차 '+o.date+' · '+(o.origin?o.origin+' → ':'')+(o.destination||'도착지 미입력'),source&&'SONA '+source.day+' · '+(source.destination||'도착지 미입력')])+'</td>'+
    '<td>'+lines([[status,source?.status].filter(Boolean).join(' · '),[source?.approval&&'승인 '+source.approval,source?.release&&'반출 '+source.release].filter(Boolean).join(' · ')])+'</td>'+
    '<td>'+lines([source&&'SONA '+(locationOf(source)||'미등록'),o&&(yardFailed?'배차판 위치 확인 필요':'배차판 '+(item.yard?.position||'미등록')+(item.yard?.origin?' ('+item.yard.origin+')':''))])+'</td>'+
    '<td>'+badge+lines([...notes.filter(note=>note!=='미출고'),...changes,source?.dealerGroup,source?.note])+'</td></tr>';
}
export function openMvms(day,orders,onUpdate=()=>{},review=false,scope){

  let stopRefresh=()=>{};
  const body='<div class="toolbar"><button type="button" class="btn btn-primary" data-reload>최신 출고자료 조회</button><a class="btn" data-sona-link target="_blank" rel="noopener noreferrer">SONA 출고 리포트 · 일반 창</a><a class="btn" data-sona-local rel="noopener noreferrer">전용 창 · 자동 로그인</a><button type="button" class="btn btn-ghost" data-sync>구글시트 다시 확인</button></div>'+
    '<p data-sona-help class="small muted" role="status">최신 출고자료 조회는 관제 저장본을 다시 읽습니다. 전용 창은 연결 프로그램을 설치한 PC에서 사용하세요.</p>'+
    '<div data-scope></div><p data-summary aria-live="polite"></p><p role="status" data-msg></p><p data-clocks class="small"></p><p data-health role="status"></p><div data-recovery hidden><button type="button" data-rescue class="btn btn-primary">최신 엑셀로 복구</button></div><details><summary>조회 기준 · 자동 수집 안내</summary><p class="small">당일 SONA 수집 예정 · 매일 06:00~17:00 (한국시간). 미출고가 있으면 5분마다, 전부 출고되면 30분마다 수집합니다. 오늘 자료는 이 탭을 보는 동안 1분마다 다시 읽습니다. 최신 출고자료 조회는 관제에 저장된 보고서를 불러옵니다. 원본 조회 후 45분이 지나면 현재 미확인으로 표시합니다.<br>딜러도착일 기준으로 반출일이 비어 있으면 미출고입니다. 배차판은 직접 입력한 위치를 우선하고, SONA 위치는 지역 / 위치 / 번호 순서로 표시합니다.</p></details><div data-regions></div><div class="toolbar" data-filters></div><div data-table class="scroll-x"></div>'+
    '<details data-audit><summary>전체 배차 대조 및 변경 내역</summary><div data-audit-body></div></details>'+
    '<details data-restore><summary>최신 출고 리포트 등록</summary><p>SONA에서 딜러도착일 시작·종료를 '+esc(day)+'로 맞추고 출고유무와 그 외 조건을 전체로 조회한 뒤 엑셀을 내려받으세요. 반출일이 비어 있으면 미출고로 표시합니다.</p>'+
    '<label>SONA 엑셀 <input data-file type="file" accept=".xls,.xlsx"></label> <label>원본 조회 시각 (한국시간) <input data-time type="datetime-local"></label>'+
    '<p data-preview></p><label><input type="checkbox" data-all>선택한 일자의 전체 조회 결과와 대수를 확인했습니다.</label> <button class="btn btn-primary" data-apply disabled>공유 자료로 반영</button></details>';
  const returns=orders.filter(o=>o.date===day&&returnDepot(o)).sort((a,b)=>
    (a.formationSlot?.rank??Infinity)-(b.formationSlot?.rank??Infinity)||String(a.driver||'').localeCompare(b.driver||'','ko')||Number(a.turn||0)-Number(b.turn||0));
  const tabs='<div class="toolbar" role="group" aria-label="출고장 선택"><button type="button" class="btn" data-combined-tab aria-pressed="false">종합 미출고</button><button type="button" class="btn btn-primary" data-sona aria-pressed="true">벤츠 · SONA</button><button type="button" class="btn" data-ph aria-pressed="false">테슬라 · PH선광</button><button type="button" class="btn" data-pls aria-pressed="false">PLS</button><button type="button" class="btn" data-returns aria-pressed="false">회송 '+returns.length+'건</button></div>';
  openModal({title:'미출고 차량 조회',sub:day+' · 딜러도착일 기준',size:'wide',body:tabs+'<section data-overview hidden></section><section data-benz>'+body+'</section><section data-tesla hidden></section><section data-pls-panel hidden></section><section data-return-list hidden></section>',foot:'<button class="btn" data-close>닫기</button>',onClose:()=>stopRefresh(),onMount(el,close){
    el.classList.add('release-view');
    const benz=el.querySelector('[data-benz]'),tesla=el.querySelector('[data-tesla]');
    const q=s=>benz.querySelector(s),say=t=>{q('[data-msg]').textContent=t;};
    bindSonaReport(benz,day,reportUrl);
    let ph,plsView,shownStale;
    const restore=q('[data-restore]');
    q('[data-health]').after(restore);
    q('[data-rescue]').onclick=()=>{
      restore.open=true;
      q('[data-file]').focus();
      restore.scrollIntoView({block:'nearest'});
    };
    const back=el.querySelector('[data-return-list]'),pls=el.querySelector('[data-pls-panel]');
    const buttons=[el.querySelector('[data-sona]'),el.querySelector('[data-ph]'),el.querySelector('[data-pls]'),el.querySelector('[data-returns]'),el.querySelector('[data-combined-tab]')];
    const overview=el.querySelector('[data-overview]');
    const view=createReleaseView(overview,i=>buttons[i].click(),readAll,scope);
    let lastOverview=0;
    let yardRequest;
    const positions=()=>yardRequest??=workspaceRpc('mm_staff_yard',{p_day:day},{timeoutMs:8000}).finally(()=>{yardRequest=null;});
    const getPh=()=>ph??=mountPh(tesla,day,orders,view,positions);
    const getPls=()=>plsView??=mountPls(pls,day,orders,view);
    function readAll(){
      lastOverview=Date.now();
      const reads=[getPh().load(),getPls().load()];
      if(!plan&&!q('[data-file]').files.length){lastRead=Date.now();reads.push(reload(true));}
      return Promise.allSettled(reads);
    }
    buttons.forEach((btn,i)=>btn.onclick=()=>{
      if(btn.getAttribute('aria-pressed')==='true')return;
      const fromOverview=!overview.hidden;
      benz.hidden=i!==0;tesla.hidden=i!==1;pls.hidden=i!==2;back.hidden=i!==3;overview.hidden=i!==4;
      el.querySelector('.modal-body').scrollTop=0;
      buttons.forEach(b=>{b.classList.toggle('btn-primary',b===btn);b.setAttribute('aria-pressed',String(b===btn));});
      if(i===4){view.draw();if(!lastOverview||Date.now()-lastOverview>=60000)readAll();}
      else if(i===2){getPls().show(fromOverview);}
      else if(i===3){showReturns(back,returns);}
      else if(i===1){getPh().show(fromOverview);}
      else {
        if(fromOverview){filter='all';q('[data-audit]').open=false;}
        if(!snap)reload();else {paint();scheduledRead();}
      }
    });
    let snap=null,locations=[],plan=null,filter=review?'unknown':'all',auditFilter='attention',busy=false,seq=0,yardFailed=false,closed=false;
    function controls(){
      q('[data-apply]').disabled=busy||!snap||!plan||!q('[data-all]').checked||!q('[data-time]').value;
      q('[data-reload]').disabled=busy;q('[data-sync]').disabled=busy;q('[data-file]').disabled=busy;
    }
    function paintClocks(){
      if(!snap)return;
      const sync=snap.sync||{};
      const {clocks,warnings,attention}=sonaClocks(sync,snap,Date.now(),day);
      q('[data-clocks]').textContent=clocks.join('  ·  ');
      q('[data-health]').textContent=[...warnings,sync.running?'서버에서 구글시트를 확인하고 있습니다.':''].filter(Boolean).join('  /  ');
      q('[data-health]').classList.toggle('text-red',attention);
    }
    let sonaError=false;
    function paint(){
      const {comparison,report,stale}=sonaDay(day,orders,snap,yardIndex(locations));
      shownStale=stale;
      q('[data-recovery]').hidden=!!snap.at&&!stale;
      q('[data-summary]').classList.toggle('text-red',stale);
      const list=view.partition(0,vehiclesByRelease(report,comparison,'미출고'));
      const released=vehiclesByRelease(report,comparison,'출고').filter(x=>scope.classify(0,x)==='ours');
      const renderRow=item=>tableRow(item,stale,yardFailed);
      const returned=comparison.filter(x=>x.category==='return').length;
      const unresolved=comparison.filter(x=>x.category==='unknown');
      const routes=comparison.filter(x=>x.category==='route');
      const collisions=unresolved.filter(x=>x.conflict);
      const categories={
        all:[stale?'이전 반출일 공란':'전체 미출고',list],
        linked:[stale?'이전 · 배차 연결':'미출고 · 배차 연결',list.filter(x=>x.order)],
        unlinked:[stale?'이전 · 미연결':'미출고 · 미연결',list.filter(x=>!x.order)],
        released:[stale?'이전 반출 기록':'출고 완료',released],
        unknown:['배차 대조 필요',unresolved],
        route:['이동·경유 확인',routes]
      };
      q('[data-summary]').textContent=snap.at?((stale||sonaError?'현재 출고 미확인 · 이전 자료 · ':'')+
        '당사 전국 출고 '+released.length+'대 · SONA 원본 '+report.rows.length+'건 · '+(snap.source==='sheet'?'구글시트':'저장 보고서')+
        (yardPending?' · 위치 조회 중':yardFailed?' · 현장 위치 조회 지연':'')):'이 날짜에 등록한 SONA 보고서가 없습니다.';
      if(returned)q('[data-summary]').textContent+=' · SONA 회송 '+returned+'건 제외';
      paintClocks();
      view.publish(0,list,sonaError?'조회 실패':!snap.at?'자료 없음':stale?'지연 · 이전 자료':'',sonaFreshness(day,snap).at,yardPending?'위치 조회 중':yardFailed?'위치 확인 필요':'');
      if(benz.hidden)return;
      view.info(q('[data-scope]'),0);
      const filters=q('[data-filters]');
      if(!snap.at&&!['unknown','route'].includes(filter))filter='unknown';
      view.controls(q('[data-regions]'),categories[filter][1],paint);
      for(const group of Object.values(categories))group[1]=view.subset(group[1]);
      filters.innerHTML=Object.entries(categories).filter(([key])=>snap.at||key==='unknown'||key==='route').map(([key,[name,rows]])=>'<button type="button" data-filter="'+key+'" aria-pressed="'+(key===filter)+'" class="btn '+(key===filter?'btn-primary':'btn-ghost')+'">'+name+' '+rows.length+'</button>').join('');
      if(unresolved.length||routes.length){
        filters.insertAdjacentHTML('beforeend','<p class="small"><strong>배차 기준</strong> · <span class="badge red">번호 중복·충돌 '+collisions.length+'건</span> · 원본 확인 '+(unresolved.length-collisions.length)+'건 · 이동·경유 '+routes.length+'건<br>미출고 대수는 SONA 반출일이 빈 차량만 집계합니다. 중복·충돌 건은 자동 연결을 보류합니다.</p>');
      }
      filters.querySelectorAll('button').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;paint();});
      const rows=categories[filter][1];
      q('[data-table]').innerHTML=rows.length?'<table class="data"><thead><tr>'+['편성 기사 · 회전 · 운송차량','VIN / Commission','일자 · 출발지 → 도착지','출고 여부 · 반출일','상품차량 위치','확인 사항'].map(t=>'<th scope="col">'+t+'</th>').join('')+'</tr></thead><tbody>'+rows.map(renderRow).join('')+'</tbody></table>':(snap.at?'<p>해당 조건의 차량이 없습니다.</p>':'');
      const audit=q('[data-audit]');
      audit.hidden=!snap.at;
      function showAudit(){
        if(!audit.open)return;
        const items=comparison;
        const groups={attention:['확인 필요',items.filter(x=>x.category==='attention')],matched:['일치',items.filter(x=>x.category==='matched')],unknown:['배차 대조 필요',unresolved],route:['이동·경유 확인',routes],source:['배차 미연결',items.filter(x=>x.category==='source')],changes:['변경',items.filter(x=>x.changes.length)]};
        for(const group of Object.values(groups))group[1]=view.subset(group[1].filter(x=>!x.row||scope.classify(0,x)==='ours'));
        const area=q('[data-audit-body]'),results=groups[auditFilter][1];
        area.innerHTML='<div class="toolbar">'+Object.entries(groups).map(([key,[label,entries]])=>'<button class="btn" type="button" data-group="'+key+'" aria-pressed="'+(auditFilter===key)+'">'+label+' '+entries.length+'</button>').join('')+'</div>'+
          (results.length?'<div class="scroll-x"><table class="data"><thead><tr>'+['편성','VIN / Commission','일자 · 도착지','승인 · 반출','위치','확인 사항'].map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+results.map(renderRow).join('')+'</tbody></table></div>':'<p>해당 내역이 없습니다.</p>');
        area.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{auditFilter=b.dataset.group;showAudit();});
      }
      audit.ontoggle=showAudit;showAudit();
    }
    let yardPending=false,readId=0;
    async function readLatest(){
      const id=++readId;
      let result;
      const yard=positions().then(rows=>Array.isArray(rows)?rows:null,()=>null).then(rows=>{result=rows;});
      const data=await workspaceRpc('mm_sona_sheet_view',{p_day:day},{timeoutMs:12000});
      if(closed||id!==readId)return;
      if(!Array.isArray(data?.rows))throw Error('SONA 저장 자료 형식을 확인하세요.');
      sonaError=false;snap=data;
      function applyPositions(){
        yardPending=false;
        yardFailed=!result;
        if(!yardFailed){locations=result;onUpdate(day,snap,locations);}
      }
      if(result!==undefined){applyPositions();return;}
      // Position lookup is optional. Retain the last manual positions until the new ones arrive.
      yardPending=true;
      void yard.then(()=>{
        if(closed||id!==readId||snap!==data||sonaError)return;
        const box=q('[data-table]'),left=box.scrollLeft,top=box.scrollTop;
        applyPositions();paint();
        box.scrollLeft=left;box.scrollTop=top;
      });
    }
    async function reload(auto=false){
      if(busy)return;busy=true;controls();if(auto!==true||!snap)say('관제 저장 자료 조회 중…');
      try{
        const before=sonaError?null:snap,oldLocations=locations,oldFailed=yardFailed,wasPending=yardPending;
        await readLatest();if(closed)return;
        if(auto===true){
          if(before) {
            const list=q('[data-table]'),left=list.scrollLeft,top=list.scrollTop;
            if(wasPending===yardPending&&oldFailed===yardFailed&&JSON.stringify(oldLocations)===JSON.stringify(locations)&&shownStale===sonaFreshness(day,snap).stale&&JSON.stringify(before.sync)===JSON.stringify(snap.sync)&&before.at===snap.at&&before.source===snap.source&&before.revision===snap.revision&&JSON.stringify(before.rows)===JSON.stringify(snap.rows))paintClocks();
            else {paint();list.scrollLeft=left;list.scrollTop=top;}
            say('');return;
          }
        }
        plan=null;q('[data-all]').checked=false;q('[data-preview]').textContent='';q('[data-file]').value='';
        paint();
        const at=sonaFreshness(day,snap).at;
        const same=before&&at&&at===sonaFreshness(day,before).at;
        say(auto===true?'':!at?'선택일의 출고 원본 시각을 확인할 수 없습니다.':
          (same?'추가 수신 없음 · ':'저장 자료 조회 완료 · ')+'원본 '+formatTime(at)+(shownStale?' · 지연 중입니다. SONA 리포트를 직접 확인하세요.':''));
      }catch(e){yardPending=false;sonaError=true;view.publish(0,[],'조회 실패');if(snap)paint();say('저장 자료 조회 실패 · '+(snap?.at?'마지막 확인 자료를 표시합니다. ':'')+'다시 조회하세요. '+e.message);}
      finally{busy=false;controls();}
    }
    q('[data-reload]').onclick=()=>reload();
    q('[data-sync]').onclick=async()=>{
      if(busy)return;
      const before=snap?.sync?.sourceAt;
      busy=true;controls();say('서버에서 구글시트 원본 시각을 확인하고 있습니다…');
      try{
        await workspaceRpc('mm_sona_sheet_request',{});
        const until=Date.now()+110000;
        while(!closed && Date.now()<until){
          await new Promise(resolve=>setTimeout(resolve,2000));
          if(closed)return;
          const status=await workspaceRpc('mm_sona_sheet_status',{},{timeoutMs:12000});
          if(status.running)continue;
          if(status.error){if(snap){snap.sync=status;paint();if(!yardFailed)onUpdate(day,snap,locations);}throw Error(status.error);}
          await readLatest();if(closed)return;paint();
          say(!status.sourceAt||status.sourceUnverified?'구글시트 수정 시각 확인 불가':before===status.sourceAt?'구글시트 변경 없음 · 기존 기준 시각을 유지합니다.':'구글시트 수정 시각이 변경되었습니다. 위 표시 기준을 확인하세요.');return;
        }
        if(!closed)throw Error('서버 응답이 지연됩니다. 최신 출고자료 조회로 결과를 확인하세요.');
      }catch(e){say('최신 조회 실패 · 기존 자료를 유지합니다. '+e.message);}
      finally{busy=false;controls();}
    };
    q('[data-all]').onchange=q('[data-time]').oninput=controls;
    q('[data-file]').onchange=async e=>{
      const id=++seq,file=e.target.files[0];plan=null;q('[data-all]').checked=false;q('[data-preview]').textContent='';controls();
      if(!file)return;
      try{
        if(file.size>12*1024*1024)throw Error('하루 전체 조회 파일로 나누어 선택하세요.');
        const lib=await loadWorkbookLibrary(),rows=parseReport(await file.arrayBuffer(),lib,day);
        if(id!==seq)return;
        const preview=sonaDay(day,orders,{rows},yardIndex(locations)).report.rows;
        if(new Set(rows.map(r=>r.vin)).size!==rows.length)throw Error('중복 차대번호가 있습니다. 원본을 확인하세요.');
        plan=rows;q('[data-time]').value=kstInput(file.lastModified);
        q('[data-preview]').textContent='원본 '+rows.length+'대 · 회송 제외 후 출고 '+preview.filter(r=>r.release).length+'대 · 미출고 '+preview.filter(r=>!r.release).length+'대';say('');
      }catch(e){if(id===seq)say(e.message);}finally{controls();}
    };
    q('[data-apply]').onclick=async()=>{
      if(busy||!plan||!snap||!q('[data-all]').checked)return;
      busy=true;controls();say('저장 중…');
      try{
        const at=new Date(q('[data-time]').value+':00+09:00').toISOString();
        const cutoff=(!snap.sync?.sourceUnverified&&snap.sync?.sourceAt)||snap.sync?.changedAt;
        if(snap.source==='sheet'&&Date.parse(at)<Date.parse(cutoff))throw Error('선택한 엑셀이 최신 시트 자료보다 이전입니다. 원본 조회 시각을 확인하세요.');
        await workspaceRpc('mm_mvms_report',{p_day:day,p_rows:plan,p_expected:snap.revision,p_at:at});
        await readLatest();if(closed)return;
        plan=null;q('[data-preview]').textContent='';q('[data-file]').value='';q('[data-all]').checked=false;restore.open=false;paint();say(snap.source==='sheet'?'최신 구글시트가 우선 표시됩니다.':'출고 자료를 반영했습니다.');
      }catch(e){say(e.message);}finally{busy=false;controls();}
    };
    let lastRead=Date.now();
    function scheduledRead(fromTimer=false){
      if(!el.isConnected){stopRefresh();return;}
      if((benz.hidden&&!view.visible())||document.hidden||busy)return;
      if(snap&&shownStale!==sonaFreshness(day,snap).stale)paint();else paintClocks();
      if(q('[data-file]').files.length||plan||day!==kstInput(Date.now()).slice(0,10))return;
      if(fromTimer!==true&&Date.now()-lastRead<55000)return;
      lastRead=Date.now();
      reload(true);
    }
    const timer=setInterval(()=>scheduledRead(true),60000);
    document.addEventListener('visibilitychange',scheduledRead);
    window.addEventListener('hashchange',close,{once:true});
    stopRefresh=()=>{ph?.stop();plsView?.stop();window.removeEventListener('hashchange',close);closed=true;clearInterval(timer);document.removeEventListener('visibilitychange',scheduledRead);};
    if(review)reload();else buttons[4].click();
  }});
}
