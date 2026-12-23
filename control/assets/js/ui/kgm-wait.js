import {esc} from '../core/utils.js';
import {stages,completedStage,severity,sinceHand} from '../core/kgm-wait.js';
export function warning(o,work,now){
 const h=sinceHand(o,work,now),level=severity(h);
 return h<0?'':'<strong class="kw-age kw-age-'+level+'">'+(level===2?'긴급 · ':level?'주의 · ':'')+'인도 후 '+h+'시간</strong>';
}
export function filters(rows,work,selected){
 const count={};for(const o of rows){const k=completedStage(work.get(o.id));count[k]=(count[k]||0)+1}
 return '<div class="kw-picks" role="group" aria-label="마지막 완료 단계 선택"><b>마지막 완료 단계</b>'+
 Object.entries(stages).map(([k,label])=>'<label><input type="checkbox" data-kw-stage="'+k+'" '+(selected.has(k)?'checked':'')+'>'+label+' <b>'+(count[k]||0)+'</b></label>').join('')+
 '<button type="button" class="btn btn-sm" data-kw-all>전체 선택</button><button type="button" class="btn btn-sm" data-kw-clear>전체 해제</button></div>';
}
export function wire(root,selected,refresh){
 root.querySelectorAll('[data-kw-stage]').forEach(box=>box.onchange=()=>{
  if(box.checked)selected.add(box.dataset.kwStage);else selected.delete(box.dataset.kwStage);
  refresh();
 });
 for(const action of ['all','clear']){
  const btn=root.querySelector('[data-kw-'+action+']');
  if(btn)btn.onclick=()=>{selected.clear();root.querySelectorAll('[data-kw-stage]').forEach(box=>{box.checked=action==='all';if(box.checked)selected.add(box.dataset.kwStage)});refresh()};
 }
}
export async function backlog(el,fetchRows,day,onReload){
 if(!el)return;
 el.textContent='지난 운송일 미출발 내역 대조 중…';
 try{
  const response=await fetchRows();
  if(response.day!==day)throw Error('운송일이 바뀌었습니다. 오늘 배차를 다시 조회하세요.');
  const rows=response.rows,run=response.run;
  const work=o=>o.bound?o:null;
  rows.sort((a,b)=>sinceHand(b,work(b))-sinceHand(a,work(a)));
  const current=rows.filter(o=>!o.legacy);
  const assigned=current.filter(r=>r.status==='assigned').length;
  const warnings=current.filter(o=>severity(sinceHand(o,work(o)))).length;
  const review=rows.length-current.length;
  el.innerHTML=`<details ${warnings?'open':''}><summary>이전 운송일 · 미출발 확인 ${current.length}건　배정 후 미출발 ${assigned}건　이전 기록 ${review}건　${warnings?'⚠ 인도 지연 '+warnings+'건':''}</summary>
  <p class="kw-hint">같은 차량·출고일·구간은 최신 기록으로 대조합니다. 12월 22일까지의 기록은 별도 확인 목록에만 표시합니다. 날짜를 누르면 원배차가 열립니다.</p>
  <div class="kw-tools"><button type="button" class="btn btn-sm" data-kw-old aria-pressed="false">이전 기록 확인 ${review}건</button><input type="search" data-kw-find class="input" placeholder="차대번호·도착지·기사" aria-label="이전 미출발 검색">
   <select class="input" data-kw-status aria-label="이전 미출발 구분"><option value="">전체</option><option value="delay">인도 지연</option><option value="assigned">배정 후 미출발</option><option value="other">이월 확인</option></select>
   <button type="button" class="btn btn-sm" data-kw-prev>이전</button><span data-kw-at></span><button type="button" class="btn btn-sm" data-kw-next>다음</button></div>
  <div class="kw-table"><table><thead><tr><th>운송일</th><th>차종 · 차대번호</th><th>도착지</th><th>단계</th><th>인도 시각 · 경과</th><th>기사</th><th>확인 사항</th></tr></thead><tbody></tbody></table></div></details>
  <p class="kw-hint">오늘 자동 이월 ${run?Number(run.moved)+'건'+(run.failed?' · 오류 '+Number(run.failed)+'건':''):'실행 기록 없음'} · 매일 00:05 이월, 00:35 재확인 · 배정·편성·보류·충돌 건은 원배차 유지</p>`;
  let page=0,old=false;
  const q=s=>el.querySelector('[data-kw-'+s+']');
  function paint(){
   const term=q('find').value.trim().toUpperCase().split(/[\s,]+/).filter(Boolean),mode=q('status').value;
   const list=rows.filter(r=>!!r.legacy===old&&(!mode||(mode==='delay'?severity(sinceHand(r,work(r))):mode==='assigned'?r.status==='assigned':r.status!=='assigned'))&&(!term.length||term.some(x=>[r.chassis,r.destination,r.model,r.driver].join(' ').toUpperCase().includes(x))));
   const size=20;
   q('at').textContent=list.length? (page*size+1)+'–'+Math.min(list.length,(page+1)*size)+' / '+list.length+'건':'0건';
   q('prev').disabled=!page;q('next').disabled=(page+1)*size>=list.length;
   el.querySelector('tbody').innerHTML=list.slice(page*size,(page+1)*size).map(o=>'<tr><td><a data-link href="#/kgm?date='+encodeURIComponent(o.day)+'&amp;waitVin='+encodeURIComponent(o.chassis)+'">'+esc(o.day)+'</a></td><td>'+esc(o.model)+' · '+esc(o.chassis)+' ('+esc(o.leg||1)+'구간)</td><td>'+esc(o.destination)+'</td><td>'+stages[completedStage(work(o))]+'</td><td>'+esc(o.times?.hand?.replace('T',' ').slice(0,16)||'—')+' '+warning(o,work(o))+'</td><td>'+esc(o.driver||'—')+'</td><td>'+esc(o.reason||'이월 대기')+'</td></tr>').join('')||'<tr><td colspan="7">해당 내역이 없습니다.</td></tr>';
  }
  q('old').onclick=()=>{old=!old;q('old').setAttribute('aria-pressed',String(old));q('old').textContent=old?'미출발 목록으로 돌아가기':'이전 기록 확인 '+review+'건';q('find').value=q('status').value='';page=0;paint()};
  q('prev').onclick=()=>{page--;paint()};q('next').onclick=()=>{page++;paint()};
  q('find').oninput=q('status').onchange=()=>{page=0;paint()};paint();
 }catch(e){el.textContent='이전 미출발 조회 실패 · '+e.message+' ';const b=document.createElement('button');b.className='btn btn-sm';b.textContent='다시 조회';b.onclick=onReload;el.append(b)}
}
