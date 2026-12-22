import {zoneLabel} from '../core/kgm-planner.js';
import {esc} from '../core/utils.js';
import {ZONES} from '../core/kgm-capacity.js';

const layouts=['보통','간략','확대'];
const preference='kgm-grid-view-2';
export function gridControls(cols){
 const opts=arr=>arr.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('');
 return `<div class="kg-filterline">
  <input class="input" type="search" data-query placeholder="기사 · 차량 · 차대번호 · 도착지" aria-label="배차표 검색">
  <select data-zone-filter aria-label="권역 필터"><option value="">전체 권역</option>${[...ZONES,'코드 확인'].map(z=>'<option value="'+z+'">'+zoneLabel(z)+'</option>').join('')}</select>
  <select data-order-filter aria-label="진행 상태">${opts([['','전체 상태'],['free','미편성'],['pending','미배차 전체'],['draft','편성 대기'],['assigned','배차 확정'],['transit','운송 중'],['completed','완료'],['hold','보류'],['cancelled','취소']])}</select>
  <button class="btn btn-sm" data-do="pick-free">미편성 선택</button>
  <button class="btn btn-sm" data-do="invert">선택 반전</button>
  <button class="btn btn-sm" data-do="release">선택 해제</button>
  <button class="btn btn-sm" data-do="reset-filter">필터 초기화</button>
  <span class="kg-layout-tools">
   <button class="btn btn-sm" data-do="columns" aria-expanded="false">열 선택</button>
   ${layouts.map((name,i)=>'<button class="btn btn-sm" aria-label="'+name+' 보기" data-layout="'+i+'">'+name+'</button>').join('')}
  </span>
 </div>
 <div class="kg-columns" hidden>${cols.map(([,title],i)=>'<span class="kg-choice"><label><input type="checkbox" data-column="'+i+'">'+esc(title)+'</label><button type="button" data-move="-1" aria-label="'+esc(title)+' 열 왼쪽으로">‹</button><button type="button" data-move="1" aria-label="'+esc(title)+' 열 오른쪽으로">›</button></span>').join('')}
 <button type="button" class="btn btn-sm" data-default-order>기본 순서</button><button class="btn btn-sm" data-do="show-columns">전체 표시</button><button class="btn btn-sm" data-do="main-columns">핵심 열만</button><button class="btn btn-sm" data-do="columns">닫기</button></div>
 <div class="kg-sortline">
  <select data-sort aria-label="정렬 기준">${opts([['code','전지역 코드 순번'],['index','기존 순번'],['zone','권역 → 지역'],['local','지역 → 도착지'],['driver','기사명'],['tp','TP 번호'],['model','차종'],['chassis','차대번호'],['status','배차 상태'],['turn','회전'],...cols.map(c=>c[0]==='destination'?['destination','도착지 순번 (엑셀)']:c)])}</select>
  <select data-direction aria-label="정렬 방향"><option value="asc">오름차순</option><option value="desc">내림차순</option></select>
  <button class="btn btn-sm" data-do="sort">정렬 미리보기</button>
  <button class="btn btn-sm" data-do="cut">행 잘라내기</button><button class="btn btn-sm" data-do="paste">위에 붙이기</button>
  <button class="btn btn-sm" data-do="end">맨 아래로</button>
  <button class="btn btn-sm" data-do="up">↑ 위로</button><button class="btn btn-sm" data-do="down">↓ 아래로</button>
  <button class="btn btn-sm" data-do="undo">실행 취소</button><button class="btn btn-sm" data-do="redo">다시 실행</button>
 </div>`;
}
export function installViews(root,cols,redraw){
 const btn=root.querySelector('[data-do=columns]'),panel=root.querySelector('.kg-columns');
 const controls=[...panel.querySelectorAll('[data-column]')];
 const initial=['dispatchMemo','destination','customer','releaseTime','note','customerName','salesOffice','region','spec','color'];
 const index=k=>cols.findIndex(([key])=>key===k);
 const headers=cols.map((_,i)=>root.querySelector('[data-column-head="'+i+'"]'));
 const choices=controls.map(b=>b.closest('.kg-choice'));
 const reset=panel.querySelector('[data-default-order]');
 let layout=0,hidden=[],order=initial.map(index);
 const visible=()=>order.filter(i=>!hidden.includes(i));
 try{
  const v=JSON.parse(localStorage.getItem(preference));
  if(layouts[v?.layout]&&Number.isInteger(v.layout))layout=v.layout;
  // Add the manual note next to the stop without losing each user's column order.
  if(Array.isArray(v?.order)&&v.order.length===cols.length-1&&!v.order.includes('dispatchMemo')&&v.order.includes('destination')){
   v.order.splice(v.order.indexOf('destination'),0,'dispatchMemo');
  }
  if(Array.isArray(v?.order)&&v.order.length===cols.length&&new Set(v.order).size===cols.length&&v.order.every(k=>index(k)>=0))order=v.order.map(index);
  if(Array.isArray(v?.hidden))hidden=cols.map(([k],i)=>v.hidden.includes(k)?i:-1).filter(i=>i>=0);
  if(!v?.releaseBeforeNote){
   const release=index('releaseTime');
   order=order.filter(i=>i!==release);
   order.splice(order.indexOf(index('note')),0,release);
   hidden=hidden.filter(i=>i!==release&&i!==index('note'));
  }
  // Restore notes once for older layouts without discarding other preferences.
  if(!v?.singleLine)hidden=hidden.filter(i=>i!==index('note'));
 }catch{}
 if(hidden.length===cols.length)hidden=[];
 function apply(persist=true){
  root.dataset.density=layout;
  root.querySelectorAll('[data-layout]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.layout)===layout)));
  const shown=visible();
  controls.forEach((b,i)=>{
   b.checked=!hidden.includes(i);
   headers[i].hidden=!b.checked;
   choices[i].querySelector('[data-move="-1"]').disabled=!b.checked||i===shown[0];
   choices[i].querySelector('[data-move="1"]').disabled=!b.checked||i===shown.at(-1);
   root.querySelectorAll('tbody [data-cell="'+i+'"]').forEach(td=>td.hidden=!b.checked);
  });
  btn.textContent='열 선택·이동 · '+(cols.length-hidden.length);
  if(persist)try{localStorage.setItem(preference,JSON.stringify({singleLine:true,releaseBeforeNote:true,layout,hidden:hidden.map(i=>cols[i][0]),order:order.map(i=>cols[i][0])}));}catch{}
 }
 function align(){
  for(const i of order){
   headers[i].parentNode.append(headers[i]);
   panel.insertBefore(choices[i],reset);
  }
 }
 choices.forEach((choice,i)=>choice.querySelectorAll('[data-move]').forEach(move=>{
  move.onclick=()=>{
   const shown=visible(),to=shown[shown.indexOf(i)+Number(move.dataset.move)];
   if(to===undefined||hidden.includes(i))return;
   const a=order.indexOf(i),b=order.indexOf(to);
   [order[a],order[b]]=[order[b],order[a]];
   align();apply();redraw();
   headers[i].scrollIntoView({block:'nearest',inline:'nearest'});
   (move.disabled?controls[i]:move).focus({preventScroll:true});
  };
 }));
 reset.onclick=()=>{
  order=initial.map(index);align();apply();redraw();
  root.querySelector('.kg-scroll').scrollLeft=0;
 };
 function toggle(){
  panel.hidden=!panel.hidden;btn.setAttribute('aria-expanded',String(!panel.hidden));
 }
 controls.forEach((b,i)=>b.onchange=()=>{
  if(!b.checked&&hidden.length===cols.length-1){b.checked=true;return;}
  hidden=b.checked?hidden.filter(x=>x!==i):[...hidden,i];apply();
 });
 root.querySelectorAll('[data-do=columns]').forEach(b=>b.onclick=toggle);
 root.querySelectorAll('[data-layout]').forEach(b=>b.onclick=()=>{layout=Number(b.dataset.layout);apply();});
 root.querySelector('[data-do=show-columns]').onclick=()=>{hidden=[];apply();};
 root.querySelector('[data-do=main-columns]').onclick=()=>{hidden=cols.map(([k],i)=>['dispatchMemo','destination','releaseTime','customer','note'].includes(k)?-1:i).filter(i=>i>=0);apply();};
 align();apply(false);
 return {hidden:i=>hidden.includes(i),columns:visible,order:()=>order};
}

// Keep the controls outside the scroller so they remain reachable at either edge.
export function bindKgmScroll(scroller,anchor){
 const controls=document.createElement('div');
 controls.className='kg-pan';
 controls.innerHTML='<button type="button" aria-label="표 왼쪽으로 이동">←</button><button type="button" aria-label="표 오른쪽으로 이동">→</button>';
 anchor.append(controls);
 const [left,right]=controls.children;
 function refresh(){
  const max=scroller.scrollWidth-scroller.clientWidth;
  controls.hidden=max<=1;
  left.disabled=scroller.scrollLeft<1;
  right.disabled=scroller.scrollLeft>=max-1;
 }
 function pan(sign){
  scroller.scrollBy({left:sign*Math.max(120,Math.floor((scroller.clientWidth-170)*.7)),behavior:'smooth'});
 }
 left.onclick=()=>pan(-1);right.onclick=()=>pan(1);
 scroller.addEventListener('scroll',refresh,{passive:true});
 const resize=new ResizeObserver(()=>{
  if(!scroller.isConnected){resize.disconnect();return;}
  refresh();
 });
 resize.observe(scroller);resize.observe(scroller.querySelector('table'));refresh();
}
