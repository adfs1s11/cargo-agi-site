import {stages,completedStage,adjacentPlan,fitSlots} from '../core/kgm-wait.js';
import {filters,wire,warning} from './kgm-wait.js';
import {zoneLabel} from '../core/kgm-planner.js';
import {bandClass} from './kgm-display.js';
import {loadSizes,manualRegions} from '../core/kgm-capacity.js';
import {esc} from '../core/utils.js';
import {ZONES,inventory,splitOrders,freeOrder,orderZone} from '../core/kgm-capacity.js';
import {KGM_AVAILABILITY as AVAIL} from '../core/kgm-model.js';

export function zoneStrip(data,turn=1,buttons=false){
 const {regions}=inventory(data,turn);
 const tally=new Map();
 for(const o of data.orders)if(freeOrder(o)){
  const key=orderZone(o,data.planning);
  tally.set(key,(tally.get(key)||0)+1);
 }
 const tag=buttons?'button':'div';
 return `<div class="kc-tiles">${regions.map(({zone,count,capacity,held,shortage},i)=>
  `<${tag} class="kc-tile kc-z${i}" ${buttons?'type="button" data-filter-card="'+zone+'" aria-pressed="false"':''}>
   <b>${zoneLabel(zone)}</b><span>가용 <strong>${count}</strong>대</span><span>CAPA <strong>${capacity}</strong>대</span>
   <small>${i===4?'차량 권역 지정 필요'+(tally.get('코드 확인')?' · 코드 확인 '+tally.get('코드 확인')+'대':''):('미편성 '+(tally.get(zone)||0)+'대')}${held?' · 대기 '+held+'세트':''}${shortage?' · 재확인 '+shortage:''}</small>
  </${tag}>`).join('')}</div>`;
}
export function capacityBar(data){
 if(!data.planning?.capacity)return '';
 return `<section class="kc-summary"><div class="kc-inline"><b>권역별 가용 차량 · 1회전</b><span>CAPA는 새로 편성할 수 있는 상품차량 대수</span>
 ${data.canWrite?'<button class="btn btn-sm" data-action="zones">차량 권역 · 가용 설정</button><button class="btn btn-primary btn-sm" data-action="capacity">CAPA 묶음 편성</button>':''}</div>${zoneStrip(data)}</section>`;
}
const selectZone=(key,value,first,disabled=false)=>`<select aria-label="${first}" data-${key} ${disabled?'disabled':''}><option value="">${first}</option>${ZONES.map(z=>'<option value="'+z+'" '+(value===z?'selected':'')+'>'+zoneLabel(z)+'</option>').join('')}</select>`;

