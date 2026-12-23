import {legLabel,pathText,isSplit} from './kgm-routes.js';

import {esc} from '../core/utils.js';
import {actualStage,groupsFor,zoneLabel,placement} from '../core/kgm-planner.js';
import {orderBands} from './kgm-display.js';
import {KGM_STATUS} from '../core/kgm-model.js';

export const cardsPerPage=12;

// Group the complete day's data first. Filtering must never turn a partial match into a full set.
const areas=[
 ['수도권','서북부','고양|파주|일산|덕양|은평|김포'],
 ['수도권','인천·부천','인천|부천|계양|부평|송도|영종'],
 ['수도권','서남부','안산|시흥|광명|군포|의왕|안양|과천'],
 ['수도권','남부','수원|오산|평택|화성|동탄|안성|향남'],
 ['수도권','동남부','성남|분당|용인|이천|여주|경기광주|광주시|판교'],
 ['수도권','동부','구리|남양주|하남|양평|가평|미사'],
 ['수도권','북부','양주|의정부|포천|동두천|연천'],
 ['수도권','서울 서부','서울(강서|양천|구로|영등포|금천|마포|서대문)'],
 ['수도권','서울 남부','서울(강남|서초|송파|강동|동작|관악)'],
 ['수도권','서울','서울'],
 ['수도권','강원 영동','강릉|속초|동해|삼척|양양|고성군'],
 ['수도권','강원 내륙','춘천|원주|홍천|횡성|강원'],
 ['수도권','충남 북부','천안|아산|당진|서산|예산'],
 ['수도권','충북','청주|충주|진천|괴산|음성|충북'],
 ['수도권','대전·충남','대전|세종|공주|논산|충남'],
 ['호남','전북','전주|군산|익산|정읍|전북|완주'],
 ['호남','전남 동부','순천|여수|광양|고흥'],
 ['호남','제주','제주|서귀포'],
 ['호남','광주·전남','광주|나주|전남|목포|무안'],
 ['경상','부산·김해','부산|김해|양산|기장'],
 ['경상','경남 중부','창원|마산|진해|함안|밀양'],
 ['경상','경남 서부','진주|통영|사천|거제|경남'],
 ['경상','동해안','울산|경주|포항|영덕'],
 ['경상','대구·경산','대구|경산|영천|달성'],
 ['경상','경북','구미|김천|안동|영주|경북']
].map(([zone,label,expr])=>({zone,label,re:new RegExp('^(?:'+expr+')')}));
function areaOf(r,data,mode){
 const p=placement(r,data.planning),dest=String(r.destination||'').replace(/\s/g,''),reg=String(p.region||'').replace(/\s/g,'');
 const clean=s=>s.replace(/^(?:경기도|충청남도|충청북도|전라남도|전라북도|경상남도|경상북도|강원도)/,'').replace(/특별시|광역시/g,'');
 const origin=String(r.origin||'').replace(/\s/g,'').replace(/^(KGM)?(평택)?(공장|출고장)$/,'');
 const route=p.zone==='기타';
 const match=s=>areas.find(a=>(p.zone==='미분류'||p.zone===a.zone)&&a.re.test(clean(s)));
 const area=!p.conflict&&(match(dest)||match(reg));
 const zone=p.zone==='미분류'&&area?area.zone:p.zone;
 const place=route?(origin||'공장')+' → '+dest:mode==='region'?reg||dest:(area?.label||reg||dest);
 return {zone,label:[zoneLabel(zone),origin&&!route?origin:'',place||'지역 확인'].filter(Boolean).join(' · '),reg,dest,rank:p.sequence??99999,stop:p.stop??99999};
}
function looseGroups(list,data,mode,cap,title){
 const buckets=new Map(),cards=[];
 for(const row of list){
  const a=areaOf(row,data,mode),key=mode==='order'?'':a.label;
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push({...a,row});
 }
 for(const [key,arr] of buckets){
  if(key)arr.sort((a,b)=>a.rank-b.rank||a.reg.localeCompare(b.reg,'ko')||a.stop-b.stop||a.dest.localeCompare(b.dest,'ko'));
  for(let i=0;i<arr.length;i+=cap){
   const rows=arr.slice(i,i+cap).map(a=>a.row);
   cards.push({kind:'loose',title:key||title,vehicle:key?title:'',range:arr.length>cap?(i+1)+'–'+(i+rows.length)+' / '+arr.length:'',total:rows.length,rows,area:key?arr[0].zone:''});
  }
 }
 return cards;
}
export function transportNote(r,w){
 if(w?.times?.gate&&r.status!=='completed')return '<div class="ky-note"><b>출문 대조 필요 · '+(w.times.gate.slice(0,10)<r.releaseDate?'출고일 이전 출문':'작업 시각·배차 상태 확인')+'</b></div>';
 const driver=r.assignment?.driverName||r.closeDriver||r.sourceDriver;
 const info=r.gateDone?'전산 출문 '+r.gateDone.slice(5,16).replace('T',' '):r.closeState?(r.closeDay||'').slice(5)+' 마감 '+r.closeState:'';
 return info?'<div class="ky-note">'+esc(info)+(r.gateDone&&!driver?' · <b>기사 정보 누락</b>':'')+'</div>':'';
}


