import {tripHome,previewTrip} from './trip-flags.js';
import {showReport,period} from './mail-report.js';
import {workspaceRpc,workspaceProfile} from '../../core/supabase-session.js';
import {esc} from '../../core/utils.js';

const teams={dispatch:'배차',settlement:'정산',both:'배차·정산'};
const sources={company:'공용',personal:'본인 전용'};
const tabs={report:'배차 이력 보고서',alerts:'변경 알림',holds:'보류 관리',auto:'자동 처리 이력',pending:'검토 대기',shared:'반영 중',history:'반영 이력',hidden:'제외'};
const date=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'연결 대기';
const api=p_input=>workspaceRpc('mm_mail_flags',{p_input});
const btn=(op,label,primary=false)=>'<button type="button" class="btn btn-sm '+(primary?'btn-primary':'btn-outline')+'" data-op="'+op+'">'+esc(label)+'</button>';
const choice=(dict,val)=>Object.entries(dict).map(([k,t])=>'<option value="'+k+'" '+(val===k?'selected':'')+'>'+esc(t)+'</option>').join('');
const badge=(s,t='blue')=>'<span class="badge '+t+'">'+esc(s)+'</span> ';
const uniq=a=>[...new Set(a.filter(Boolean))];
const combine=(a,b)=>a?.length?b+a.join(' · '):'';
const safeText=s=>String(s||'').replace(/\s+/g,' ').trim();
function analyze(r){
 const {v=[],t=[],p=[],f=[],d=[],more=false}=r.facts||{},tags=r.labels||[],has=(...a)=>a.some(x=>f.includes(x));
 const finance=tags.some(x=>['정산','단가','마감'].includes(x));
 const trade=tags.some(x=>['배차','도착지','회송','출고','시간','파손'].includes(x))||has('재배차','출고불가','이월');
 const changes=has('일정변경','도착지변경','배송지변경','주소변경','담당자변경','연락처변경','변경','수정','정정');
 const risk=has('긴급','취소','보류','철회','출고불가','입고불가','지연','연기','사고','클레임','데미지','파손');
 const head=[r.brand!=='기타'&&r.brand,v.length?v.length+'대'+(more?' 이상':''):r.suffix?'VIN 끝 '+r.suffix:'',...tags.filter(x=>['배차','출고','도착지','회송','정산','마감','단가','파손'].includes(x)).slice(0,3)].filter(Boolean).join(' ');
 const detail=f.length?f.slice(0,6).join(' · '):tags.filter(x=>x!=='기타').join(' · ')||'운송 관련 안내';
 const checks=uniq([
  has('취소아님','취소철회','취소불가','취소없','변경없')?'취소·변경 여부 재확인':has('취소','보류','철회','입고불가','출고불가')?'배차 유지 여부를 출발 전 확인':'',
  has('담당자변경','연락처변경')?'안내 문자 발송 전 수신처 확인':'',
  has('도착지변경','주소변경','배송지변경','회송','반송')||tags.includes('도착지')?'하차지·경로 대조':'',
  has('연기','일정변경','지연','이월')||t.length||d.length>1?'운송일·방문 시간 확인':'',
  tags.includes('파손')?'차량 상태와 사고 접수 확인':'',
  finance?'정산 대상·금액과 적용 기준 확인':'',
  changes?'기존 배차와 변경 범위 대조':trade?'기사 배정과 출고 조건 확인':''
 ]);
 const summary=uniq([head,detail,combine(d,'언급일 '),combine(t,'시간 '),combine(p,'관련 지역 '),checks.slice(0,3).join(' / ')]).join('  |  ').slice(0,360);
 const candidates=r.options||[], matches=new Map(),byVin=new Map();
 for(const o of candidates){if(!byVin.has(o.vin))byVin.set(o.vin,[]);byVin.get(o.vin).push(o);}
 const ambiguous=[],missing=[];
 for(const vin of v){
  const rows=byVin.get(vin)||[];
  if(!rows.length)missing.push(vin);
  else if(rows.length===1&&rows[0].status==='normal'&&(!d.length||d.length===1&&d[0]===rows[0].day)&&!more&&candidates.length<=160)matches.set(rows[0].id,rows[0]);
  else ambiguous.push(vin);
 }
 const selected=r.target?(r.linked||[]).filter(l=>candidates.some(o=>o.id===l.id&&o.day===l.day&&o.vin===l.vin&&o.status==='normal')).map(l=>l.id):[...matches.keys()];
 const days=uniq(candidates.filter(o=>selected.includes(o.id)).map(o=>o.day));
 return {risk,checks,summary,target:r.target||(finance?trade?'both':'settlement':'dispatch'),selected,ambiguous,missing,
  day:r.target?r.day||'':days.length===1?days[0]:'',v,more,d,t,p};
}
function evidence(r,a){
 const where=uniq(r.options?.map(o=>o.destination)),days=uniq(r.options?.map(o=>o.day));
 const msg=[
 a.more||r.options?.length>160?'후보가 많아 일부만 표시합니다. 차량 범위를 확인하세요.':'',
 a.ambiguous.length?'중복·일자·상태 확인 '+a.ambiguous.length+'대':'',
 a.missing.length?'원장 미일치 '+a.missing.length+'대':'',
 !a.v.length?'본문에서 전체 차대번호를 찾지 못했습니다. 운송일과 지역 또는 차량번호로 대조할 수 있습니다.':'',
 a.d.length&&days.length&&!a.d.some(x=>days.includes(x))?'메일에 언급된 날짜와 현재 운송일이 다릅니다.':'',
 a.p.length&&where.length&&!where.some(x=>a.p.some(p=>x?.toUpperCase().includes(p)))?'언급 지역과 현재 도착지를 확인하세요.':'',
 r.linked?.length>a.selected.length?'기존 연결이 달라졌습니다. 배차를 다시 확인하세요.':'',
 !r.facts?'기존 분류만 표시 중입니다.':''].filter(Boolean);
 return msg.length?'<p class="mf-warning">'+esc(msg.join(' · '))+'</p>'+
 (a.missing.length?'<details><summary>미일치 차대번호</summary><p>'+esc(a.missing.join(' · '))+'</p></details>':''):'';
}
function choices(rows,selected){
 if(!rows.length)return '<p class="muted">연결할 배차가 없습니다. 요약만 공유하거나 아래에서 다시 찾을 수 있습니다.</p>';
 return rows.slice(0,160).map((o,i)=>'<label class="mf-match"><input type="checkbox" data-row="'+i+'" '+(o.status!=='normal'?'disabled':selected.includes(o.id)?'checked':'')+'><span><b>'+esc(o.day)+'　'+esc(o.vin)+'</b> '+(o.status!=='normal'?badge(o.status==='cancelled'?'취소 · 제외':'운송 상태 확인','amber'):'')+'<br>'+esc([o.origin||'출발지 미입력','→',o.destination||'도착지 미입력','·',o.driver||'미배정'].join(' '))+'</span></label>').join('');
}
function history(r){
 const h=r.snapshot||{}, prior=h.prior;
 const links=x=>(x.links||[]).map(v=>'<div>'+esc([v.day,v.vin,v.destination].filter(Boolean).join(' · '))+'</div>').join('');
 return badge(h.kind||({share:'공유',hide:'제외',restore:'복원'})[r.action]||'변경')+badge(sources[r.src])+'<b>'+date(r.at)+'</b> · '+esc(r.actor)+' · '+esc(r.brand)+' · '+esc(teams[h.target]||'검토')+' · '+(h.links||[]).length+'건'+
 '<p class="mf-text">'+esc(h.summary||'공유한 요약 없음')+'</p>'+links(h)+(prior&&h.kind==='수정'?'<details><summary>수정 전 내용</summary>'+esc(prior.summary)+' '+esc(teams[prior.target])+' '+links(prior)+'</details>':'')+
 '<small class="muted">수신 '+date(r.received)+' · 기록 '+esc(String(r.version))+' · '+esc(r.id.slice(0,8))+'</small>';
}
function cardHtml(r,a,tab){
 const mail='https://mail.google.com/mail/?authuser='+(r.src==='personal'?'0':'1')+'#all/'+encodeURIComponent(r.mid);
 const header='<div class="mf-line">'+badge(sources[r.src],r.src==='personal'?'amber':'blue')+(a.risk?badge('우선 확인','amber'):'')+'<b>'+esc(r.brand)+' · '+date(r.received)+'</b><a href="'+esc(mail)+'" rel="noopener noreferrer" target="_blank">Gmail 원문 ↗</a></div>';
 if(tab==='hidden')return header+'<p>'+esc(a.summary)+'</p>'+btn('restore','검토 대기로 복원');
 const full=tab==='shared';
 return header+(full?'<p>'+badge(teams[r.target])+' '+date(r.approved)+' 반영 · '+r.linked.length+'건 연결</p>':'')+
 '<p class="mf-text">'+esc(r.summary||a.summary)+'</p>'+evidence(r,a)+
 (r.boardOk?'<div data-pick><div class="mf-line"><strong>배차 대조</strong><span data-count></span>'+btn('clear','선택 해제')+'</div><div data-options>'+choices(r.options,a.selected)+'</div>'+
 '<details class="mf-lookup"><summary>다른 운송일·차대번호로 찾기</summary><div class="mf-line"><label>운송일 <input type="date" class="input input-sm" name="findDay" value="'+esc(a.day||a.d[0]||'')+'"></label><label>VIN / Commission <input class="input input-sm" name="findVin" maxlength="24" placeholder="전체 번호"></label>'+btn('find','배차 찾기')+btn('reset','자동 대조로 복귀')+'</div></details></div>':'')+
 '<details><summary>요약·적용일 조정</summary><label>참고일 <input class="input input-sm" name="day" type="date" value="'+esc(a.day)+'"></label>'+
 '<label>공유할 요약<textarea class="input" name="summary" rows="3" maxlength="360">'+esc(r.summary||a.summary)+'</textarea></label><small>연락처와 개인 정보는 제외하세요. 배차판에는 선택한 행의 운송일로 표시됩니다.</small></details>'+
 '<div class="mf-line"><label>공유 대상 <select class="select select-sm" name="team">'+choice(teams,a.target)+'</select></label>'+btn('share','승인 후 공유',true)+btn('hide',full?'공유 중지':'제외')+'</div><p role="status"></p>';
}