const sum=arr=>arr.reduce((a,b)=>a+b,0);
export function openCapacity(view,data,api){
 const day=data.day;
 let turn=api.turn||1,zone='',busy=false,dirty=false,prior,screen=api.zones?'zones':'split',regions,stats;
 let manual=false,near=true,extra=false;
 const stagesOn=new Set(api.stages||Object.keys(stages)),work=api.work||new Map();
 const include=api.ids?.length?new Set(api.ids):null;
 const candidates=data.orders.filter(o=>freeOrder(o)&&(!include||include.has(o.id)));
 const sizes=()=>extra?loadSizes:[3,4,5,6,7];
 const inputs=new Map();
 const current=()=>inputs.get(turn)||{};
 function matrix(){
  return '<div class="kc-matrix"><table><thead><tr><th>권역 / 적재</th>'+sizes().map(n=>'<th>'+n+'EA × 트럭</th>').join('')+'<th>트럭 / CAPA</th></tr></thead><tbody>'+
   regions.map(r=>'<tr><th>'+zoneLabel(r.zone)+'</th>'+sizes().map(n=>'<td><input type="number" min="0" max="200" step="1" inputmode="numeric" placeholder="0" aria-label="'+zoneLabel(r.zone)+' '+n+'대 적재 트럭 대수" data-units="'+r.zone+'/'+n+'" value="'+(current()[r.zone]?.[n]||'')+'"></td>').join('')+
   '<td><b>'+r.count+'대 / '+r.capacity+'대</b></td></tr>').join('')+'</tbody></table></div>';
 }
 function setManual(){
  const counts=structuredClone(current());
  for(const el of all('[data-units]')){
   if(!el.checkValidity()){el.reportValidity();return;}
   const [key,limit]=el.dataset.units.split('/');
   (counts[key]??={})[limit]=Number(el.value);
  }
  inputs.set(turn,counts);refresh();draw();q('.kc-batches')?.scrollIntoView({block:'nearest'});
 }
 const ids=api.ids?.length?api.ids:null;
 const dialog=document.createElement('dialog');
 dialog.className='kgm-workspace kgm-dialog kc-plan';
 dialog.innerHTML=`<header><div><small>KGM · ${esc(day)}</small><h2>권역별 CAPA 편성</h2></div><button class="btn" data-back>${api.back?'배차표로 돌아가기':'닫기'}</button></header>
 <div data-body></div><div role="alert" class="kgm-error"></div><footer></footer>`;
 view.append(dialog);
 const q=sel=>dialog.querySelector(sel),all=sel=>[...dialog.querySelectorAll(sel)];
 const body=q('[data-body]'),foot=q('footer'),note=t=>q('[role=alert]').textContent=t;
 function close(){dialog.close();dialog.remove();}
 function back(){
  if(busy||dirty&&!confirm('저장하지 않은 권역·가용 설정을 닫을까요?'))return;
  close();api.back?.();
 }
 dialog.oncancel=e=>{e.preventDefault();back();};q('[data-back]').onclick=back;
 async function save(action,params,confirmation){
  if(busy||!confirm(confirmation))return;
  const hash=JSON.stringify([action,params]);
  if(!prior||prior.hash!==hash)prior={hash,key:crypto.randomUUID()};
  busy=true;dialog.inert=true;note('저장 중…');
  try{
   const result=await api.save(action,params,prior.key);
   close();await api.saved(action,result,turn);
  }catch(err){note(err.message||'저장하지 못했습니다. 다시 조회하세요.');}
  finally{busy=false;dialog.inert=false;}
 }
 function zones(){
  screen='zones';note('');
  const past=day<data.planning.capacity.today;
  const list=data.resources.filter(r=>r.active);
  body.innerHTML=`<div class="kc-inline"><b>차량별 기본 권역과 운송일 변경</b><button class="btn btn-sm" data-preview-split>묶음 미리보기</button></div>
   <p>기본 권역은 오늘부터 적용됩니다. ${esc(day)} 하루만 다르게 운행하면 ‘이날만 변경’에서 지정하세요. 날짜별 상태를 지정하지 않은 활성 차량은 기본 가용입니다. 휴무·정비는 따로 지정하세요. 미확인으로 지정한 차량은 확인 후 가용으로 변경하세요.</p>
   <div class="kc-vehicle-list"><table><thead><tr><th>기사 · 차량</th><th>CAPA</th><th>기본 권역</th><th>이날만 변경</th><th>운송일 가용 상태</th><th>${turn}회전</th></tr></thead><tbody>
   ${list.map((r,i)=>`<tr data-unit="${i}"><td><b>${esc(r.driverName)}</b> · ${esc(r.vehicleNo||r.tp)}</td>
   <td>${Number(r.capacity)}대</td><td>${selectZone('base-zone',r.baseZone,'미지정',past)}</td>
   <td>${selectZone('day-zone',r.dayZone,'기본 적용')}</td>
   <td>${r.availability==='unknown'?'<label><input type="checkbox" data-confirm> 미확인 → 가용 확인</label>':esc(AVAIL[r.availability])}</td>
   <td data-reason-text>${esc(stats.find(s=>s.r.id===r.id)?.reason||'가용')}</td></tr>`).join('')}</tbody></table></div>`;
  foot.innerHTML='<span data-changes>변경 없음</span><button class="btn btn-primary" data-apply disabled>권역 · 가용 저장</button>';
  const collect=()=>all('[data-unit]').flatMap(tr=>{
   const r=list[+tr.dataset.unit],baseZone=tr.querySelector('[data-base-zone]').value,dayZone=tr.querySelector('[data-day-zone]').value,confirm=!!tr.querySelector('[data-confirm]')?.checked;
   return !confirm&&baseZone===(r.baseZone||'')&&dayZone===(r.dayZone||'')?[]:[{id:r.id,baseZone,dayZone,confirm,zoneRev:r.zoneRev}];
  });
  body.onchange=e=>{
   if(e.target.matches('[data-confirm]')){
    const tr=e.target.closest('[data-unit]'),reason=stats[+tr.dataset.unit].reason;
    tr.querySelector('[data-reason-text]').textContent=e.target.checked&&reason==='상태 확인'?'가용 저장 예정':reason;
   }
   const changes=collect();dirty=!!changes.length;
   q('[data-apply]').disabled=!dirty;
   q('[data-changes]').textContent='변경 '+changes.length+'대 · 가용 확인 '+changes.filter(r=>r.confirm).length+'대';
  };
  q('[data-apply]').onclick=()=>{
   const changes=collect();
   if(changes.length)save('zones',{changes},day+' · 차량 '+changes.length+'대의 설정을 저장할까요?\n기본 권역은 오늘부터, 이날만 변경과 가용 확인은 선택한 날짜에만 반영됩니다.\n가용 확인 '+changes.filter(r=>r.confirm).length+'대 · 기사 배정 없음');
  };
  q('[data-preview-split]').onclick=()=>{
   if(dirty)return note('변경한 권역·가용 설정을 먼저 저장하세요.');
   screen='split';body.onchange=null;draw();
  };
 }
 function refresh(){({regions,stats}=inventory(data,turn));if(manual)regions=manualRegions(current());}
 function draw(){
  note('');
  const filtered=candidates.filter(o=>stagesOn.has(completedStage(work.get(o.id))));
  const {batches,left,counts,total,rank}=near?adjacentPlan(data,filtered,regions,work,Date.now()):splitOrders(data,filtered.map(o=>o.id),regions,manual);
  const shown=batches.filter(b=>!zone||b.zone===zone),n=sum(shown.map(b=>b.rows.length));
  const chosen=zone?counts[zone]:total;
  const remainder=left.filter(l=>!zone||l.zone===zone);
  const free=inventory(data,turn).regions;
  const awaiting=fitSlots(shown,free);
  body.innerHTML=`<div class="kc-inline"><b>① ${near?'인접지 우선':manual?'전지역 코드순':'배차판 순서'}</b><span>→</span><b>② CAPA 묶음 확인</b><span>→</span><span>③ 기사 선택</span>
   <label>회전 <select data-cap-turn>${Array.from({length:20},(_,i)=>'<option value="'+(i+1)+'" '+(turn===i+1?'selected':'')+'>'+(i+1)+'회전</option>').join('')}</select></label>
   <button class="btn btn-sm" data-zones>차량 권역 · 가용 설정</button></div>
   <div class="kc-inline kc-method"><button class="btn" data-mode="fleet" aria-pressed="${!manual}">가용 차량 기준</button><button class="btn" data-mode="manual" aria-pressed="${manual}">적재 대수 × 트럭 대수</button><label><input type="checkbox" data-near ${near?'checked':''}> 인접지 우선</label></div>
   ${filters(candidates,work,stagesOn)}
   ${near?'<p class="kw-hint">권역별 장기 대기 차량부터 같은 출발지에서 동일 도착지 → 동일 지역 → 가까운 지역 코드 순으로 묶습니다. 기타는 경로가 일치해야 하며 코드 미확인은 따로 남깁니다.</p>':''}
   ${manual?'<div class="kw-tools"><b>예시　5EA × 2대 = 상품차량 10대</b><button type="button" class="btn btn-sm" data-extra>2·8대 칸 표시</button></div>'+matrix()+'<div class="kc-inline"><button class="btn btn-primary" data-calc>묶음 계산</button><button class="btn" data-clear>이번 회전 초기화</button><span data-prompt role="status">큰 장비부터 편성 · 기사 선택 시 등록된 가용 장비 확인</span></div>':''}
   <p>${ids?'선택 '+ids.length+'대 중':'전체 배차 중'} 미편성 ${total}대 · ${manual?'기존 편성 및 운송 중·완료 건은 제외합니다.':'가용 확인 전, 회전 미지정, 기편성, 운송 중·완료 회전은 제외합니다.'}</p>
   <div class="kc-inline"><button class="btn btn-sm" data-area="" aria-pressed="${!zone}">전체</button>
   ${ZONES.map(z=>`<button class="btn btn-sm" data-area="${z}" aria-pressed="${z===zone}">${zoneLabel(z)} ${counts[z]}대</button>`).join('')}
   <span>수도권에 충청·강원 포함 · 호남에 제주 포함 · 기타는 외부 출발 이동·회수</span></div>
   <div class="kc-limits">${regions.filter(r=>ZONES.includes(r.zone)&&(!zone||zone===r.zone)).map(r=>`<div class="kc-line"><b>${zoneLabel(r.zone)}</b>
    <span>${manual?"입력":"가용"} ${r.count}대 · CAPA ${r.capacity}대${r.held?' · 대기 '+r.held+'세트':''}${r.shortage?' · 가용 재확인 '+r.shortage+'세트':''}</span>
    <div>${r.slots.map((k,i)=>`<span class="kc-slot"><button aria-label="${zoneLabel(r.zone)} ${i+1}번째 앞당기기" data-swap="${r.zone}/${i}/-1" ${i?'':'disabled'}>‹</button><b>${k}대</b><button aria-label="${zoneLabel(r.zone)} ${i+1}번째 뒤로" data-swap="${r.zone}/${i}/1" ${i+1===r.slots.length?'disabled':''}>›</button></span>`).join('')||'<small>추가 편성 가능한 차량 없음</small>'}</div></div>`).join('')}</div>
   <p>숫자 양옆 화살표로 적재 한도 순서를 바꾸면 아래 묶음이 다시 나뉩니다. 각 묶음을 눌러 순번과 차대번호를 확인하세요.</p>
   ${manual&&awaiting?`<p class="kc-short">${awaiting}묶음은 현재 같은 권역·회전에서 요청 대수 이상을 적재할 가용 장비가 부족합니다. 미리보기 상태입니다. 장비 대수와 권역을 가용 현황에 맞춘 뒤 저장하세요.</p>`:""}<div class="kc-batches">${shown.map((b,i)=>`<details class="${bandClass(i+1)}"><summary><strong>${i+1} · ${zoneLabel(b.zone)}</strong><b>${b.rows.length} / ${b.limit}대</b>${!b.vehicleLimit?'<span class="kw-unfit">가용 부족</span>':b.vehicleLimit!==b.limit?'<span>'+b.vehicleLimit+'대 장비 사용</span>':''}${warning(b.rows[0],work.get(b.rows[0].id))}<span>${esc([...new Set(b.rows.map(o=>o.destination))].join(' → '))}</span></summary>
    ${b.rows.map(o=>'<div>'+rank.get(o.id)+'번 · '+esc(o.model)+' · '+esc(o.chassis)+' · '+esc(o.destination)+' · '+stages[completedStage(work.get(o.id))]+' '+warning(o,work.get(o.id))+'</div>').join('')}</details>`).join('')}</div>
   ${remainder.length?'<details class="kc-leftover"><summary><b>미편성 '+(chosen-n)+'대</b> · '+remainder.map(l=>zoneLabel(l.zone)+' '+l.rows.length+'대').join(' · ')+'　목록 보기</summary><p>가용 차량과 권역을 확인하거나 다음 회전에서 편성하세요. 코드 확인 건은 도착지·지역 코드를 먼저 확인하세요.</p>'+remainder.map(l=>l.rows.map(o=>'<p>'+zoneLabel(l.zone)+' · '+rank.get(o.id)+'번 · '+esc(o.model)+' · '+esc(o.chassis)+' · '+esc(o.destination)+'</p>').join('')).join('')+'</details>':''}
   ${!chosen?'<p>편성할 미배차 차량이 없습니다. 기존 묶음은 편성 세트에서 확인하세요.</p>':''}`;
  foot.innerHTML=`<b>${turn}회전 · ${shown.length}묶음 ${n}대 · 미편성 ${chosen-n}대</b><button class="btn btn-primary" data-prepare ${n&&shown.length<=200&&!(manual&&awaiting)?'':'disabled'}>묶음 저장 후 기사 선택</button>`;
  if(shown.length>200)note('한 번에 최대 200묶음입니다. 권역별로 나누어 저장하세요.');
  wire(body,stagesOn,draw);
  q('[data-near]').onchange=e=>{near=e.target.checked;draw()};
  all('[data-mode]').forEach(b=>b.onclick=()=>{manual=b.dataset.mode==='manual';refresh();draw();});
  if(manual){
   q('[data-extra]').hidden=extra;
   q('[data-extra]').onclick=()=>{extra=true;draw()};
   q('[data-clear]').onclick=()=>{inputs.delete(turn);refresh();draw();};
   q('[data-calc]').onclick=setManual;
   for(const el of all('[data-units]')){
    el.oninput=()=>{
     q('[data-prompt]').textContent='입력 변경 · 묶음 계산을 눌러 미리보기를 갱신하세요.';
     all('[data-prepare],[data-area],[data-swap],[data-zones],[data-cap-turn],[data-mode],[data-extra],[data-near],[data-kw-stage],[data-kw-all],[data-kw-clear]').forEach(n=>n.disabled=true);
     all('.kc-batches,.kc-limits,.kc-leftover,.kc-short,footer b').forEach(n=>n.hidden=true);
    };
    el.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();setManual();}};
   }
  }
  q('[data-cap-turn]').onchange=e=>{turn=Number(e.target.value);refresh();draw();};
  q('[data-zones]').onclick=zones;
  all('[data-area]').forEach(b=>b.onclick=()=>{zone=b.dataset.area;draw();});
  all('[data-swap]').forEach(b=>b.onclick=()=>{
   const [key,i,d]=b.dataset.swap.split('/'),slots=regions.find(r=>r.zone===key).slots,j=+i + +d;
   [slots[i],slots[j]]=[slots[j],slots[i]];draw();
  });
  q('[data-prepare]').onclick=()=>save('prepare',{turn,version:data.layoutVersion||0,batches:shown.map(b=>({zone:b.zone,limit:b.vehicleLimit,orders:b.rows.map(({id,revision})=>({id,revision}))}))},
   day+' · '+turn+'회전 '+shown.length+'묶음 '+n+'대를 기사 미지정 세트로 저장할까요?\n남은 '+(chosen-n)+'대는 미편성으로 유지합니다. 아직 기사에게 전달되지 않습니다.');
 }
 refresh();if(screen==='zones')zones();else draw();dialog.showModal();
}
