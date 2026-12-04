import {refreshFleetClasses,fleetClass} from '../core/fleet.js';
import {rotationClasses,rotationBookings} from '../core/rotation-bookings.js';
import {state} from '../core/data.js';
import {workspaceRpc} from '../core/supabase-session.js';
import {ensureWorkspaceStores,referencePeriod,rotationDay} from '../core/supabase-cloud.js';
import {referenceList,referenceSheet} from '../core/dispatch-reference-store.js';
import {rosterMonth,rosterSheets} from '../core/metro-fixed.js';
import {types,leaveTypes,fleetPairs,seedRotation,referenceLeave,eligibility,place,entriesOn} from '../core/fixed-rotation.js';
import {esc,todayStr,addDays,openModal} from '../core/utils.js';
import {validDate} from '../core/schedule.js';
import {evaluate} from '../core/evaluation.js';

export async function fixedRotationBoard(host){
 let date=todayStr(),board,entries=[],sheet,pairs,leave,seed,scores,period,loadId=0;
 let selected='A',bookingFilter='',bookings,bookingError='',classes=new Map(),excluded=0;
 const classOf=r=>r.fleet||classes.get(r.vehicle);
 const sameGroup=(a,b)=>a.type===b.type&&classOf(a)===classOf(b);
 const dayInput=document.createElement('input');dayInput.type='date';dayInput.value=date;dayInput.className='input';
 host.innerHTML=`<style>
 .fr-tools{display:flex;align-items:center;flex-wrap:wrap;gap:9px;margin:12px 0}.fr-tools label{display:flex;align-items:center;gap:8px}.fr-grid{display:flex;overflow-x:auto;align-items:stretch;gap:12px;padding-bottom:12px}
 .fr-column{flex:1 0 218px;max-width:320px;background:#f3f6fa;border:1px solid #cad5e2;border-top:4px solid #216681;border-radius:10px;padding:10px}.fr-column h4{font-size:16px;margin:0}.fr-column ol{list-style:none;margin:10px 0 0;padding:0}.fr-column li{margin:8px 0;background:white;border:1px solid #d9e1ea;border-radius:7px;padding:9px}.fr-column li[data-first]{border:2px solid #157459}.fr-column li[data-held]{background:#fcf5e9}.fr-column small{display:block}.fr-order{font-weight:700;color:#234665}.fr-column .btn{margin:5px 4px 0 0}
 .fr-classes{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.fr-classes [aria-pressed=true]{background:#174b70;color:white}.fr-status{display:inline-block;font-weight:700;padding:3px 8px;border-radius:5px;margin-top:5px;background:#fff0cf;color:#623b08}.fr-status[data-state=booked]{background:#d8eafa;color:#174873}.fr-status[data-state=free]{background:#e4f4e9;color:#16562e}
 </style><h3>고정차량 차종별 순번</h3><div class="fr-tools"><label data-day>운영일</label><button class="btn" data-refresh>최신 순번 조회</button></div><section data-result></section>`;
 host.querySelector('[data-day]').append(dayInput);
 const result=host.querySelector('[data-result]');
 const name=r=>state.drivers.find(x=>x.id===r.driver)?.name||'기사 연결 확인';
 const plate=r=>state.equipment.find(x=>x.id===r.vehicle)?.plateNo||'차량 연결 확인';
 const read=()=>workspaceRpc('tms_fixed_rotation',{p_day:date});
 async function load(){
  if(!validDate(date))return;
  const id=++loadId;result.textContent='운영 순번과 기사·차량 원장을 확인하고 있습니다…';
  try{
   const [saved,books]=await Promise.all([read(),referenceList(),ensureWorkspaceStores(['drivers','equipment','settings','assignments']),refreshFleetClasses()]);
   if(id!==loadId||!host.isConnected)return;
   const month=date.slice(0,7),candidates=books.filter(b=>b.kind==='metro').flatMap(b=>rosterSheets(b).map(s=>({b,s,m:rosterMonth(s.name)})))
    .filter(x=>x.m<=month).sort((a,b)=>b.m.localeCompare(a.m));
   const source=candidates[0];
   const [ref,dayRows]=await Promise.all([source?referenceSheet(source.b.id,source.s.name):null,
    rotationDay(date).then(rows=>({rows}))]);
   if(id!==loadId||!host.isConnected)return;
   board=saved;sheet=ref;pairs=fleetPairs(state.drivers,state.equipment);
   classes=new Map(state.equipment.map(eq=>[eq.id,fleetClass({vehicleNo:eq.plateNo},[],state.settings.fleet).code]));
   bookings=dayRows.rows?rotationBookings(date,dayRows.rows,state.assignments,state.drivers,state.equipment):null;
   bookingError=dayRows.error||'';
   seed=!board.day&&sheet?seedRotation(sheet,state.drivers,pairs,date):null;
   entries=seed?seed.entries:entriesOn(board,date);
   // Keep the classification recorded on historical dates. Start a transferred equipment at the end of its new queue.
   const historical=board.day===date&&date<todayStr(),transferred=[];
   entries=entries.filter(r=>{
    if(!historical&&r.fleet&&r.fleet!==classes.get(r.vehicle)){transferred.push({...r,fleet:classes.get(r.vehicle)});return false;}
    return true;
   }).concat(transferred);
   excluded=entries.filter(r=>!Object.hasOwn(rotationClasses,classOf(r))).length;
   entries=entries.filter(r=>Object.hasOwn(rotationClasses,classOf(r)));
   if(!entries.some(r=>classOf(r)===selected))selected=Object.keys(rotationClasses).find(c=>entries.some(r=>classOf(r)===c))||'A';
   leave=referenceLeave(sheet,state.drivers,date);
   scores=null;period='';draw();
  }catch(e){if(id!==loadId)return;
   result.textContent=/size|large|serialize|크기|용량|MB|quota/i.test(e.message)?'순번 자료가 너무 커서 조회하지 못했습니다. 기간을 좁혀 다시 시도해 주세요.':'순번 조회 실패 · '+e.message;
   const retry=document.createElement('button');retry.className='btn';retry.textContent='다시 조회';retry.onclick=load;result.append(' ',retry);}
 }
 async function save(next,reason,expected){
  if(!host.isConnected||expected.day!==date||expected.rev!==board.revision)throw Error('조회 기준이 바뀌었습니다. 순번을 다시 확인하세요.');
  next=next.map(r=>({...r,fleet:classOf(r)}));
  const saved=await workspaceRpc('tms_save_fixed_rotation',{p_day:date,p_revision:expected.rev,p_entries:next,p_reason:reason});
  if(saved.day!==expected.day||saved.revision<=expected.rev||JSON.stringify(saved.entries.map(r=>[r.vehicle,r.driver,r.type,r.off,r.fleet]))!==JSON.stringify(next.map(r=>[r.vehicle,r.driver,r.type,r.off,r.fleet])))throw Error('저장 결과를 다시 조회해 주세요.');
  if(host.isConnected&&date===expected.day){board=saved;entries=entriesOn(board,date);seed=null;draw();}
 }
 function edit(action,old){
  const expected={day:date,rev:board.revision},isEdit=action==='추가'||action==='수정';
  const list=[...pairs.values()].filter(p=>classes.get(p.eq.id)===selected&&!entries.some(r=>r.vehicle!==old?.vehicle&&(r.vehicle===p.eq.id||r.driver===p.driver.id))).sort((a,b)=>a.driver.name.localeCompare(b.driver.name,'ko'));
  const rank=old?entries.filter(r=>sameGroup(r,old)).indexOf(old)+1:1;
  const reason=old?name(old)+' '+action:action;
  const select=(items,v)=>items.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('');
  openModal({title:'고정차량 순번 · '+action,sub:date+(old?' · '+name(old)+' · '+plate(old):''),body:`
    ${isEdit?`<div class="form-grid"><label>기사명·차량번호 검색<input class="input" type="search" data-search></label>
    <label>등록 기사 · 연결 차량<select class="select" data-pair></select></label>
    <label>운영 차종<select class="select" data-type>${select(types,old?.type)}</select></label>
    <label>차종 내 순번<input class="input" type="number" min="1" step="1" data-rank value="${rank}"></label>
    <label>당일 휴무<select class="select" data-off>${select(['별도 휴무 없음',...leaveTypes],old?.off||'별도 휴무 없음')}</select></label></div>`:''}
    ${action==='삭제'?'<p>이 날짜의 운영 순번에서 제외합니다. 기사·차량 원장과 이전 날짜 기록은 보존합니다.</p>':''}
    ${action==='순번 사용'?'<p>이 차량을 같은 용차 구분·차종의 맨 아래로 이동합니다. 실제 운송 배정은 배차판에서 진행하세요.</p>':''}
    <label>변경 사유<input class="input" data-why maxlength="110" placeholder="예: 장비 교체, 개인 신청 휴무, 전월 평가 검토"></label><p role="status" data-msg></p>`,
    foot:'<button class="btn" data-close>닫기</button><button class="btn btn-primary" data-save>순번표에 저장</button>',
    onMount(el,close){const q=s=>el.querySelector(s);
     const choose=()=>{
      const p=pairs.get(q('[data-pair]').value);if(!p)return;
      q('[data-type]').value=p.driver.id===old?.driver?old.type:p.type;
      setRank();
     };
     const setRank=()=>{const type=q('[data-type]').value;q('[data-rank]').value=old?.type===type?rank:entries.filter(r=>r.vehicle!==old?.vehicle&&classOf(r)===selected&&r.type===type).length+1;};
     if(isEdit){
      const choices=()=>{const term=q('[data-search]').value.trim().replace(/\s/g,''),prior=q('[data-pair]').value||old?.driver;
       const found=list.filter(p=>(p.driver.name+p.eq.plateNo).replace(/\s/g,'').includes(term));
       q('[data-pair]').innerHTML='<option value="">기사·차량 선택</option>'+found.map(p=>`<option value="${esc(p.driver.id)}">${esc(p.driver.name)} · ${esc(p.eq.plateNo)}</option>`).join('');
       if(found.some(p=>p.driver.id===prior))q('[data-pair]').value=prior;
      };choices();q('[data-search]').oninput=choices;q('[data-pair]').onchange=choose;q('[data-type]').onchange=setRank;
     }
     q('[data-save]').onclick=async event=>{const btn=event.currentTarget;btn.disabled=true;
      try{
       const why=q('[data-why]').value.trim();if(!why)throw Error('변경 사유를 입력하세요.');
       let next=entries;
       if(isEdit){
        const p=pairs.get(q('[data-pair]').value);if(!p)throw Error('연결된 기사·차량을 선택하세요.');
        const off=q('[data-off]').value;
        next=place(entries,old?.vehicle,{vehicle:p.eq.id,driver:p.driver.id,type:q('[data-type]').value,off:leaveTypes.includes(off)?off:''},Number(q('[data-rank]').value),classOf);
       }else if(action==='삭제')next=entries.filter(r=>r.vehicle!==old.vehicle);
       else if(action==='순번 사용'){
        if(eligibility(old,pairs,date,state.equipment,leave))throw Error('휴무 또는 확인 대상 차량입니다.');
        next=place(entries,old.vehicle,old,entries.filter(r=>sameGroup(r,old)).length,classOf);
       }
       const label=action==='추가'?name(next.find(r=>!entries.some(x=>x.vehicle===r.vehicle)))+' 추가':reason;
       await save(next,(label+' · '+why).slice(0,160),expected);close();
      }catch(e){q('[data-msg]').textContent=e.message;btn.disabled=false;}
     };
    }});
 }
 async function loadScores(btn){
  const current=loadId;btn.disabled=true;btn.textContent='전월 평가 조회 중…';
  try{
   const to=addDays(date.slice(0,7)+'-01',-1),from=to.slice(0,7)+'-01';
   const {records}=await referencePeriod(from,to,()=>{},['dispatch']);
   if(current!==loadId||!host.isConnected)return;
   const evaluation=evaluate({from,to,data:{...state,dispatch:records.dispatch,incidents:[],transportHistory:[]}});
   period=from.slice(0,7);
   scores=new Map(evaluation.results.filter(r=>r.driverId&&(r.count||r.usage.checked)).map(r=>[r.driverId,r]));draw();
  }catch(e){btn.textContent='평가 다시 조회';btn.disabled=false;if(btn.isConnected)result.querySelector('[data-message]').textContent=e.message;}
 }
 function draw(){
  const currentRows=entries.filter(r=>classOf(r)===selected);
  const visible=r=>!bookingFilter||bookings?.(r).status===bookingFilter;
  const groups=types.map(t=>({t,rows:currentRows.filter(r=>r.type===t)})).filter(g=>g.rows.length);
  const blocked=r=>eligibility(r,pairs,date,state.equipment,leave);
  const available=currentRows.filter(r=>!blocked(r)).length;
  const basis=board.day?(board.day===date?'저장된 당일 순번':board.day+' 순번 이월 · 당일 변경 전'):(sheet?sheet.name+' 참고 시트에서 불러온 초안':'신규 순번표');
  result.innerHTML=`<p><b>${esc(basis)}</b> · 고정차량 전체 ${entries.length}대</p><div class="fr-classes" aria-label="고정차량 구분">${Object.entries(rotationClasses).map(([key,label])=>`<button class="btn" aria-pressed="${selected===key}" data-class="${key}">${label} · ${entries.filter(r=>classOf(r)===key).length}대</button>`).join('')}</div><p><b>${rotationClasses[selected]}</b> · 순번 후보 ${available}대 · 휴무·확인 ${currentRows.length-available}대 · ${bookings?['booked','free','review'].map((s,i)=>['배차 있음','배차 없음','배차 확인'][i]+' '+currentRows.filter(r=>bookings(r).status===s).length+'대').join(' / '):'배차 조회 미확인 · '+esc(bookingError)}</p>
   ${seed?`<p>초기 순서는 ${seed.orderDate?esc(seed.orderDate)+' 기재 순번 우선, 나머지는 명단 순':'시트 명단 순'}입니다. 담당자가 확인한 뒤 저장하세요.</p>`:''}
   ${excluded?`<p>일반 용차 또는 분류 확인 대상 ${excluded}대는 순번 적용에서 제외합니다.</p>`:''}
   ${seed?.held.length?`<p class="dr-warnings">기사·차량 연결 확인 ${seed.held.length}명 · ${seed.held.map(esc).join(', ')}</p>`:''}
   <div class="fr-tools"><button class="btn btn-primary" data-add>고정차량 추가</button>${board.day!==date?'<button class="btn" data-initialize>선택일 기준 순번 저장</button>':''}<button class="btn" data-eval>전월 평가 ${scores?'다시 조회':'보기'}</button></div>
   <div class="fr-tools"><label>배차 표시 <select class="select" data-booking-filter>${[['','전체'],['booked','배차 있음'],['free','배차 없음'],['review','배차 확인']].map(([k,v])=>`<option value="${k}" ${k===bookingFilter?'selected':''}>${v}</option>`).join('')}</select></label></div>
   <p class="small muted">차종별 위에서 아래로 진행합니다. 휴무는 당일 건너뛰고 기존 자리는 유지합니다. 순번 사용을 기록하면 같은 용차 구분·차종의 마지막으로 이동합니다.</p>
   ${scores?`<p>${esc(period)} 운영 배차 기준 평가 · 운송대수와 시스템 활용 확인일을 함께 표시합니다. 평가를 반영하려면 수정에서 순번과 사유를 입력하세요.</p>`:''}
   <p data-message role="status"></p><div class="fr-grid">${groups.map(({t,rows})=>{
    const first=rows.find(r=>!blocked(r));
    return `<section class="fr-column"><h4>${esc(t)}</h4><small>${rows.length}대 · 후보 ${rows.filter(r=>!blocked(r)).length}대</small><ol>${rows.map((r,i)=>{
     if(!visible(r))return '';
     const problem=blocked(r),score=scores?.get(r.driver),idx=entries.indexOf(r);
     const booking=bookings?bookings(r):{status:'unknown',label:'배차 조회 미확인'};
     return `<li ${r===first?'data-first':''} ${problem?'data-held':''}><span class="fr-order">${i+1}순위</span> <b>${esc(name(r))}</b><small>${esc(plate(r))}</small><span class="fr-status" data-state="${booking.status}">${esc(booking.label)}</span>
      <small>${esc(problem||(r===first?'다음 순번 후보':'대기'))}</small>${scores?`<small>${score?esc(score.grade)+'등급 · '+score.total+'점 · '+score.count+'대 · 활용 여부 확인 '+score.usage.checked+'일':'미평가'}</small>`:''}
      <button class="btn btn-sm" data-index="${idx}" data-act="수정">수정</button><button class="btn btn-sm" data-index="${idx}" data-act="삭제">삭제</button>${!problem?`<button class="btn btn-sm" data-index="${idx}" data-act="순번 사용">순번 사용</button>`:''}</li>`;
    }).join('')||'<li>해당 조건의 차량 없음</li>'}</ol></section>`;
   }).join('')||'<p>선택한 용차 구분에 등록된 차량이 없습니다. 고정차량 추가에서 기사와 연결 차량을 선택하세요.</p>'}</div>
   <details><summary>당일 변경 이력 (${board.history.length}건 · 최근 20건)</summary><ol>${board.history.map(h=>`<li>${esc(new Date(h.saved_at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul'}))} · ${esc(h.reason)}</li>`).join('')}</ol></details>`;
  result.querySelector('[data-booking-filter]').onchange=e=>{bookingFilter=e.target.value;draw();};
  for(const b of result.querySelectorAll('[data-class]'))b.onclick=()=>{selected=b.dataset.class;draw();};
  result.querySelector('[data-add]').onclick=()=>edit('추가');
  result.querySelector('[data-initialize]')?.addEventListener('click',()=>edit('기준 순번 저장'));
  result.querySelector('[data-eval]').onclick=e=>loadScores(e.currentTarget);
  result.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>edit(b.dataset.act,entries[Number(b.dataset.index)]));
 }
 dayInput.onchange=()=>{if(validDate(dayInput.value)){date=dayInput.value;load();}else dayInput.value=date;};
 host.querySelector('[data-refresh]').onclick=load;
 await load();
}
