import {groupLabel,sortTurns,isMissing,locationLabel} from './turn-list.js';
import {icon} from './touch-controls.js';
import {matchMany} from '../assets/js/core/multi-search.js';

const compact=v=>String(v||'').toUpperCase().replace(/\s+/g,'');
const source=row=>row.positionReport==='SONA'?'SONA':row.departmentLabel==='KGM'?'KGM':({field:'현장 확인',workbook:'위치 파일'})[row.positionSource]||'';
export function locationTime(row){
 const t=new Date(row.positionUpdatedAt);
 if(!row.position||!row.positionUpdatedAt||!Number.isFinite(+t))return source(row);
 const when=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(t);
 return [source(row),when].filter(Boolean).join(' · ');
}
export function mountFinder(host,rows,esc){
 const target=host.querySelector('#find-vehicles');
 if(!target||!rows.length)return;
 const count=rows.filter(isMissing).length;
 target.innerHTML=`<details class="yard-find" open>
 <summary>${icon('scan')}<strong>회전별 모아보기</strong><small>총 ${rows.length}대</small></summary>
 <div class="yard-list"><input type="search" autocomplete="off" placeholder="번호·위치·도착지" aria-label="내 배차에서 차량 찾기">
 <div class="yard-tabs"><button type="button" aria-pressed="true">전체 ${rows.length}</button><button type="button" aria-pressed="false">위치 미등록 ${count}</button></div>
 <p role="status"></p><div class="yard-rows"></div></div></details>`;
 const input=target.querySelector('input'),tabs=target.querySelectorAll('button'),result=target.querySelector('.yard-rows');
 let unknown=false;
 function filter(){
  const groups=new Map(),cards=host.querySelectorAll('[data-row]');
  let hits=0;
  rows.forEach((r,i)=>{
   if(cards[i]?.hidden||unknown&&!isMissing(r))return;
   const text=[r.vin,r.model,r.origin,r.destination,locationLabel(r),groupLabel(r)].map(compact).join(' ');
   if(!matchMany(text,input.value))return;
   const key=groupLabel(r);if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({r,i});hits++;
  });
  result.innerHTML=[...groups.keys()].sort(sortTurns).map(t=>{
   const items=groups.get(t);
   const routes=[...new Set(items.map(({r})=>r.origin).filter(Boolean))];
   const title=[t,routes.length===1?routes[0]:''].filter(Boolean).join(' · ');
   return '<section class="run-group"><h3>'+esc(title)+'<small>'+items.length+'대</small></h3>'+items.map(({r,i})=>{
    const state=r.arrivedAt?'도착 완료':r.departedAt?'운송 중':r.vinCheckedAt?'실차 확인':'';
    const code=compact(r.vin);
    const ref=/^[0-9]{9,10}$/.test(code)?code:code.slice(-6);
    return '<button type="button" class="yard-jump" data-index="'+i+'">'+
     '<span class="yard-end">'+esc(ref||'번호 확인')+'</span><b>'+esc(r.destination||'도착지 미등록')+'</b>'+
     '<small>'+esc([routes.length>1?r.origin:'',r.model,state].filter(Boolean).join(' · '))+'</small>'+
     '<small class="yard-slot '+(r.yardReleased?'released':isMissing(r)?'missing':'')+'">'+esc(locationLabel(r))+'</small></button>';
   }).join('')+'</section>';
  }).join('');
  target.querySelector('[role=status]').textContent=hits?hits+'대 · 차량을 누르면 상세로 이동합니다.':'조건에 맞는 차량이 없습니다.';
 }
 input.oninput=filter;
 tabs.forEach((b,i)=>b.onclick=()=>{unknown=i===1&&!unknown;tabs.forEach((t,j)=>t.setAttribute('aria-pressed',String(j===Number(unknown))));filter()});
 const details=target.querySelector('details');
 details.ontoggle=()=>{if(details.open)filter()};filter();
 result.onclick=e=>{
  const b=e.target.closest('[data-index]');if(!b)return;
  const card=host.querySelector('[data-row="'+b.dataset.index+'"]');
  if(!card)return;
  details.open=false;
  card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'center'});
 };
 for(const element of host.querySelectorAll('[data-row] .location')){
  const r=rows[Number(element.closest('[data-row]').dataset.row)];
  if(r.yardReleased){
   element.classList.add('no-yard');
   element.innerHTML='<b>상품차량 위치</b><strong>'+esc(locationLabel(r))+'</strong><small>SONA 반출 기록 · 현재 보관 위치로 사용하지 마세요.</small>';
   continue;
  }
  if(!r.position){element.classList.add('no-yard');continue}
  element.innerHTML='<b>상품차량 위치</b><strong>'+esc(r.position)+'</strong><small>'+esc(locationTime(r))+'</small>';
  const btn=document.createElement('button');btn.type='button';btn.textContent='위치 복사';
  btn.onclick=async()=>{try{await navigator.clipboard.writeText(String(r.position));btn.textContent='복사 완료'}catch{btn.textContent='길게 눌러 복사'}};
  element.append(btn);
 }
}