export function tripSections(data,rows,mode='near',cap=6){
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
   r.status==='completed'?'배송 완료':r.status==='transit'?'운송 중':r.status==='assigned'?'차량·회전 확인':r.sourceDriver?'미편성 · 원본 기사 확인':'미편성';
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(r);
 }
 const cards=[...sets];
 const priority=['미편성','미편성 · 원본 기사 확인','차량·회전 확인','운송 중','배송 완료','보류','취소','이월'];
 for(const title of priority){
  const list=buckets.get(title)||[];
  if(title.startsWith('미편성')){cards.push(...looseGroups(list,data,mode,cap,title));continue;}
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
     ${!write?transportNote(r):""}${note?'<div class="kt-memo">'+esc(note)+'</div>':''}
     ${write?'<div class="kt-steps">'+work(r.id,r)+'</div>':''}</td></tr>`;
 };
 return `<div class="kt-summary">${write?'<label><input id="kgm-all" type="checkbox"> 현재 페이지 선택</label>':''} ${locate?'<b>현장 인도 확인 <span data-located-count></span></b>':''} <span>차종·차대번호를 누르면 상세 내용을 확인할 수 있습니다.</span></div>
 <div class="kt-wrap"><div class="kt-cards">${cards.map((g,i)=>{
  const label=[g.no?g.no+'조':'',g.title,g.turn?g.turn+'회전':''].filter(Boolean).join(' · ');
  const cut=g.total!==g.rows.length;
  const stats=[g.vehicle,g.range,g.cap?'적재 한도 '+g.cap+'대':'',g.rows.some(r=>r.draft?.changed)?'원장 변경 확인':''].filter(Boolean);
  return `<article class="kt-card kt-${g.kind}" data-area="${esc(g.area||'')}" data-trip="${i}">
   <div class="kt-heading">${write?'<input type="checkbox" data-trip-check aria-label="'+esc(label)+' 표시 차량 선택">':''}
    <div><strong>${esc(label)}</strong>${stats.length?'<small>'+esc(stats.join(' · '))+'</small>':''}</div>
    <b>${cut?'검색 '+g.rows.length+' / ':''}${g.total}${g.kind==='loose'?'건':'대'}</b>
    ${write&&!cut&&g.kind!=='loose'&&g.rows.every(o=>['assigned','pending'].includes(actualStage(o)))?'<button class="btn btn-sm" type="button" data-trip-match>'+(g.kind==='draft'?'기사 매칭':'배정 변경')+'</button>':''}</div>
   <table aria-label="${esc(label)}"><tbody>${g.rows.map(renderRow).join('')}</tbody></table></article>`;
 }).join('')||'<p class="kgm-empty">조회할 자료가 없습니다.</p>'}</div></div>`;
}
