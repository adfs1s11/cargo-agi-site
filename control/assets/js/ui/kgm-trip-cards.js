import {legLabel,pathText,isSplit} from './kgm-routes.js';

import {esc} from '../core/utils.js';
import {actualStage,groupsFor,zoneLabel} from '../core/kgm-planner.js';
import {orderBands} from './kgm-display.js';
import {KGM_STATUS} from '../core/kgm-model.js';

export const cardsPerPage=12;

// Group the complete day's data first. Filtering must never turn a partial match into a full set.
export function tripSections(data,rows){
 const byId=new Map(),bands=orderBands(data);
 const fleet=new Map(data.resources.map(r=>[r.id,r]));
 for(const g of groupsFor(data)){
  if(!g.draft&&!(g.rid&&g.turn&&g.rows.every(r=>r.resourceId===g.rid&&r.turn===g.turn)))continue;
  const members=g.rows.filter(r=>!r.source?.carriedTo&&!['cancelled','hold'].includes(r.status));
  if(!members.length)continue;
  const first=members[0],plan=first.draft?.plan,truck=fleet.get(g.rid);
  const card={kind:g.draft?'draft':'linked',no:bands.get(first.id),total:members.length,rows:[],
   title:g.draft?(zoneLabel(plan?.zone)||'기사 미지정')+' · 편성 대기':g.driver||truck?.driverName||'기사 확인',
   vehicle:g.draft?'':g.vehicle||truck?.vehicleNo||'차량 확인',
   turn:g.draft?plan?.turn:g.turn,cap:g.draft?plan?.limit:truck?.capacity};
  members.forEach(r=>byId.set(r.id,card));
 }
 const sets=new Set(),buckets=new Map();
 for(const r of rows){
  const g=byId.get(r.id);
  if(g){g.rows.push(r);sets.add(g);continue;}
  const key=r.source?.carriedTo?'이월':r.status==='cancelled'?'취소':r.status==='hold'?'보류':
   ['assigned','transit','completed'].includes(r.status)?'차량·회전 확인':r.sourceDriver?'미편성 · 원본 기사 확인':'미편성';
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(r);
 }
 const cards=[...sets];
 const priority=['미편성','미편성 · 원본 기사 확인','차량·회전 확인','보류','취소','이월'];
 for(const title of priority){
  const list=buckets.get(title)||[];
  for(let i=0;i<list.length;i+=8){
   const part=list.slice(i,i+8);
   cards.push({kind:'loose',title,range:list.length>8?(i+1)+'–'+(i+part.length)+' / '+list.length:'',total:part.length,rows:part});
  }
 }
 return cards;
}

export function tripPage(cards,{write,selected,locate,work}){
 const renderRow=r=>{
  const id=esc(r.id),name=esc([r.model,r.chassis].filter(Boolean).join(' · '));
  const title=r.source?.carriedTo?'이월 → '+r.source.carriedTo:KGM_STATUS[actualStage(r)]||'상태 확인';
  const note=[r.dispatchMemo,r.note].filter(Boolean).join(' · ');
  const info=[r.region,r.releaseDate?.slice(5),r.releaseTime,r.assignment?.driverName||r.sourceDriver&&('원본 '+r.sourceDriver)].filter(Boolean).join(' · ');
  return `<tr data-id="${id}" data-status="${esc(r.status)}">
    <td>${write?'<input type="checkbox" aria-label="'+name+' 선택" data-select="'+id+'" '+(selected.has(r.id)?'checked':'')+'>':''}</td>
    <td><div class="kt-line"><button type="button" class="kt-car" data-action="detail" data-id="${id}" title="배차 상세">${name}</button><span>${esc(title)}</span></div>
     <div class="kt-stop">${r.routeKind?'<span class="kroute-tag">'+esc(legLabel(r))+'</span> ':''}${esc(pathText(r))}</div>
     <div class="kt-line"><small>${esc(info)}</small>${locate?'<span title="현장 인도 확인">현장 <span class="kg-found-cell"></span></span>':''}</div>
     ${note?'<div class="kt-memo">'+esc(note)+'</div>':''}
     ${write?'<div class="kt-steps">'+work(r.id,r)+'</div>':''}</td></tr>`;
 };
 return `<div class="kt-summary">${write?'<label><input id="kgm-all" type="checkbox"> 현재 페이지 선택</label>':''} ${locate?'<b>현장 인도 확인 <span data-located-count></span></b>':''} <span>차종·차대번호를 누르면 상세 내용을 확인할 수 있습니다.</span></div>
 <div class="kt-wrap"><div class="kt-cards">${cards.map((g,i)=>{
  const label=[g.no?g.no+'조':'',g.title,g.turn?g.turn+'회전':''].filter(Boolean).join(' · ');
  const cut=g.total!==g.rows.length;
  const stats=[g.vehicle,g.range,g.cap?'적재 한도 '+g.cap+'대':'',g.rows.some(r=>r.draft?.changed)?'원장 변경 확인':''].filter(Boolean);
  return `<article class="kt-card kt-${g.kind}" data-trip="${i}">
   <div class="kt-heading">${write?'<input type="checkbox" data-trip-check aria-label="'+esc(label)+' 표시 차량 선택">':''}
    <div><strong>${esc(label)}</strong>${stats.length?'<small>'+esc(stats.join(' · '))+'</small>':''}</div>
    <b>${cut?'검색 '+g.rows.length+' / ':''}${g.total}${g.kind==='loose'?'건':'대'}</b>
    ${write&&!cut&&g.kind!=='loose'&&g.rows.every(o=>['assigned','pending'].includes(actualStage(o)))?'<button class="btn btn-sm" type="button" data-trip-match>'+(g.kind==='draft'?'기사 매칭':'배정 변경')+'</button>':''}</div>
   <table aria-label="${esc(label)}"><tbody>${g.rows.map(renderRow).join('')}</tbody></table></article>`;
 }).join('')||'<p class="kgm-empty">조회할 자료가 없습니다.</p>'}</div></div>`;
}
