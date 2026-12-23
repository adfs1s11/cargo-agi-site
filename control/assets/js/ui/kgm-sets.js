import {legLabel,pathText,isSplit} from './kgm-routes.js';

import {orderBands,bandClass,bandLabel} from './kgm-display.js';
import {inventory} from '../core/kgm-capacity.js';
import {esc} from '../core/utils.js';
import {KGM_STATUS as STATUS,KGM_AVAILABILITY as AVAIL} from '../core/kgm-model.js';
import {zoneLabel,actualStage,groupsFor,useOf} from '../core/kgm-planner.js';
import {matchMany} from '../core/multi-search.js';
const find=(arr,id)=>arr.find(x=>x.id===id);
const canPick=o=>['pending','assigned'].includes(actualStage(o));
const withText=(a,q)=>matchMany(a.filter(Boolean).join(' ').toLowerCase(),q.trim().toLowerCase());
export function withPlanning(data){
 const p=data.planning||{};
 return {...data,orders:data.orders.map(o=>({...o,stop:p.stops?.[o.id],draft:p.drafts?.[o.id]?{...p.drafts[o.id],plan:p.capacity?.plans?.[p.drafts[o.id].id]}:undefined,trip:p.trips?.[o.id]})),
  resources:data.resources.map(r=>({...r,...p.capacity?.fleet?.[r.id],app:p.apps?.[r.id]}))};
}
export function setSummary(data){
 const groups=groupsFor(data),drafts=groups.filter(g=>g.draft);
 const linked=data.orders.filter(r=>r.resourceId&&r.turn&&r.status==='assigned').length;
 const manual=data.orders.filter(r=>r.status==='assigned'&&(!r.resourceId||!r.turn)).length;
 return `<div class="kg-overview"><span>편성 대기 <strong>${drafts.length}세트</strong></span><span>차량·회전 지정 <strong>${linked}대</strong></span><span>차량·회전 확인 필요 <strong>${manual}대</strong></span><span>고정 차량 <strong>${data.resources.filter(x=>x.active).length}대</strong></span></div>`;
}
export function openSets(view,data,chosen,api){
 const dialog=document.createElement('dialog'),day=data.day,groups=groupsFor(data).filter(g=>!api.batches?.length||api.batches.includes(g.draft));
 const bands=orderBands(data);
 const resources=data.resources.filter(r=>r.active);
 let rows=chosen,active=null,resource=null,busy=false,previous=null,tab=rows.length?'pick':'sets',state='all';
 const ids=new Set(chosen.map(o=>o.id));
 const recover=groups.find(g=>g.rows.length===ids.size&&g.rows.every(o=>ids.has(o.id)));
 if(recover)active=recover;
 if(api.batches?.length&&groups.length===1)active=groups[0];
 const cap=()=>active?.rows[0]?.draft?.plan;
 dialog.className='kgm-workspace kgm-dialog kgm-sets';
 dialog.innerHTML=`<header><div><span class="kgm-tag">KGM · ${esc(day)}</span><h2>${api.batches?.length?'편성 완료 · 묶음별 기사 선택':rows.length?'기사 매칭':'편성 세트와 고정 차량'}</h2></div>
  <button type="button" class="btn" data-close>${api.back?'배차표 편집으로 돌아가기':'닫기'}</button></header>
  <div class="kg-panes"><section class="kg-left">
   <div class="kg-tabs"><button class="btn" data-tab="sets">편성 세트 ${groups.length}</button><button class="btn" data-tab="pick">선택 내역</button></div>
   <div data-left></div></section>
   <section class="kg-right"><header data-fleet-title></header>
    <input class="input" type="search" data-fleet-query aria-label="고정 기사와 차량 검색" placeholder="기사명, TP, 차량번호 검색">
    <label class="kr-available"><input type="checkbox" data-fit-only> 선택 회전에 적재 가능한 가용 차량만</label><div class="kg-fleet" data-fleet></div>
   </section></div>
  <footer><div data-preview></div><div class="kg-buttons"><label>회전 <input type="number" class="input" data-turn value="1" min="1" max="20"></label>
  <button class="btn" data-dissolve>세트 해제</button><button class="btn" data-draft>세트로 저장</button>
  <button class="btn btn-primary" data-match>기사 지정</button></div></footer><div class="kgm-error" role="alert"></div>`;
 view.append(dialog);
 const q=s=>dialog.querySelector(s),turn=()=>Number(q('[data-turn]').value);
 const note=m=>q('[role=alert]').textContent=m;
 function close(){if(!busy){dialog.close();dialog.remove();}}
 function dismiss(){if(busy)return;close();api.back?.();}
 q('[data-close]').onclick=dismiss;dialog.oncancel=e=>{e.preventDefault();dismiss();};
 function pick(g){
  active=g;rows=g.rows;tab='pick';
  resource=find(resources,g.rid)||null;
  q('[data-turn]').value=cap()?.turn||g.turn||1;q('[data-turn]').disabled=!!cap();q('[data-fleet-query]').value='';draw();
 }
 const statuses=list=>Object.entries(STATUS).map(([k,l])=>{const n=list.filter(o=>actualStage(o)===k).length;return n?l+' '+n:'';}).filter(Boolean).join(' · ');
 const groupLabel=g=>g.rows[0]?.draft?.plan?[zoneLabel(g.rows[0].draft.plan.zone),g.rows[0].draft.plan.turn+'회전','CAPA '+g.rows[0].draft.plan.limit+'대'].join(' · '):g.draft?'미지정 · 편성 대기':g.turn?g.driver+' · '+g.turn+'회전':(g.driver||'기사 확인')+' · 회전 미지정';
 function left(){
  for(const b of dialog.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(tab===b.dataset.tab));
  if(tab==='sets'){
   q('[data-left]').innerHTML=`<div class="kg-search-row"><input class="input" type="search" aria-label="편성 세트 검색" data-set-query placeholder="기사, 차량, 도착지, 차대번호"><select aria-label="편성 상태" data-set-filter><option value="all">전체 편성</option><option value="draft">기사 미지정</option><option value="sheet">회전 확인</option><option value="assigned">회전 지정</option><option value="transit">운송 중</option><option value="completed">완료</option></select></div>
   <div data-results></div>`;
   const search=q('[data-set-query]'),filter=q('[data-set-filter]');filter.value=state;
   const list=()=>{
    state=filter.value;
    q('[data-results]').innerHTML=groups.map((g,i)=>{
     const category=g.draft?'draft':g.turn?'assigned':'sheet';
     if(state!=='all'&&category!==state&&!(['transit','completed'].includes(state)&&g.rows.some(o=>actualStage(o)===state)))return '';
     if(!withText([g.driver,g.vehicle,...g.rows.flatMap(o=>[o.destination,o.origin,legLabel(o),o.chassis,o.model,o.region])],search.value))return '';
     const app=find(resources,g.rid)?.app;
     const route=[...new Set(g.rows.map(o=>pathText(o)))];
     return `<button class="kg-set ${bandClass(bands.get(g.rows[0].id))}" data-set="${i}"><span>${bandLabel(bands.get(g.rows[0].id))}<b>${esc(groupLabel(g))}</b> ${esc(g.vehicle)} <strong>${g.rows.length}대</strong></span>
     <span>${esc(route.join(' / '))}</span><small>${esc(statuses(g.rows))}${g.draft?(g.rows.some(r=>r.draft?.changed)?' · 원장 변경 확인':' · 전달 전'):!g.turn?' · 기사명만 확인':app===true?' · 기사 앱 조회 대상':app===false?' · 앱 미연결':''}</small></button>`;
    }).join('')||'<p class="kgm-empty">표시할 세트가 없습니다. 배차판에서 미배차 차량을 선택해 세트로 저장하세요.</p>';
    q('[data-results]').querySelectorAll('[data-set]').forEach(b=>b.onclick=()=>pick(groups[+b.dataset.set]));
   };
   search.oninput=filter.onchange=list;list();
  }else{
   q('[data-left]').innerHTML=`<div class="kg-route-title"><b>${active?esc(groupLabel(active)):'선택한 운송'} · ${rows.length}대</b><p>${esc(statuses(rows))}</p></div>
   ${rows.some(o=>o.draft?.changed)?'<p class="kgm-error">세트 저장 후 변경된 오더가 있습니다. 도착지와 차량을 다시 확인하세요.</p>':''}
   <ol class="kg-stops">${rows.map(o=>`<li><div>${o.routeKind?'<span class="kroute-tag">'+esc(legLabel(o))+'</span> ':''}<b>${esc(pathText(o))}</b> <span>${esc(o.region||'')}</span></div>
    <div>${esc(o.model)} · ${esc(o.chassis)} <small>${o.trip?'기사 앱 · ':''}${esc(STATUS[actualStage(o)])} ${esc(o.assignment?.driverName||'')} ${o.turn?esc(o.turn)+'회전':''}</small></div>
    ${o.note?'<div class="kg-instruction">'+esc(o.note)+'</div>':''}</li>`).join('')}</ol>`;
  }
 }
 function fleet(){
  const val=q('[data-fleet-query]').value;
  const slot=cap();
  const eligible=slot?new Set(inventory(data,slot.turn).stats.filter(v=>v.zone===slot.zone&&v.free===slot.limit).map(v=>v.r.id)):null;
  const fit=r=>r.availability==='available'&&useOf(data,r,rows,turn()).free>=Math.max(1,rows.length)&&!data.orders.some(o=>o.resourceId===r.id&&o.turn===turn()&&['transit','completed'].includes(actualStage(o)));
  const filtered=resources.filter(r=>(!q('[data-fit-only]').checked||fit(r))&&(!eligible||eligible.has(r.id))&&withText([r.driverName,r.vehicleNo,r.tp],val));
  q('[data-fleet-title]').innerHTML=slot?'<b>'+esc(zoneLabel(slot.zone))+' · '+slot.turn+'회전 · CAPA '+slot.limit+'대</b><small>매칭 가능 '+eligible.size+'대</small>':'<b>고정 차량 · '+resources.length+'대</b><small>'+resources.filter(r=>r.availability==='available').length+'대 가용</small>';
  filtered.sort((a,b)=>Number(fit(b))-Number(fit(a))||String(a.driverName||'').localeCompare(String(b.driverName||''),'ko',{numeric:true}));
  if(resource&&!filtered.some(r=>r.id===resource.id))resource=null;
  q('[data-fleet]').innerHTML=filtered.map(r=>{
   const m=useOf(data,r,rows,turn());
   return `<article><button data-rid="${esc(r.id)}" aria-pressed="${r.id===resource?.id}" class="kg-unit">
    <span><b>${esc(r.driverName)} · ${esc(r.vehicleNo||'차량 미연결')}</b><strong class="${r.availability==='available'?'kg-free':'kg-wait'}">${esc(AVAIL[r.availability])}</strong></span>
    <small>${esc(zoneLabel(r.zone)||'권역 미지정')} · TP ${esc(r.tp)} · 한도 ${esc(r.capacity)}대 · ${r.app?'앱 연결':'앱 미연결'}</small>
    <span class="kr-room">${turn()}회전 · 남은 자리 ${Math.max(0,m.free)}대 / 한도 ${esc(r.capacity)}대</span>
    <span>배차 ${m.assigned} · 운송 중 ${m.transit} · 완료 ${m.completed}${m.unplanned?' · 회전 확인 '+m.unplanned:''}</span>
    ${m.turns.length?'<small>편성 회전 '+m.turns.join(', ')+'</small>':''}</button>
    ${r.availability==='unknown'&&data.canWrite?'<button class="btn btn-sm btn-primary" data-available="'+esc(r.id)+'">'+esc(day.slice(5).replace('-','.'))+' 가용 확인</button>':''}</article>`;
  }).join('')||(slot&&!eligible.size?'<p>가용 차량이 변경되었습니다. 세트 해제 후 다시 편성하거나 차량 권역과 가용 상태를 확인하세요.</p>':'<p>해당 차량이 없습니다.</p>');
  q('[data-fleet]').querySelectorAll('[data-rid]').forEach(b=>b.onclick=()=>{
   resource=find(resources,b.dataset.rid);fleet();preview();
  });
  q('[data-fleet]').querySelectorAll('[data-available]').forEach(b=>b.onclick=()=>available(find(resources,b.dataset.available)));
 }
 function problem(){
  if(!rows.length||tab!=='pick')return '왼쪽에서 편성 세트를 열어 주세요.';
  if(rows.some(o=>!canPick(o)))return '운송 중이거나 완료한 회전은 변경할 수 없습니다.';
  if(rows.length>20)return '한 번에 20대 이하로 나누어 편성하세요.';
  if(rows.some(o=>o.draft)&&!active?.draft)return '기존 편성 세트를 열거나 해제한 뒤 지정하세요.';
  if(cap()&&rows.some(o=>o.draft?.changed))return '배차 내용 변경 · 세트 해제 후 다시 편성하세요.';
  if(new Set(rows.map(r=>r.model+'|'+r.chassis)).size!==rows.length)return '같은 차량의 각 구간은 별도 회전으로 편성하세요.';
  if(!resource)return '고정 차량을 선택하세요.';
  if(resource.availability==='unknown')return '이 차량의 운행 가능 여부를 확인한 후 가용 확인을 누르세요.';
  if(resource.availability!=='available')return '선택한 운송일에 운행할 수 있는 차량만 배차할 수 있습니다.';
  if(!Number.isInteger(turn())||turn()<1||turn()>20)return '회전을 1~20으로 입력하세요.';
  if(data.orders.some(o=>o.resourceId===resource.id&&o.turn===turn()&&['transit','completed'].includes(actualStage(o))))return '운송 중·완료된 회전입니다. 다른 회전을 선택하세요.';
  if(useOf(data,resource,rows,turn()).free<rows.length)return '적재 한도를 초과합니다. 회전 또는 선택 대수를 조정하세요.';
  if(rows.every(o=>o.resourceId===resource.id&&o.turn===turn()))return resource.app?'이미 이 회전으로 기사 앱 조회 대상입니다.':'이미 지정한 회전입니다. 기사 앱 연결을 확인하세요.';
  return '';
 }
 function preview(){
  note('');
  const m=resource&&useOf(data,resource,rows,turn()),why=problem();
  q('[data-preview]').innerHTML=(resource&&tab==='pick'?'<b>'+esc(resource.driverName)+' · '+esc(resource.vehicleNo)+' / 기존 '+m.used+' + 선택 '+rows.length+'대 / 한도 '+esc(resource.capacity)+'대</b>':'')+
   '<p>'+esc(why||(resource.app?'확정하면 기사 앱에서 조회할 수 있습니다. 문자는 발송하지 않습니다.':'기사 앱 미연결 · 관제 배차만 확정합니다.'))+'</p>';
  q('[data-match]').textContent=resource?.app?'배차 확정 · 기사 앱 전달':'배차만 확정';
  q('[data-match]').disabled=!!why||!data.canWrite;
  q('[data-draft]').hidden=!(data.canWrite&&tab==='pick'&&rows.length>0&&rows.length<=20&&rows.every(o=>o.status==='pending'&&!o.draft));
  q('[data-dissolve]').hidden=!(data.canWrite&&tab==='pick'&&active?.draft);
 }
 function draw(){left();fleet();preview();}
 async function submit(key,params,action){
  const signature=JSON.stringify([key,params]);
  if(!previous||previous.signature!==signature)previous={signature,request:crypto.randomUUID()};
  busy=true;dialog.inert=true;note('저장 중…');
  try{await action(previous.request);}
  catch(e){note(e.message||'저장 결과를 확인하지 못했습니다. 다시 시도하세요.');return false;}
  finally{dialog.inert=false;busy=false;}
  return true;
 }
 async function available(r){
  if(!data.canWrite||busy||r?.availability!=='unknown')return;
  if(!confirm(day+' '+r.driverName+' · '+r.vehicleNo+' 차량의 운행 가능 여부를 확인하셨나요? 이 날짜만 가용으로 저장합니다.'))return;
  const params={day,id:r.id,state:'available',note:r.availabilityNote||'',revision:r.availabilityRevision};
  if(!await submit('availability',params,key=>api.write('availability',params,key)))return;
  r.availability='available';resource=r;draw();
 }
 async function save(action){
  if(!data.canWrite||busy||!rows.length||action==='match'&&problem())return;
  const params={orders:rows.map(({id,revision})=>({id,revision})),draft:active?.draft||null};
  const label=action==='draft'?'기사 미지정 세트로 저장':action==='dissolve'?'편성 세트만 해제':resource.driverName+' · '+resource.vehicleNo+' · '+turn()+'회전으로 '+(resource.app?'확정하여 기사 앱에 표시':'배차만 확정 (앱 미연결)');
  if(action==='match')Object.assign(params,{resourceId:resource.id,resourceRevision:resource.revision,turn:turn(),app:resource.app});
  const warning=action==='match'&&rows.some(o=>o.status==='assigned')?'\n기존 배정이 변경되며 이전 기사의 앱 조회 대상에서 빠질 수 있습니다.':'';
  if(!confirm(day+' / '+rows.length+'대를 '+label+'할까요?'+warning))return;
  if(!await submit(action,params,key=>action==='match'&&cap()?api.capWrite(action,params,key):api.plan(action,params,key)))return;
  close();await api.done(label+' · '+rows.length+'대');
 }
 dialog.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;draw();});
 q('[data-fit-only]').onchange=()=>{if(resource&&!q('[data-fit-only]').checked)note('');fleet();if(resource&&!q('[data-rid][aria-pressed=true]'))resource=null;preview()};q('[data-turn]').oninput=()=>{fleet();preview();};q('[data-fleet-query]').oninput=()=>{fleet();preview();};
 for(const k of ['match','draft','dissolve'])q('[data-'+k+']').onclick=()=>save(k);
 if(active)pick(active);else draw();dialog.showModal();
}