const routeNames={cancel:'취소',delay:'연기·이월',block:'출고 차단·보류',schedule:'일정 변경',change:'변경 확인',place:'도착지·담당 변경',restore:'재개 확인',review:'개별 확인',info:'운송 참고',call:'사전 연락',return:'회송'};
function drawRoute(card,r,tab,act){
 const hold=['cancel','delay','block'].includes(r.kind);
 const visible=tab==='holds'?r.items.filter(i=>!i.released):r.items;
 const matched=visible.filter(i=>i.order),blocked=visible.filter(i=>i.held);
 const status=blocked.length?'보류 '+blocked.length+'대 · 자동문자 중지':hold&&visible.some(i=>!i.released&&!i.past)?'대상 배차 확인 필요':r.acked?'확인 완료':tab==='auto'?'판독 이력':'확인 필요';
 const open='https://mail.google.com/mail/?authuser=1#all/'+encodeURIComponent(r.mid);
 card.classList.add('mf-case');if(blocked.length)card.classList.add('mf-danger');
 card.innerHTML='<div class="mf-line"><b>'+esc(routeNames[r.kind])+'</b><span class="mf-case-status">'+esc(status)+'</span> <span>'+esc(r.brand)+' · '+date(r.received)+'</span> <a href="'+esc(open)+'" target="_blank" rel="noopener noreferrer">공용 원문 ↗</a></div>'+
 '<p>배차 연결 <b>'+matched.length+'대</b>'+(tab==='auto'?' · 일치한 차량만 기록':' · 연결 확인 '+(visible.length-matched.length)+'건')+(r.kind==='review'?' · 대상이 불명확해 자동 보류하지 않았습니다.':'')+'</p>'+
 (visible.length>8?'<input type="search" class="input input-sm" aria-label="이 메일의 차량 검색" placeholder="이 메일에서 VIN 또는 일자 찾기">':'')+
 '<div data-lines></div><div class="mf-line">'+(r.acked?'<small>확인 · '+esc(r.items.find(i=>i.by)?.by||'관리자')+' · '+date(r.acked)+'</small>':tab==='auto'?'':btn('ack','이 메일의 '+routeNames[r.kind]+' '+r.items.length+'건 확인',true))+
 (hold&&visible.some(i=>!i.released)?'<small>확인해도 보류는 유지됩니다. 차량별로 해제하세요.</small>':'')+'</div><p role="status"></p>';
 const lines=card.querySelector('[data-lines]'),box=card.querySelector('input');
 let cap=12;
 function show(){
  const find=box?.value.trim().toUpperCase()||'';
  const list=visible.filter(i=>!find||[i.vin,i.day,i.summary].join(' ').includes(find));
  lines.innerHTML=list.slice(0,cap).map(i=>'<div class="mf-car"><span>'+(workspaceProfile()?.role==='admin'&&/^[A-HJ-NPR-Z0-9]{17}$/.test(i.vin)?'<button class="btn btn-sm btn-outline" type="button" data-vin="'+esc(i.vin)+'">'+esc(i.vin)+' ↗</button>':'<b>'+esc(i.vin||'VIN 미확인')+'</b>')+'<br>'+esc(i.summary)+'</span>'+
    (i.past?'<small>'+esc(i.day)+' · 최초 연결 기록</small>':i.order?'<a class="btn btn-sm" href="#/board?view=manage&amp;date='+encodeURIComponent(i.day)+'&amp;from='+encodeURIComponent(i.day)+'&amp;q='+encodeURIComponent(i.vin)+'">'+esc(i.day)+' 배차 보기</a>':'<small>일치 배차 없음 또는 중복</small>')+
    (i.released?'<small>해제 · '+esc(i.releaser||'관리자')+' · '+date(i.released)+'</small>':hold&&!i.past?'<button type="button" class="btn btn-sm btn-outline" data-release="'+esc(i.id)+'">'+(i.held?'보류 해제':'향후 보류 해제')+'</button>':'')+'</div>').join('')+
   (list.length>cap?btn('more','더 보기 · '+(list.length-cap)+'건 남음'):!list.length?'<p>일치하는 차량이 없습니다.</p>':'');
 }
 show();if(box)box.oninput=()=>{cap=12;show();};
 card.onclick=e=>{
  const el=e.target.closest('button');if(!el)return;
  if(el.dataset.act==='close-preview')return el.closest('.tf-history-preview')?.remove();
  if(el.dataset.vin){
   const i=visible.find(v=>v.vin===el.dataset.vin);
   if(i)return previewTrip(card,el.closest('.mf-car'),{seen:r.received,day:i.day,kind:routeNames[r.kind],tag:i.summary,match:{order:i.order}},el);
   return;
  }
  if(el.dataset.op==='more'){cap+=50;show();return;}
  if(el.dataset.op==='ack'){
   if(r.items.length>1&&!confirm('같은 메일의 '+routeNames[r.kind]+' '+r.items.length+'건을 확인 처리할까요? 보류는 유지됩니다.'))return;
   act({op:'ack',ids:r.items.map(i=>i.id),flag:r.flag,kind:r.kind,received:r.received},el);
  }else if(el.dataset.release){
   const item=visible.find(i=>i.id===el.dataset.release);
   if(item&&confirm(item.vin+' 차량의 이 메일 보류를 해제할까요? 다른 보류가 없으면 다음 예약 문자에 포함될 수 있습니다. 지금 발송하지 않습니다.'))act({op:'release',id:item.id,vin:item.vin},el);
  }
 };
}

