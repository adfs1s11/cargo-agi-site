import {groupsFor,releaseClock} from '../core/kgm-planner.js';
import {validDay} from '../core/kgm-model.js';
import {esc} from '../core/utils.js';

export const sortButton=(key,label,active,desc)=>`<button type="button" class="kg-heading" data-kg-sort="${key}" title="${label} 정렬">${label}<span aria-hidden="true">${key===active?(desc?'↓':'↑'):'↕'}</span></button>`;
export function sortIndicator(root,active,desc){
 for(const button of root.querySelectorAll('[data-kg-sort]')){
  const current=button.dataset.kgSort===active;
  button.querySelector('span').textContent=current?(desc?'↓':'↑'):'↕';
  const th=button.closest('th');
  if(current)th.setAttribute('aria-sort',desc?'descending':'ascending');
  else th.removeAttribute('aria-sort');
 }
}
export const bandClass=n=>n?'kg-band kg-band-'+((n-1)%6+1):'';
export const bandLabel=n=>n?'<span class="kg-group-no">'+n+'조</span> ':'';
export function orderBands(data){
 const map=new Map();
 let i=0;
 for(const g of groupsFor(data)){
  if(!g.draft&&!(g.rid&&g.turn))continue;
  i++;for(const row of g.rows)map.set(row.id,i);
 }
 return map;
}
export function releaseCell(r,day,editor=false){
 const date=r.releaseDate;
 const gap=validDay(day)&&validDay(date)?(Date.parse(day)-Date.parse(date))/86400000:null;
 const level=gap===null?'unknown':gap<0?'future':Math.min(7,gap);
 const hint=gap===null?(date?'날짜 확인':'출고일 미입력'):gap<0?'날짜 확인':gap===0?'당일':gap+'일 전';
 const clock=releaseClock(r.releaseTime)||r.releaseTime||'시간 미입력';
 return `class="kg-release kg-age-${level}"><span class="kg-stamp">${esc(date||'')}${editor?'':' '+esc(clock)} <b>${hint}</b></span>`;
}
