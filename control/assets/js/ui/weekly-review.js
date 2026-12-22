import {esc,nf,openModal,confirmBox} from '../core/utils.js';
import {workspaceRpc,workspaceProfile} from '../core/supabase-session.js';
import {openDriverOrderLinks} from './pages/driver-order-links.js';

const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const lastSunday=()=>{const d=new Date(Date.now()+32400000).toISOString().slice(0,10);return shift(d,-new Date(d+'T00:00:00Z').getUTCDay());};
const states={absent:'미조회',queued:'요청 중',running:'수집 중',timeout:'시간 초과',future:'예정',config:'연결 변경',missing:'탭 없음',unstable:'편집 중',header:'열 확인',cell:'셀 확인',error:'수집 오류'};
const price=(b,r)=>b.prices?.[r.oid];
const flag=v=>v?'확정':'미확정';
const label=(b,r)=>price(b,r)?.map(flag).join(' / ')||'—';
const fields={day:'운송일',scheduledDay:'시트 지정일',vin:'차대번호',customer:'거래처',origin:'출발지',dest:'도착지',model:'차종',units:'대수',driver:'기사',truck:'운송차',turn:'회전',status:'상태',n:'원본 행'};
const txt=(r,k)=>r?.[k]??'';
const rowText=r=>[r.d,r.kind,r.result,r.reason,...Object.values(r.p||{}),...Object.values(r.s||{})].join(' ').toLowerCase();
function csv(b,rows){
 const cell=v=>{let s=String(v??'').replace(/[\r\n\t]/g,' ');if(/^\s*[=+@-]/.test(s)||/^0\d/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const matrix=[['공지일','대조','판정','검토 사유','매출 / 매입','앱 연결',...['관제','시트'].flatMap(x=>Object.values(fields).map(y=>x+' '+y))],
  ...rows.map(r=>[b.issue,r.kind,r.result,r.reason,label(b,r),r.app?'연결':'',...[r.p,r.s].flatMap(v=>Object.keys(fields).map(k=>txt(v,k)))])];
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(['\ufeff',matrix.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 a.download='주간_실운송_대조_'+b.issue+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function pair(r,v,other){
 if(!v)return '—';
 const val=k=>v[k]===null||v[k]===undefined||v[k]===''?'–':esc(v[k]);
 const f=k=>other&&txt(v,k)!==txt(other,k)&&r.kind!=='일치'?'<mark>'+val(k)+'</mark>':val(k);
 return [f('day')+(v.scheduledDay&&v.scheduledDay!==v.day?' → '+f('scheduledDay'):'')+' · '+f('status')+' · '+f('vin'),f('driver')+' · '+f('truck')+' · '+f('turn')+'회전',f('origin')+' → '+f('dest'),f('customer')+' · '+f('model')+' · '+f('units')+'대 · '+val('n')+'행'].join('<br>');
}
export function weeklyReport({issue=lastSunday(),period,actual}={}){
 let b,rows=[],page=0,busy=false,poll=0;
 const size=50;
 openModal({title:'주간 실운송 대조 · 마감',size:'xl',sub:'직전 일요일 이월분과 월~토 운송분 · 일요일 15시 기사 앱 공지 기준 (한국 시간)',
 canDismiss:()=>!busy, onClose(){clearTimeout(poll);},
 body:`<div class="row"><button class="btn" data-w="back">이전 주</button><label>공지일 <input class="input" data-w="date" type="date"></label><button class="btn" data-w="next">다음 주</button>
 <button class="btn" data-w="read">최신 대조 조회</button><button class="btn" data-w="archive" hidden>최초 리포트</button><button class="btn btn-primary" data-w="sync" hidden>구글시트 다시 수집</button></div>
 <p role="status" data-w="msg"></p><div data-w="body" hidden>
 <h3 data-w="period"></h3><p data-w="summary"></p><p data-w="guard" role="status"></p>
 <div class="row" data-w="tabs"><button class="btn" data-w="active">집계 대상</button> <button class="btn" data-w="orphans">정상 원본 확인</button> <button class="btn" data-w="waiting">미해결 전체</button> <button class="btn" data-w="off">미반영</button></div><p data-w="days"></p>
 <p data-w="gate"></p><p><button class="btn" data-w="verify">기간 실운송 확인</button> <button class="btn" data-w="link">기사 앱 배차 연결</button>
 <button class="btn btn-primary" data-w="close">주간 운송 마감</button> <button class="btn" data-w="apply">마감 기간으로 적용</button></p>
 <details><summary>처리 순서와 예외 기준</summary><p>기사 미입력·날짜 변경 전 내역은 미반영 목록에서 확인합니다. 실제 운행·정산 근거가 충돌하면 먼저 확인하세요. 최초 리포트는 저장 당시 기준입니다.</p><p>① 원본 수집 후 변경·추가·취소·연기를 검토합니다. 실운송은 인수증이나 기사 회신 등으로 확인하고, 누락된 기사는 배차 연결에서 승인하세요. 시트만 있는 실제 운송은 관제에 등록 후 재조회하세요.</p>
 <p>② 관제 내역이 맞으면 근거를 남기고 반영합니다. 미운송이나 휴무는 관리자가 사유와 함께 제외합니다. 원본과 기존 배차판은 수정하지 않습니다. 새로 읽은 결과가 달라지면 다시 검토합니다.</p>
 <p>③ 일요일 이후 12시간 안에 수집한 자료로 미해결 0건일 때 관리자가 마감합니다. 마감 후 매출·매입 마감에서 같은 기간을 적용해 각각 확정하세요. 별도 공지 승인 후 일요일 15시까지 마감한 내역만 발행합니다.</p></details>
 <div class="row"><select class="select" aria-label="처리 상태" data-w="result"></select><select class="select" aria-label="대조 구분" data-w="kind"></select>
 <input class="input" type="search" data-w="find" placeholder="차대번호·기사·거래처·구간">
 <button class="btn" data-w="export">검색 결과 CSV</button></div>
 <p><button class="btn" data-w="prev">이전</button> <span data-w="count"></span> <button class="btn" data-w="more">다음</button></p>
 <div class="table-wrap" data-w="table"></div></div>`,
 onMount(el,close){
  const get=k=>el.querySelector('[data-w="'+k+'"]');
  const msg=get('msg'),date=get('date');
  date.value=issue;
  const call=(p_action,args={})=>workspaceRpc('mm_week_board',{p_issue:date.value,p_action,...args});
  function draw(){
   const group=get('result').value,cat=get('kind').value,q=get('find').value.trim().toLowerCase();
   rows=b.rows.filter(r=>(!cat||r.kind===cat)&&(!group||group===r.result||
    group==='active'&&!!(r.p||r.s)&&!['미반영','제외'].includes(r.result)||
    group==='normal'&&r.normal||group==='wait'&&!['확정 대상','제외','미반영'].includes(r.result)||group==='noapp'&&r.result!=='미반영'&&r.p&&!r.app||
    group==='pay'&&price(b,r)?.[1]===false||group==='bill'&&price(b,r)?.[0]===false)&&(!q||rowText(r).includes(q)));
   const start=page*size;
   get('count').textContent=nf(rows.length)+'건 · '+(rows.length?page+1:0)+' / '+Math.ceil(rows.length/size)+'페이지';
   get('export').disabled=!rows.length;get('prev').disabled=!page;get('more').disabled=start+size>=rows.length;
   get('table').innerHTML='<table class="table"><thead><tr><th>대조 · 판정</th><th>관제 배차판</th><th>구글시트</th><th>검토'+(b.prices?' · 매출 / 매입':'')+'</th></tr></thead><tbody>'+rows.slice(start,start+size).map((r,i)=>{
    const edit=!['미반영','근거 충돌'].includes(r.result)&&!b.snapshot&&!b.closed&&(b.role==='admin'&&!r.done||b.role!=='settlement'&&r.kind!=='일치'&&r.eligible);
    return '<tr><td><strong>'+esc(r.kind)+'</strong><br>'+esc(r.result)+(r.p?'<br>'+(r.done?'실운송 확인':'')+(r.did?(r.app?' · 앱 연결':' · 앱 미연결'):' · 기사 ID 미연결'):'')+'</td><td>'+pair(r,r.p,r.s)+'</td><td>'+pair(r,r.s,r.p)+'</td><td>'+esc(r.reason||'')+(b.prices?'<br>'+label(b,r):'')+(edit?'<br><button class="btn btn-sm" data-row="'+(start+i)+'">검토</button>':'')+'</td></tr>';
   }).join('')+'</tbody></table>';
  }
  function options(k,first,values){
   const select=get(k),old=select.value;select.replaceChildren(new Option(first,''));
   for(const [v,t] of values)select.add(new Option(t,v));
   if([...select.options].some(x=>x.value===old))select.value=old;
  }
  function display(){
   const active=b.rows.filter(r=>!['미반영','제외'].includes(r.result));
   const n=key=>nf(active.filter(r=>r[key]).length),totals={};
   b.rows.forEach(r=>totals[r.kind]=(totals[r.kind]||0)+1);
   const prices=Object.values(b.prices||{});
   get('period').textContent=shift(b.issue,-7)+' ~ '+shift(b.issue,-1)+' · '+(b.snapshot?'최초 리포트 · 읽기 전용':b.closed?'운송 마감 완료':'검토 중');
   get('summary').textContent='집계 대상 · 관제 '+n('p')+'행 · 시트 '+n('s')+'행 · 일치 '+nf(active.filter(r=>r.kind==='일치').length)+'건 · 실운송 확인 '+n('done')+'건 · 확정 대상 '+nf(b.ready)+'건 · 미해결 '+nf(b.unresolved)+'건'+(b.prices?' · 매출 미확정 '+nf(prices.filter(p=>!p[0]).length)+'건 · 매입 미확정 '+nf(prices.filter(p=>!p[1]).length)+'건':'');
   const v2=b.intact!==undefined;
   get('tabs').hidden=!v2;get('waiting').textContent='미해결 전체 '+nf(b.unresolved)+'건';
   get('guard').textContent=v2?[(b.intact?'저장 자료 행 수 대조 완료':'원본 수량 불일치 · 마감 중지'),'수집 원본 '+nf(b.rows.filter(r=>r.s).length)+'행','기사 입력 정상 원본 '+nf(b.normalCount)+'행','마감 제외 내역은 미반영에서 확인하세요.'].join(' · '):'저장 당시 집계 기준';
   get('orphans').textContent='정상 원본 확인 '+nf(b.unlinked||0)+'건';
   get('off').textContent='미반영 '+nf(b.omitted||0)+'건';
   get('days').textContent=b.days.map(x=>x.day.slice(5)+' '+(x.state==='ok'?nf(x.count)+'행':states[x.state]||'확인 필요')).join('  /  ')+(b.days.some(x=>x.ts)?' · 최근 수집 '+new Date(Math.max(...b.days.filter(x=>x.ts).map(x=>Date.parse(x.ts)))).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'');
   get('archive').hidden=!b.archived;
   get('gate').textContent=b.snapshot?'최초 저장 '+new Date(b.captured).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' · 현재 상태는 최신 대조 조회에서 확인하세요.':[b.closed?'마감 완료':!b.closeEnabled?'첫 마감 승인 대기':!b.fresh?'공지일 당일 원본 재수집 필요':'마감 조건 확인',b.sent?'기사 앱 발행 완료':b.publishEnabled?'일요일 15시 발행 조건 확인':'일괄 공지 승인 대기'].join(' · ');
   get('close').disabled=!!b.closed||!b.ready||!!b.unresolved||!b.fresh||!b.closeEnabled||b.role!=='admin';
   get('sync').hidden=!!b.snapshot||!!b.closed||b.role==='settlement';get('link').hidden=!!b.snapshot||!!b.closed||b.role==='settlement';
   get('apply').hidden=!period||!b.closed;get('verify').hidden=!actual||!!b.closed||!!b.snapshot;
   options('kind','전체 대조',Object.entries(totals).map(([k,n])=>[k,k+' '+nf(n)]));
   options('result','전체 원본 포함',[['active','집계 대상'],...(v2?[['normal','기사 입력 정상 원본'],['정상 원본 확인','정상 원본 확인'],['미반영','미반영']]:[]),['wait','미해결'],['noapp','앱 미연결'],...[...new Set(b.rows.map(r=>r.result))].filter(x=>!v2||!['정상 원본 확인','미반영'].includes(x)).map(x=>[x,x]),...(b.prices?[['bill','매출 미확정'],['pay','매입 미확정']]:[])]);
   get('result').value=v2?'active':'';get('kind').value='';get('find').value='';page=0;draw();get('body').hidden=false;
  }
  async function load(action='read',args={}){
   if(busy)return;
   clearTimeout(poll);busy=true;
   for(const k of ['back','next','date','read','sync','archive'])get(k).disabled=true;
   get('body').hidden=true;msg.textContent='주간 자료 대조 중…';
   try{
    if(!['read','snapshot'].includes(action))await call(action,{p_stamp:b?.stamp,...args});
    b=await call(action==='snapshot'?'snapshot':'read');if(!el.isConnected)return;
    display();
    if(b.days.some(x=>['queued','running'].includes(x.state))){
     msg.textContent='구글시트를 읽고 있습니다. 완료 후 자동으로 갱신됩니다.';
     poll=setTimeout(()=>{if(el.isConnected)load();},12000);
    }else msg.textContent=b.intact===false?'원본 누락 또는 중복 연결 감지 · 재수집 후 확인하세요.':b.days.some(x=>!['ok','missing'].includes(x.state))?'일부 날짜 자료가 없습니다. 수집 상태를 확인하세요.':'일치는 실운송 확인 전 단계입니다. 탭 누락과 차이 항목은 별도로 검토하세요.';
   }catch(e){msg.textContent='처리 결과를 다시 확인하세요 · '+e.message;}
   finally{busy=false;for(const k of ['back','next','date','read','sync','archive'])get(k).disabled=false;}
  }
  function reset(){page=0;draw();}
  get('table').onclick=e=>{
   const btn=e.target.closest('[data-row]');if(!btn||busy)return;
   const r=rows[Number(btn.dataset.row)],stamp=b.stamp;
   openModal({title:'대조 결과 검토',sub:r.kind+' · '+r.d,body:'<p>관제<br>'+pair(r,r.p,r.s)+'</p><p>구글시트<br>'+pair(r,r.s,r.p)+'</p><label>확인 근거 또는 제외 사유<input class="input" maxlength="250" data-basis></label><p data-warn role="alert"></p>',
    foot:(r.eligible?'<button class="btn btn-primary" data-act="include">관제 기준 반영</button>':'')+(b.role==='admin'&&!r.done?'<button class="btn btn-danger" data-act="exclude">주간 마감 제외</button>':'')+(r.action&&r.action!=='reset'?'<button class="btn" data-act="reset">검토 취소</button>':''),
    onMount(box,dismiss){
     box.querySelector('[data-warn]').textContent=r.eligible?'관제의 실제 운송 건을 반영합니다.':'미운송·휴무를 확인한 경우에만 관리자가 제외할 수 있습니다. 실제 운송은 배차와 기사 연결을 먼저 확인하세요.';
     box.querySelectorAll('[data-act]').forEach(x=>x.onclick=async()=>{
      const p_reason=box.querySelector('[data-basis]').value.trim();
      if(p_reason.length<3){box.querySelector('[data-warn]').textContent='근거를 3자 이상 입력하세요.';return;}
      if(!await confirmBox(r.d+' · '+r.kind+' · '+p_reason,{title:x.textContent,ok:'저장'}))return;
      dismiss();load(x.dataset.act,{p_reason,p_ref:r.ref,p_stamp:stamp});
     });
    }});
  };
  for(const [key,val] of [['active','active'],['orphans','정상 원본 확인'],['waiting','wait'],['off','미반영']])get(key).onclick=()=>{
   get('kind').value='';get('find').value='';get('result').value=val;reset();
  };
  for(const k of ['kind','result','find'])get(k).oninput=reset;
  get('prev').onclick=()=>{page--;draw();};get('more').onclick=()=>{page++;draw();};
  get('export').onclick=()=>csv(b,rows);
  get('archive').onclick=()=>load('snapshot');get('read').onclick=()=>load();get('sync').onclick=()=>load('refresh');
  date.onchange=()=>{get('sync').hidden=true;get('archive').hidden=true;load();};
  for(const [k,d] of [['back',-7],['next',7]])get(k).onclick=()=>{date.value=shift(date.value||lastSunday(),d);date.onchange();};
  get('link').onclick=()=>openDriverOrderLinks();
  get('verify').onclick=()=>actual(shift(b.issue,-7),shift(b.issue,-1),removed=>removed?location.reload():load());
  get('apply').onclick=()=>{period(shift(b.issue,-7),shift(b.issue,-1));close();};
  get('close').onclick=async()=>{
   if(await confirmBox(b.issue+' 공지분 '+nf(b.ready)+'건을 확정합니다. 마감한 내역은 수정할 수 없습니다.',{title:'주간 운송 마감',ok:'운송 마감 확정'}))load('close');
  };
  load();
 }});
}

let alertsTimer;
export function weeklyAlerts(nav,actual){
 clearTimeout(alertsTimer);
 const role=workspaceProfile()?.role;
 if(!['admin','settlement'].includes(role))return;
 const slot=document.createElement('div');nav.prepend(slot);
 async function check(){
  if(!slot.isConnected||workspaceProfile()?.role!==role)return;
  try{
   const alerts=await workspaceRpc('mm_week_alerts');
   if(!slot.isConnected)return;
   slot.replaceChildren();
   for(const a of alerts){
    const btn=document.createElement('button');btn.className='btn';btn.type='button';
    btn.textContent=a.issue+' '+[a.missing?'매입 미확정 '+nf(a.missing)+'건':'',a.overdue?'공지 미발행':''].filter(Boolean).join(' · ');
    btn.onclick=()=>weeklyReport({issue:a.issue,actual});slot.append(btn);
   }
  }catch{slot.textContent='주간 마감 알림 조회 지연';}
  if(slot.isConnected)alertsTimer=setTimeout(check,180000);
 }
 check();
}
