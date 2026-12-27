import {icon} from './touch-controls.js';
import {matchMany} from '../assets/js/core/multi-search.js';

const compact=v=>String(v||'').toUpperCase().replace(/\s+/g,'');
const source=row=>row.departmentLabel==='KGM'?'KGM':({field:'현장 확인',workbook:'위치 파일'})[row.positionSource]||'';
export function locationTime(row){
 const t=new Date(row.positionUpdatedAt);
 if(!row.position||!row.positionUpdatedAt||!Number.isFinite(+t))return source(row);
 const when=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(t);
 return [source(row),when].filter(Boolean).join(' · ');
}
export function mountFinder(host,rows,esc){
 const target=host.querySelector('#find-vehicles');
 if(!target||!rows.length)return;
 const count=rows.filter(x=>String(x.position||'').trim()).length;
 target.innerHTML=`<details class="yard-find">
 <summary>${icon('scan')}<strong>차량 위치 모아보기</strong><small>${count} / ${rows.length}대 등록</small></summary>
 <div class="yard-list"><input type="search" autocomplete="off" placeholder="차대번호 끝자리, 위치, 도착지" aria-label="내 배차에서 차량 찾기">
 <div class="yard-tabs"><button type="button" aria-pressed="true">전체 ${rows.length}</button><button type="button" aria-pressed="false">위치 미등록 ${rows.length-count}</button></div>
 <p role="status"></p><div class="yard-rows"></div></div></details>`;
 const input=target.querySelector('input'),tabs=target.querySelectorAll('button'),result=target.querySelector('.yard-rows');
 let unknown=false;
 function filter(){
  let hits=0;
  result.innerHTML=rows.map((r,i)=>{
   if(host.querySelector('[data-row="'+i+'"]')?.hidden)return '';
   const pos=String(r.position||'').trim();
   const text=[r.vin,r.model,r.origin,r.destination,pos,r.turn&&r.turn+'회전'].map(compact).join(' ');
   if((unknown&&pos)||!matchMany(text,input.value))return '';
   hits++;
   return `<button type="button" class="yard-jump" data-index="${i}">
    <span><b>${esc(pos||'위치 미등록')}</b><small>${esc(locationTime(r))}</small></span>
    <span class="yard-end">${esc(compact(r.vin).slice(-6)||'번호 확인')}</span>
    <small>${esc([r.turn&&r.turn+'회전',r.model,r.destination].filter(Boolean).join(' · '))}</small></button>`;
  }).join('');
  target.querySelector('[role=status]').textContent=hits?hits+'대 · 누르면 배차 상세로 이동합니다.':'조건에 맞는 차량이 없습니다.';
 }
 input.oninput=filter;
 tabs.forEach((b,i)=>b.onclick=()=>{unknown=i===1;tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));filter()});
 const details=target.querySelector('details');
 details.ontoggle=()=>{if(details.open)filter()};
 result.onclick=e=>{
  const b=e.target.closest('[data-index]');if(!b)return;
  const card=host.querySelector('[data-row="'+b.dataset.index+'"]');
  if(!card)return;
  details.open=false;
  card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'center'});
 };
 for(const element of host.querySelectorAll('[data-row] .location')){
  const r=rows[Number(element.closest('[data-row]').dataset.row)];
  if(!r.position){element.classList.add('no-yard');continue}
  element.innerHTML='<b>상품차량 위치</b><strong>'+esc(r.position)+'</strong><small>'+esc(locationTime(r))+'</small>';
  const btn=document.createElement('button');btn.type='button';btn.textContent='위치 복사';
  btn.onclick=async()=>{try{await navigator.clipboard.writeText(String(r.position));btn.textContent='복사 완료'}catch{btn.textContent='길게 눌러 복사'}};
  element.append(btn);
 }
}
