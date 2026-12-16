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
   <b>${zone}</b><span>가용 <strong>${count}</strong>대</span><span>CAPA <strong>${capacity}</strong>대</span>
   <small>${i===4?'차량 권역 지정 필요'+(tally.get('코드 확인')?' · 코드 확인 '+tally.get('코드 확인')+'대':''):('미편성 '+(tally.get(zone)||0)+'대')}${held?' · 대기 '+held+'세트':''}${shortage?' · 재확인 '+shortage:''}</small>
  </${tag}>`).join('')}</div>`;
}
export function capacityBar(data){
 if(!data.planning?.capacity)return '';
 return `<section class="kc-summary"><div class="kc-inline"><b>권역별 가용 차량 · 1회전</b><span>CAPA는 새로 편성할 수 있는 상품차량 대수</span>
 ${data.canWrite?'<button class="btn btn-sm" data-action="zones">차량 권역 · 가용 설정</button><button class="btn btn-primary btn-sm" data-action="capacity">CAPA 묶음 편성</button>':''}</div>${zoneStrip(data)}</section>`;
}
const selectZone=(key,value,first,disabled=false)=>`<select aria-label="${first}" data-${key} ${disabled?'disabled':''}><option value="">${first}</option>${ZONES.map(z=>'<option '+(value===z?'selected':'')+'>'+z+'</option>').join('')}</select>`;

const sum=arr=>arr.reduce((a,b)=>a+b,0);
export function openCapacity(view,data,api){
 const day=data.day;
 let turn=api.turn||1,zone='',busy=false,dirty=false,prior,screen=api.zones?'zones':'split',regions,stats;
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
   <p>기본 권역은 오늘부터 적용됩니다. ${esc(day)} 하루만 다르게 운행하면 ‘이날만 변경’에서 지정하세요. 미확인 차량은 실제 운행 가능 여부를 확인하고 체크하세요.</p>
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
 function refresh(){({regions,stats}=inventory(data,turn));}
 function draw(){
  note('');
  const {batches,left,counts,total,rank}=splitOrders(data,ids,regions);
  const shown=batches.filter(b=>!zone||b.zone===zone),n=sum(shown.map(b=>b.rows.length));
  const chosen=zone?counts[zone]:total;
  const remainder=left.filter(l=>!zone||l.zone===zone);
  body.innerHTML=`<div class="kc-inline"><b>① 배차판 순서</b><span>→</span><b>② CAPA 묶음 확인</b><span>→</span><span>③ 기사 선택</span>
   <label>회전 <select data-cap-turn>${Array.from({length:20},(_,i)=>'<option value="'+(i+1)+'" '+(turn===i+1?'selected':'')+'>'+(i+1)+'회전</option>').join('')}</select></label>
   <button class="btn btn-sm" data-zones>차량 권역 · 가용 설정</button></div>
   <p>${ids?'선택 '+ids.length+'대 중':'전체 배차 중'} 미편성 ${total}대 · 권역 안에서 배차 순서를 유지합니다. 가용 확인 전, 회전 미지정, 기편성, 운송 중·완료 회전은 제외합니다.</p>
   <div class="kc-inline"><button class="btn btn-sm" data-area="" aria-pressed="${!zone}">전체</button>
   ${ZONES.map(z=>`<button class="btn btn-sm" data-area="${z}" aria-pressed="${z===zone}">${z} ${counts[z]}대</button>`).join('')}
   <span>기타는 충청 · 강원 · 제주</span></div>
   <div class="kc-limits">${regions.filter(r=>ZONES.includes(r.zone)&&(!zone||zone===r.zone)).map(r=>`<div class="kc-line"><b>${r.zone}</b>
    <span>가용 ${r.count}대 · CAPA ${r.capacity}대${r.held?' · 대기 '+r.held+'세트':''}${r.shortage?' · 가용 재확인 '+r.shortage+'세트':''}</span>
    <div>${r.slots.map((k,i)=>`<span class="kc-slot"><button aria-label="${r.zone} ${i+1}번째 앞당기기" data-swap="${r.zone}/${i}/-1" ${i?'':'disabled'}>‹</button><b>${k}대</b><button aria-label="${r.zone} ${i+1}번째 뒤로" data-swap="${r.zone}/${i}/1" ${i+1===r.slots.length?'disabled':''}>›</button></span>`).join('')||'<small>추가 편성 가능한 차량 없음</small>'}</div></div>`).join('')}</div>
   <p>숫자 양옆 화살표로 적재 한도 순서를 바꾸면 아래 묶음이 다시 나뉩니다. 각 묶음을 눌러 순번과 차대번호를 확인하세요.</p>
   <div class="kc-batches">${shown.map((b,i)=>`<details><summary><strong>${i+1} · ${b.zone}</strong><b>${b.rows.length} / ${b.limit}대</b><span>${esc([...new Set(b.rows.map(o=>o.destination))].join(' → '))}</span></summary>
    ${b.rows.map(o=>'<div>'+rank.get(o.id)+'번 · '+esc(o.model)+' · '+esc(o.chassis)+' · '+esc(o.destination)+'</div>').join('')}</details>`).join('')}</div>
   ${remainder.length?'<details class="kc-leftover"><summary><b>미편성 '+(chosen-n)+'대</b> · '+remainder.map(l=>l.zone+' '+l.rows.length+'대').join(' · ')+'　목록 보기</summary><p>가용 차량과 권역을 확인하거나 다음 회전에서 편성하세요. 코드 확인 건은 도착지·지역 코드를 먼저 확인하세요.</p>'+remainder.map(l=>l.rows.map(o=>'<p>'+l.zone+' · '+rank.get(o.id)+'번 · '+esc(o.model)+' · '+esc(o.chassis)+' · '+esc(o.destination)+'</p>').join('')).join('')+'</details>':''}
   ${!chosen?'<p>편성할 미배차 차량이 없습니다. 기존 묶음은 편성 세트에서 확인하세요.</p>':''}`;
  foot.innerHTML=`<b>${turn}회전 · ${shown.length}묶음 ${n}대 · 미편성 ${chosen-n}대</b><button class="btn btn-primary" data-prepare ${n?'':'disabled'}>묶음 저장 후 기사 선택</button>`;
  q('[data-cap-turn]').onchange=e=>{turn=Number(e.target.value);refresh();draw();};
  q('[data-zones]').onclick=zones;
  all('[data-area]').forEach(b=>b.onclick=()=>{zone=b.dataset.area;draw();});
  all('[data-swap]').forEach(b=>b.onclick=()=>{
   const [key,i,d]=b.dataset.swap.split('/'),slots=regions.find(r=>r.zone===key).slots,j=+i + +d;
   [slots[i],slots[j]]=[slots[j],slots[i]];draw();
  });
  q('[data-prepare]').onclick=()=>save('prepare',{turn,version:data.layoutVersion||0,batches:shown.map(b=>({zone:b.zone,limit:b.limit,orders:b.rows.map(({id,revision})=>({id,revision}))}))},
   day+' · '+turn+'회전 '+shown.length+'묶음 '+n+'대를 기사 미지정 세트로 저장할까요?\n남은 '+(chosen-n)+'대는 미편성으로 유지합니다. 아직 기사에게 전달되지 않습니다.');
 }
 refresh();if(screen==='zones')zones();else draw();dialog.showModal();
}
