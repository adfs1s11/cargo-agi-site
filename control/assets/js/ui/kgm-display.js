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
 if(editor){
  const label=validDay(date)?(date.slice(0,4)===day.slice(0,4)?date.slice(5):date):'';
  return `class="kg-release kg-age-${level}"><span class="kg-stamp" title="${esc([date,hint].filter(Boolean).join(' · '))}">${esc(label)} <b>${hint}</b></span>`;
 }
 return `class="kg-release kg-age-${level}"><span class="kg-stamp">${esc(date||'')} ${esc(clock)} <b>${hint}</b></span>`;
}

export const KGM_PAGE_SIZE=50;
export function kgmPager(count,page,limit=KGM_PAGE_SIZE,unit='건'){
 const total=Math.max(1,Math.ceil(count/limit));
 const start=Math.max(0,Math.min(page-3,total-7));
 const go=(i,text,label,current=false)=>'<button type="button" data-kg-page="'+i+'" aria-label="'+label+'"'+(current?' aria-current="page"':'')+(i<0||i>=total?' disabled':'')+'>'+text+'</button>';
 const numbers=[];
 for(let i=start;i<Math.min(total,start+7);i++)numbers.push(go(i,i+1,(i+1)+'페이지',i===page));
 return '<span class="kg-range">'+(count?page*limit+1:0)+'–'+Math.min(count,(page+1)*limit)+' / '+count+unit+'</span>'+
  go(page===0?-1:0,'«','첫 페이지')+
  go(page-1,'이전','이전 페이지')+numbers.join('')+go(page+1,'다음','다음 페이지')+
  go(page===total-1?total:total-1,'»','끝 페이지')+
  '<span class="kg-pageno">'+(page+1)+' / '+total+' 페이지</span>';
}