function drawHourly(panel,payload,stats){
 const hours=payload?.hours||[], gaps=payload?.gaps||[], pending=gaps.reduce((s,x)=>s+x.n,0);
 if(!hours.length)throw Error('missing hours');
 const span=h=>date(Date.parse(h.at)-3600000)+' ~ '+date(h.at).split(' ').pop();
 const type=x=>esc([x.delivery||'운송일 미정',x.brand||'기타',routeNames[x.kind]||'기타'].join(' · '))+' <b>'+Number(x.n)+'건</b>';
 const metric=(label,n)=>'<div>'+label+'<strong>'+Number(n)+'</strong></div>';
 const late=!payload.through||Date.now()-Date.parse(payload.through)>25*60000;
 const overdue=Date.now()-Date.parse(hours[0].at)>65*60000;
 panel.innerHTML='<div class="mh-head"><h3>시간별 메일 보고서</h3><select class="select select-sm" aria-label="보고 시간대">'+hours.map((h,i)=>'<option value="'+i+'">'+esc(span(h))+' · '+Number(h.mails)+'통</option>').join('')+'</select></div>'+
 '<p class="muted">공용 배차 메일 · 한국시간 매시 정각 갱신 · 최근 24시간</p><div data-window></div>'+
 '<h4>현재 처리할 일</h4><div class="mh-metrics">'+metric('미확인 알림',stats.alerts)+metric('미해제 요청',stats.holds)+metric('배차 연결 확인',pending)+metric('문자 중지 차량',stats.blocked)+'</div>'+
 (pending?'<details open><summary>배차 연결 확인 '+pending+'건 · 보류 관리에서 차량을 대조하세요</summary>'+gaps.map(x=>'<div>'+type(x)+'</div>').join('')+'</details>':'')+
 '<div class="mf-line">'+btn('holds','보류 관리 열기')+btn('report','배차 이력 보기')+'</div>';
 const select=panel.querySelector('select');
 select.onchange=()=>{
  const h=hours[+select.value], wait=!payload.through||Date.parse(payload.through)<Date.parse(h.at);
  panel.querySelector('[data-window]').innerHTML=((wait||late||overdue)?'<p class="mf-warning">'+(overdue?'정시 집계 지연 · ':'')+(late?'공용 메일 수집 지연 · ':'')+(wait?'선택 시간대는 수집 중입니다. 다음 정시 집계에서 보완합니다.':'마지막 집계 기준입니다.')+'</p>':'')+
  '<div class="mh-metrics">'+metric('신규 메일',h.mails)+metric('관련 차량',h.cars)+metric('취소·연기·차단',h.stop)+metric('배차 연결 기록',h.linked)+'</div>'+
  '<p><b>'+(h.stop?'출고 전 보류 확인':h.changes||h.checks?'운송 변경 대조':h.mails?'업무 참고':wait?'집계 대기':'해당 시간 신규 배차 알림 없음')+'</b>　일정·배차 변경 '+Number(h.changes)+'건 · 재개 '+Number(h.resume)+'건 · 개별 확인 '+Number(h.checks)+'건</p>'+
  (h.types.length?'<details open><summary>운송일·브랜드별 요청</summary>'+h.types.map(x=>'<div>'+type(x)+'</div>').join('')+(h.types.length===25?'<small>상위 25개 표시</small>':'')+'</details>':'')+
  '<small>신규 메일은 수신 시각, 배차 연결은 처리 시각 기준입니다. 아래 현재 수치는 시간대 선택과 별개입니다.</small>';
 };select.onchange();
}


