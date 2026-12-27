import {icon} from './touch-controls.js';
import {vinNotice,vehicleCard} from './yard.js';
import {validVin} from './domain.js';
import {tripControls} from './transport.js';
import {mountFinder} from './find-vehicles.js?v=carrier1';

export function ordersView(day){
 return `<section class="run-sheet"><div class="run-top"><h1>내 배차</h1><span id="run-count"></span></div>
 <div class="run-day"><input id="day" type="date" aria-label="운송일" value="${day}"><button id="query">조회</button></div>
 <div id="find-vehicles"></div><div id="gate-panel" hidden></div>
 <div class="scan-box">
 <input id="vin-photo" hidden type="file" accept="image/*" capture="environment" aria-label="차대번호 촬영">
 <button id="shoot" disabled>${icon('camera')} 차대번호 촬영</button>
 <details id="manual"><summary>차대번호 직접 입력</summary>
 <label>차대번호 17자리<input id="vin" maxlength="30" autocomplete="off" placeholder="VIN 17자리"></label><button id="compare">내 배차와 비교</button></details>
 <div id="vin-result" role="status"></div></div>
 <div id="order-list">배차 확인 중…</div></section>`;
}
export function displayOrders(content,rows,esc,yardAvailable,progressAvailable,readOnly=false){
 const checked=rows.filter(r=>r.vinCheckedAt).length;
 content.querySelector('#run-count').textContent='실차 확인 '+checked+' / '+rows.length+'대';
 if(!readOnly)content.querySelector('#shoot').disabled=!rows.length;
 content.querySelector('#order-list').innerHTML=rows.length?vinNotice(rows,esc)+
 (rows.some(r=>!validVin(r.vin))?'<p class="notice">17자리 차대번호가 없는 차량은 배차 담당자에게 확인하세요.</p>':'')+
 rows.map((r,i)=>{
  const km=Number(r.distanceKm);
  const notes=[r.departTime&&'출발 '+r.departTime,r.arrivalTime&&'도착 '+r.arrivalTime,r.driverNote].filter(Boolean);
  return `<article data-row="${i}" class="run-card${r.vinCheckedAt?' is-checked':''}">
  <div class="run-meta"><span>${esc(r.departmentLabel||'수입차')} · ${r.turn?esc(r.turn)+'회전':'회전 미지정'}</span>
  <strong data-check>${r.vinCheckedAt?'✓ 실차 확인 완료':'확인 전'}</strong></div>
  ${vehicleCard(r,esc,yardAvailable)}
  <p class="run-route">${esc(r.origin||'출발지 미등록')} → <b>${esc(r.destination||'도착지 미등록')}</b>${Number.isFinite(km)&&km>0?' <span>'+km.toLocaleString('ko-KR')+' km</span>':''}</p>
  ${notes.length?'<div class="route-note"><strong>시간 · 특이사항</strong><div>'+notes.map(esc).join(' · ')+'</div></div>':''}
  <div data-order-advice="${esc(r.id)}"></div>
  <p class="run-customer">${esc(r.customer)}</p>
  ${progressAvailable?tripControls(r,readOnly):'<p>운행 상태 연동 준비 중</p>'}</article>`;
 }).join(''):'<p>선택한 날에 연결된 배차가 없습니다. 누락이 의심되면 배차 담당자에게 확인하세요.</p>';
 mountFinder(content,rows,esc);
}
export function paintMatches(content,rows,matches=[]){
 for(const card of content.querySelectorAll('[data-row]')){
  const r=rows[Number(card.dataset.row)];
  const hit=matches.includes(r)&&!r.vinCheckedAt;
  card.classList.toggle('is-candidate',hit);
  card.querySelector('[data-check]').textContent=r.vinCheckedAt?'✓ 실차 확인 완료':hit?'일치 · 저장 전':'확인 전';
 }
}
