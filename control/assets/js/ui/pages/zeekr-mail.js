import {listOrder} from '../column-order.js';
import {esc} from '../../core/utils.js';
import {workspaceRpc} from '../../core/supabase-session.js';
import {matchMany} from '../../core/multi-search.js';
export default function renderMail(view) {
 const el=s=>view.querySelector(s),dayAt=i=>new Date(Date.now()+(9+24*i)*3600000).toISOString().slice(0,10);
 const fmt=x=>x?new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const date=/^20\d\d-\d\d-\d\d$/.test(params.get('day')||'')?params.get('day'):dayAt(1);
 const phone=(n,t)=>t?esc((n||'담당자 확인')+' · '+t):'—';
 const type=r=>r.status==='일치'?'ok':r.status==='담당자 변경'?'change':['취소','회송'].includes(r.status)?'skip':'hold';
 const title={all:'전체',hold:'확인 필요',change:'담당자 변경',skip:'취소·회송',ok:'일치'};
 const link=msg=>/^[0-9a-f]{12,32}$/.test(msg)?`<a class="btn btn-sm" target="_blank" rel="noopener noreferrer" href="https://mail.google.com/mail/u/?authuser=${encodeURIComponent(data.account||"")}#all/${msg}">원본 메일 ↗</a>`:'';
 let seq=0,data=null,mode='all',page=0,rolling=date===dayAt(1);
 view.innerHTML=`<section class="zm card card-pad">
 <header><div><small>수입차 운영　/　지커</small><h2>운송 요청 메일 자동 대조</h2></div>
 <div class="zm-tools"><label>배송일 <input class="input" type="date" value="${date}" data-date></label>
 <button class="btn" data-today>오늘</button><button class="btn" data-next>내일</button><button class="btn btn-primary" data-load>대조 결과 새로고침</button></div></header>
 <div class="zm-info" role="status"></div><div data-body></div></section>`;
 const day=el('[data-date]'),body=el('[data-body]'),status=el('.zm-info');
 const change=v=>{day.value=v;mode='all';page=0;load()};
 el('[data-today]').onclick=()=>{rolling=false;change(dayAt(0))};
 el('[data-next]').onclick=()=>{rolling=true;change(dayAt(1))};
 day.onchange=()=>{rolling=false;change(day.value)};el('[data-load]').onclick=()=>load();
 const columnOrder=listOrder();
  function draw(){
  const sorted=data.rows.filter(r=>(mode==='all'||mode===type(r))&&matchMany([r.vin,r.site,r.name,r.old,r.tail,r.oldtail,r.address,r.dest,r.status].join(' '),el('[data-search]').value))
   .sort((a,b)=>['hold','change','skip','ok'].indexOf(type(a))-['hold','change','skip','ok'].indexOf(type(b))||String(a.site||'').localeCompare(b.site||'','ko')||String(a.vin).localeCompare(b.vin));
  el('[data-rows]').innerHTML=columnOrder.rows(sorted,r=>[r.status,r.site+' '+r.vin,r.dest||r.address,r.old+' '+r.oldtail,r.name+' '+r.tail,type(r)==='skip'?'발송 제외':type(r)==='hold'||data.warning?'발송 보류':r.sent?'중복 발송 차단':type(r)==='change'?'이 운송 건만 변경':'기존 수신처']).slice(page*50,page*50+50).map(r=>`<tr>
  <td><span class="zm-flag ${type(r)}">${esc(r.status)}</span>${r.sent?'<small>배정 문자 이력 있음</small>':''}</td>
  <td><b>${esc(r.site||'하차지 미기재')}</b><small>${esc(r.vin||'번호 확인')}</small></td>
  <td>${esc(r.dest||'—')}${r.status==='주소 확인'?`<small>요청서 → ${esc(r.address||'—')}</small>`:!r.dest&&r.address?`<small>${esc(r.address)}</small>`:''}</td>
  <td>${phone(r.old,r.oldtail)}</td><td><b>${phone(r.name,r.tail)}</b></td>
  <td>${type(r)==='skip'?'발송 제외':type(r)==='hold'||data.warning?'발송 보류':r.sent?'중복 발송 차단':type(r)==='change'?'이 운송 건만 변경':'기존 수신처'}</td></tr>`).join('')||'<tr><td colspan="6">해당하는 항목이 없습니다.</td></tr>';
  columnOrder.bind(el('[data-rows]'),()=>{page=0;draw();});
  el('[data-count]').textContent=`${sorted.length}건 · ${page+1} / ${Math.max(1,Math.ceil(sorted.length/50))}`;
  el('[data-prev]').disabled=!page;el('[data-more]').disabled=sorted.length<=(page+1)*50;
  view.querySelectorAll('[data-flt]').forEach(b=>b.setAttribute('aria-pressed',String(mode===b.dataset.flt)));
 }
 function history(h,i){
  const prior=data.history[i+1],before=new Map((prior?.rows||[]).map(r=>[r.vin,r])),list=[];
  for(const r of h.rows){
    const p=before.get(r.vin);before.delete(r.vin);
    const dif=!p?[prior?'추가':'최초']:[p.kind!==r.kind&&'구분',p.address!==r.address&&'주소',p.site!==r.site&&'하차지',(p.name!==r.name||p.tail!==r.tail)&&'담당자'].filter(Boolean);
    if(dif.length)list.push(`${esc(r.vin)}　${esc(r.site)} · ${dif.join('·')} ${r.kind==='cancel'?'취소':r.kind==='return'?'회송':''} ${p&&p.address!==r.address?esc(p.address)+' → '+esc(r.address):''} ${p?phone(p.name,p.tail)+' → ':''}${phone(r.name,r.tail)}`);
  }
  for(const p of before.values())list.push(`${esc(p.vin)}　${esc(p.site)} · 새 요청서에 없음`);
  return `<details><summary>${fmt(h.at)} 수신　${h.n}대 · ${prior?'변경':'최초'} ${list.length}건 ${i?'':' · 최신본'}</summary>${link(h.msg)}${list.map(v=>`<p>${v}</p>`).join('')}</details>`;
 }
 async function load(background=false){
   const id=++seq,d=day.value;
   if(!background){body.replaceChildren();status.textContent='관제에 수신된 요청서와 배차를 비교하고 있습니다.'}
   if(!d){status.textContent='배송일을 선택하세요.';return}
   try{
    const out=await workspaceRpc('mm_zmail_board',{p_day:d},{timeoutMs:12000});
    if(id!==seq||!view.isConnected)return;
    const filter=el('[data-search]')?.value||'',old=JSON.stringify(data);
    data=out;
    const top=data.history[0],warn=data.error?'메일 수집 오류 · 발송 전 확인 필요':data.warning||(!top?'해당 배송일 요청서가 없습니다.':'');
    status.classList.toggle('needs',!!warn||!data.connected);
    status.textContent=[data.connected?'10분마다 자동 확인':'예약 연결 대기',`마지막 정상 확인 ${fmt(data.ok)}`,`최신 메일 ${fmt(top?.at)}`,warn].filter(Boolean).join('　·　');
    if(background&&old===JSON.stringify(data))return;
    const n=k=>k==='all'?data.rows.length:data.rows.filter(r=>type(r)===k).length;
    body.innerHTML=`<div class="zm-stats">${Object.entries(title).map(([k,t])=>`<button data-flt="${k}" class="${k}">${t}<strong>${n(k)}</strong></button>`).join('')}</div>
    <div class="zm-tools"><input class="input" data-search type="search" aria-label="메일 대조 결과 검색" placeholder="차대번호·도착지·담당자 검색" value="${esc(filter)}">${top?link(top.msg):''}
    <a class="btn" href="#/board?view=manage&date=${d}">배차판</a><a class="btn" href="#/customer-share?tab=showrooms&source=dispatch&brand=ZEEKR&day=${d}">배송 문자 확인</a></div>
    <p class="zm-note">번호는 끝 네 자리만 보입니다. 배송일·차대번호·주소가 일치할 때만 요청서의 담당자를 사용합니다. 전시장 기본 연락처는 유지됩니다.</p>
    <div class="table-scroll"><table class="data"><thead><tr><th>대조 결과</th><th>하차지 · 차대번호</th><th>배차 주소</th><th>기본 수신처</th><th>요청서 수신처</th><th>문자 처리</th></tr></thead><tbody data-rows></tbody></table></div>
    <div class="zm-tools"><button class="btn btn-sm" data-prev>이전</button><span data-count></span><button class="btn btn-sm" data-more>다음</button></div>
    <h3>요청서 변경 이력</h3>${data.history.map(history).join('')||'<p>수신 이력이 없습니다.</p>'}`;
    el('[data-prev]').onclick=()=>{page--;draw()};el('[data-more]').onclick=()=>{page++;draw()};
    el('[data-search]').oninput=()=>{page=0;draw()};view.querySelectorAll('[data-flt]').forEach(b=>b.onclick=()=>{mode=b.dataset.flt;page=0;draw()});page=0;draw();
   }catch{if(id===seq){status.classList.add('needs');status.textContent='대조 결과를 불러오지 못했습니다. 로그인과 배차 권한을 확인하고 새로고침하세요.';body.replaceChildren();data=null}}
 }
 load();
 const job=setInterval(()=>{if(!view.isConnected)return clearInterval(job);if(document.hidden||view.hidden)return;
   if(rolling&&day.value!==dayAt(1))change(dayAt(1));else load(true)},60000);
}