export default function render(view){return tripHome(view,legacy)}
async function legacy(view){
 let digestAt=0;
 let range=period(),hours=168;
 let tab='alerts',offset=0,seq=0,rows=[],admin=false,sending=false;
 view.innerHTML='<div class="mf-shell"><section class="card card-pad"><h2>메일 특이사항</h2><p>공용 메일에서 배차가 한 건으로 확인되면 비고에 표시합니다. 취소·연기·출고 차단은 자동 안내 문자를 중지합니다. 운송일과 배차 원본은 유지됩니다.</p><div data-bar></div><p role="status"></p><input type="search" class="input" aria-label="현재 페이지 검색" placeholder="현재 페이지에서 브랜드·요약·VIN·도착지 찾기"></section><div data-items></div><div data-pages></div></div>';
 const q=s=>view.querySelector(s),items=q('[data-items]'),status=q('[role=status]'),bar=q('[data-bar]'),pages=q('[data-pages]'),search=q('input[type=search]');
 const filter=()=>{const keys=search.value.toLowerCase().trim().split(/\s+/);[...items.children].forEach((c,i)=>c.hidden=!keys.every(k=>JSON.stringify(rows[i]).toLowerCase().includes(k)||c.textContent.toLowerCase().includes(k)));};
 search.oninput=filter;
 function draw(r,n){
  const card=document.createElement('article');card.className='card card-pad';items.append(card);
  if(!admin){card.innerHTML=badge(teams[r.target])+' '+esc(r.day||'')+' · 승인 '+date(r.approved)+'<p class="mf-text">'+esc(r.summary)+'</p>';return;}
  if(['alerts','holds','auto'].includes(tab)){
   drawRoute(card,r,tab,async (body,el)=>{
    if(sending||n!==seq)return;
    el.disabled=true;sending=true;
    try{
     await api(body);window.dispatchEvent(new Event('mail-attention-refresh'));
     await refresh(body.op==='ack'?'확인 이력을 저장했습니다.':'이 메일의 보류를 해제했습니다.');
    }catch(err){card.querySelector('[role=status]').textContent='처리하지 못했습니다. '+err.message;}
    finally{el.disabled=false;sending=false;}
   });return;
  }
  if(tab==='history'){card.innerHTML=history(r);return;}
  const a=analyze(r);card.innerHTML=cardHtml(r,a,tab);
  if(r.automatic)card.insertAdjacentHTML('afterbegin','<p class="mf-warning">자동 처리 이력에서 차량별 결과를 먼저 확인하세요. 여기서 제외하더라도 활성 보류는 해제되지 않습니다.</p>');
  const get=s=>card.querySelector(s),field=name=>get('[name="'+name+'"]'),team=field('team'),pick=get('[data-pick]'),notice=get('[role=status]');
  let pool=r.options;
  const picked=()=>team?.value==='settlement'?[]:[...card.querySelectorAll('[data-row]:checked:not(:disabled)')].map(box=>pool[+box.dataset.row]);
  function update(){
   if(!team)return;
   if(pick){pick.hidden=team.value==='settlement';get('[data-count]').textContent=picked().length+'건 선택 / '+pool.length+'건 후보';}
   const count=picked().length;
   get('[data-op=share]').textContent=count?'승인 · 배차판 '+count+'건 반영':'승인 · '+teams[team.value]+' 참고용 공유';
  }
  update();card.onchange=update;
  card.onclick=async e=>{
   const el=e.target.closest('button[data-op]');if(!el||sending||!r.id||n!==seq)return;
   const op=el.dataset.op,body={op,id:r.id,version:r.version};
   if(op==='clear'){card.querySelectorAll('[data-row]').forEach(b=>b.checked=false);return update();}
   if(op==='reset'){pool=r.options;get('[data-options]').innerHTML=choices(pool,a.selected);notice.textContent='';return update();}
   if(op==='find'){
    body.findDay=field('findDay').value;body.findVin=field('findVin').value.trim();
    if(!body.findVin&&!body.findDay){notice.textContent='운송일이나 전체 차대번호를 선택하세요.';return;}
   }else if(op==='share'){
    const list=picked(),days=uniq(list.map(x=>x.day));
    body.summary=safeText(field('summary').value);body.target=team.value;body.day=days.length===1?days[0]:days.length?'':field('day').value;
    body.links=list.map(({id,stamp})=>({id,stamp}));
    if(body.summary.length<4){notice.textContent='공유할 요약을 확인하세요.';return;}
    if(tab==='shared'&&r.linked.length&&!confirm('기존 배차판 표시를 선택한 '+list.length+'건으로 교체할까요?'))return;
   }else if(op==='hide'&&tab==='shared'&&!confirm('배차판 표시와 담당자 공유를 중지할까요? 반영 이력은 보존됩니다.'))return;
   sending=true;el.disabled=true;card.ariaBusy='true';
   try{
    const reply=await api(body);if(n!==seq||!card.isConnected)return;
    if(op==='find'){
     const keep=picked().map(o=>o.id),fresh=reply.rows||[];
     pool=[...new Map([...fresh,...pool.filter(o=>keep.includes(o.id))].map(o=>[o.id,o])).values()].slice(0,160);
     get('[data-options]').innerHTML=choices(pool,keep);
     notice.textContent=fresh.length?'검색 결과를 확인해 선택하세요.':'일치하는 배차가 없습니다. 운송일과 전체 번호를 확인하세요.';update();return;
    }
    if(!reply.ok)throw Error('저장 상태를 다시 확인하세요.');
    await refresh(op==='share'?'승인 완료 · 배차판 '+body.links.length+'건 표시 · 반영 이력에 저장했습니다.':'처리했습니다.');
   }catch(err){(notice||status).textContent='처리하지 못했습니다. '+err.message;}
   finally{sending=false;el.disabled=false;card.ariaBusy='false';}
  };
 }
 async function refresh(message=''){
  search.oninput=filter;
  search.placeholder=tab==='report'?'태그·브랜드·VIN·기사·도착지 검색':'현재 페이지에서 브랜드·요약·VIN·도착지 찾기';
  search.setAttribute('aria-label',search.placeholder);
  if(tab==='report'&&hours)range=period(hours);
  const n=++seq;status.textContent='조회 중…';items.replaceChildren();pages.replaceChildren();bar.replaceChildren();
  try{
   const res=await api({op:'list',tab,offset,...(tab==='report'?{since:range.since+':00+09:00',until:range.until+':00+09:00'}:{})});
   if(tab==='report'&&(!res.admin||res.tab!=='report'||!Array.isArray(res.orders)))throw Error('보고서 조회 권한과 서버 버전을 확인하세요.');
   if(n!==seq||!items.isConnected)return;
   tab=res.tab;admin=res.admin;rows=res.rows.slice(0,30);
   if(!rows.length&&offset){offset=Math.max(0,offset-30);return refresh(message);}
   bar.innerHTML=(admin?'<p>'+res.sources.map(s=>sources[s.src]+' · '+date(s.until)+(s.until&&Date.now()-Date.parse(s.until)>25*60000?' (지연)':'')).join('　 /　 ')+'</p>'+(Number.isInteger(res.alerts)?'<p>'+(Number.isInteger(res.schedule)?'<b>일정 변경 '+res.schedule+'대 · 문자 중지 '+res.blocked+'대</b> (어제부터 21일 후까지 연결된 차량)<br>':'')+'미확인 '+res.alerts+'건 · 미해제 보류 요청 '+res.holds+'건 (배차 미연결 포함)</p>':'')+'<small>공용 메일은 차량별 최신 상태를 대조합니다. 변경 알림은 최근 수신·운송분만 표시합니다. 자동 처리 이력과 반영 이력에는 배차에 연결된 건만 남습니다. 개인 메일과 첨부파일은 자동 반영하지 않습니다.</small><div class="mf-line">'+Object.keys(tabs).map(k=>btn(k,tabs[k],tab===k)).join(' '):'<div class="mf-line"><strong>관리자가 승인한 참고사항</strong>')+' '+btn('refresh','새로고침')+'</div>';
   status.textContent=message+' '+(rows.length?'현재 '+(offset+1)+'~'+(offset+rows.length)+'건':(admin?tabs[tab]:'공유')+' 내역이 없습니다.');
   if(tab==='report'){
    bar.insertAdjacentHTML('beforeend','<div class="mr-controls">'+btn('hour','최근 1시간',hours===1)+btn('day','24시간',hours===24)+btn('week','7일',hours===168)+
     '<label>시작 (한국시간)<input type="datetime-local" class="input" data-since value="'+esc(range.since)+'"></label><label>종료 (미포함)<input type="datetime-local" class="input" data-until value="'+esc(range.until)+'"></label>'+btn('apply','기간 조회',!hours)+'</div>');
    status.textContent='메일 수신일과 배차 연결·조치 시각은 다를 수 있습니다. 기록 시각 기준으로 최대 31일까지 조회합니다.';
    showReport(items,res,range,search);return;
   }
   if(admin&&tab==='alerts'&&!offset){
    const panel=document.createElement('section');panel.className='mh-report';bar.prepend(panel);
    panel.textContent='시간별 보고서 조회 중…';
    const load=()=>{digestAt=Date.now();workspaceRpc('mm_mail_hourly_digest',{}).then(d=>{
      if(n===seq&&panel.isConnected)drawHourly(panel,d,res);
     }).catch(()=>{if(n===seq)panel.textContent='정시 보고서를 확인하지 못했습니다. 새로고침으로 다시 확인하세요.';});};
    load();
   }
   rows.forEach(r=>draw(r,n));filter();
   pages.innerHTML=(offset?btn('prev','이전'):'')+(res.rows.length>30?btn('next','다음'):'');
  }catch(err){if(n!==seq||!items.isConnected)return;
   status.textContent='조회하지 못했습니다. '+err.message;
   bar.innerHTML=btn('refresh','다시 조회')+(tab==='report'?btn('hour','최근 1시간')+btn('alerts','변경 알림으로 돌아가기'):'');}
 }
 bar.onclick=pages.onclick=e=>{const op=e.target.closest('button')?.dataset.op;if(!op||sending)return;
  if(op==='apply'){
   const since=q('[data-since]').value,until=q('[data-until]').value;
   const span=Date.parse(until+':00+09:00')-Date.parse(since+':00+09:00');
   if(!(span>0&&span<=31*86400000)){status.textContent='시작과 종료를 확인하세요. 최대 31일까지 조회할 수 있습니다.';return;}
   range={since,until};hours=0;
  }else if(['hour','day','week'].includes(op))hours={hour:1,day:24,week:168}[op];
  else if(Object.hasOwn(tabs,op)){tab=op;offset=0;search.value='';}else if(op==='prev'||op==='next')offset+=op==='prev'?-30:30;
  refresh();};
 await refresh();
 const ticker=setInterval(()=>{
  if(!view.isConnected||!items.isConnected){clearInterval(ticker);return;}
  if(!sending&&!document.hidden&&tab==='alerts'&&!search.value&&!items.contains(document.activeElement)&&!offset&&!bar.contains(document.activeElement)&&(items.childElementCount===0&&Date.now()-digestAt>300000||Math.floor((Date.now()-60000)/3600000)>Math.floor((digestAt-60000)/3600000)))refresh();
 },30000);
}
