import {workspaceProfile,workspaceRpc} from '../../core/supabase-session.js';
import {esc} from '../../core/utils.js';

const stamp=x=>x?new Date(new Date(x).getTime()+32400000).toISOString().slice(5,16).replace('T',' ').replace('-','/'):'기록 없음';
const elapsed=(a,b)=>Math.max(0,Math.round((Date.parse(b)-Date.parse(a))/60000));
const chip=(s,c='')=>'<span class="od-chip '+c+'">'+esc(s)+'</span>';
const link=(url,label)=>'<a class="od-link" href="'+esc(url)+'">'+esc(label)+'</a>';
const button=(key,label,on)=>'<button type="button" data-tab="'+key+'" aria-pressed="'+!!on+'">'+esc(label)+'</button>';
const status={accepted:'접수',delivered:'전달 완료',rejected:'거절',waiting:'발송 대기',unknown:'접수 불명확',uncertain:'접수 불명확',delivery_failed:'전달 실패',sending:'발송 중',failed:'발송 실패',expired:'만료',recipient_changed:'수신처 변경'};
const why={driver:'실기사 확인 필요',phone:'기사 연락처 확인',vehicle:'운송차량 확인',verify:'배정 정보 입력됨 · 발송 이력 없음',failed:'전달 실패 · 수신처 확인',check:'발송 이력 있음 · 수신 결과 확인'};
const sheets={verified:'대조 완료',running:'진행 중',queued:'대기',no_tab:'일자 탭 없음',failed:'대조 실패'};
const advice={
 dispatch:['당일 배차','최근 시도와 성공 시각을 비교하고 필요한 경우 시트에서 다시 대조하세요.','board'],
 tomorrow:['익일 배차','익일 탭과 최근 대조 결과를 확인하세요.','board'],kgm:['KGM 배차','운송일과 해당 일자 시트의 상태를 확인하세요.','kgm'],
 pls:['PLS 출고자료','수집 PC에서 VPN, PLS 로그인과 출고 리포트 화면을 확인하세요.','board'],
 sona:['SONA 출고자료','미출고 차량 조회에서 원본 시각과 수신 시각을 대조하세요.','board'],
 sona_sheet:['SONA 시트','출고 시트의 수정 시각과 접근 권한을 확인하세요.','board'],
 ph:['PH선광 시트','미출고 차량 조회에서 PH선광 원본 갱신 여부를 확인하세요.','board'],
 exec:['경영 실적','최근 집계 기준 시각과 원장 반영 상태를 확인하세요.','executive'],
 notice_hold:['배정 문자 최종 보류','21시 마감 시점의 경고입니다. 배송일별 현황에서 현재 미발송 여부를 확인하세요.','notice-monitor'],
 receipt:['전시장 문자','발송 내역에서 전달 결과를 먼저 확인하세요.','notice-monitor'],
 sensor:['자동화 점검','감시 작업의 마지막 실행과 관리자 도구의 서버 상태를 확인하세요.','admin']
};
const titles={board:'배차판',kgm:'KGM 배차',executive:'경영진 대시보드','mail-flags':'메일 특이사항','notice-monitor':'배정 문자 현황',admin:'관리자 도구',settings:'설정·연동'};
function info(r){
 if(advice[r.code])return advice[r.code];
 const mail=['mail_c','mail_p','digest','zmail'].includes(r.code);
 const msg=['notice','receipt'].includes(r.code);
 return [r.summary.replace(/ 예약 실행 확인$| 지연$| 오류$/,''),mail?'최근 메일 수집 시각과 연결 상태를 확인하세요.':msg?'발송 내역과 고객 수신 결과를 확인하세요.':r.code.startsWith('job.')?'예약 실행 기록과 업무별 자료 반영 시각을 확인하세요.':'해당 업무의 최근 처리 내역을 확인하세요.',mail?'mail-flags':msg?'notice-monitor':'admin'];
}
function line(a,b,c,d=''){return '<div class="od-line"><div><strong>'+esc(a)+'</strong><small>'+esc(b)+'</small></div><div>'+c+'</div>'+d+'</div>'}
function highlight(d){
 const detail=(d.deliveries||[]).map(v=>{
 const url='#/notice-monitor?day='+v.day+'&source='+encodeURIComponent(v.src)+'&brand='+encodeURIComponent(v.brand);
 return '<section class="od-box"><div class="od-flex"><h3>'+esc(v.brand)+' · '+esc(v.day)+' 배송</h3>'+link(url,'배송일별 문자 확인')+'</div>'+
 '<p>21시 기록　'+esc(({held:'보류',done:'처리 완료',error:'오류'})[v.state]||'확인 필요')+(v.unassigned!=null?' · 당시 미배정 '+Number(v.unassigned)+'대':'')+'</p>'+
 (v.total?'<p><b>현재 대조 '+v.total+'대 중 '+v.delivered+'대 전달 완료</b> ('+v.messages+'통)　'+chip('결과 확인 '+v.missing.length+'대',v.missing.length?'warn':'ok')+'</p>'+
 v.missing.map(x=>line('VIN 끝 '+(x.tail||'미확인'),x.area||'도착지 확인',chip(why[x.reason]||'확인 필요','warn'),link('#/board?date='+v.day+'&from='+v.day+'&q='+encodeURIComponent(x.tail||''),'배차 확인'))).join('')+
 '<small>현재 원장 기준 대조 후보입니다. 취소·회송 여부와 발송 이력을 먼저 확인하세요.</small>':'<p>차량별 대조 자료가 없습니다. 배송일별 화면에서 확인하세요.</p>')+'</section>';
 }).join('');
 return detail;
}
function table(d,tab,term){
 const items=d.items||[], names=Object.fromEntries(items.map(r=>[r.code,info(r)[0]]));
 const filter=(a,b)=>term.toLowerCase().trim().split(/\s+/).every(k=>(a+' '+b).toLowerCase().includes(k));
 const row=(a,b,c,e)=>filter(a,b+' '+c.replace(/<[^>]*>/g,''))?line(a,b,c,e):'';
 if(tab==='log')return (d.events||[]).filter(e=>e.event!=='resolved'||!(d.events||[]).some(a=>a.code===e.code&&a.recovered===e.at)).map(e=>{
 const fixed=e.event==='resolved'||e.recovered;
 return row(names[e.code]||e.code,e.event==='gap'?stamp(e.at)+' 점검 재개':e.event==='resolved'?stamp(e.at)+' 정상 확인':stamp(e.at)+' 발생'+(fixed?' → '+stamp(e.recovered)+' 정상 확인':''),
 chip(e.event==='gap'?'점검 공백':fixed?'정상 확인'+(e.recovered?' · '+elapsed(e.at,e.recovered)+'분':''):'미해결',fixed?'ok':'warn'));
 }).join('');
 if(tab==='sms')return [...(d.sms||[]).map(x=>({...x,label:x.labels.join(' · '),channel:'장애 감시'})),...(d.notifications||[]).map(x=>({...x,label:x.brand+' 배정 알림 · '+x.day+' 배송',channel:'담당자 알림'}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).map(x=>row(x.label,stamp(x.at)+' · '+x.channel,chip(status[x.state]||'결과 확인',x.state==='delivered'?'ok':x.state==='accepted'?'':'warn'))).join('');
 if(tab==='sync')return (d.sheet||[]).map(s=>row(s.day+' · '+stamp(s.started).slice(-5)+' 시도',(s.reviewed!=null?'대조 '+s.reviewed+'건 · 추가 '+s.inserted+'건 · 변경 '+s.updated+'건':'최근 성공 '+stamp(s.ok)),chip(sheets[s.status]||'상태 확인',s.status==='verified'?'ok':'warn'))).join('');
 return items.map(r=>{
  const [name,action,to]=info(r),f=(d.feeds||[]).find(x=>x.code===r.code);
  const sheet=r.code==='dispatch'||r.code==='tomorrow'?(d.sheet||[]).find(x=>(x.day===d.today)===(r.code==='dispatch')):null;
  const stale=!r.checked||elapsed(r.checked,d.at)>12;
  const priority=r.opened?0:r.bad?1:stale?3:2;
  const detail='점검 '+stamp(r.checked)+(f?.source_time?' · 원본 '+stamp(f.source_time):'')+(f?.received?' · 반영 '+stamp(f.received):'')+(sheet?' · 대조 성공 '+stamp(sheet.ok):'');
  const label=r.opened?(r.good?'복구 확인 중':stale?'지난 경고 · 재확인':'미해결'):stale?'최근 점검 없음':r.bad?'이상 감지':'정상';
  return {priority,name,html:row(name,detail+(priority<2?'  /  '+action:''),chip(label,priority<2?'warn':priority===2?'ok':''),priority<2?link('#/'+to,titles[to]):'')};
 }).sort((a,b)=>a.priority-b.priority||a.name.localeCompare(b.name,'ko')).map(x=>x.html).join('');
}
// Open incidents for the dispatch desk, using the same names and links as this page.
export function openFeeds(d){
 if(!Array.isArray(d?.items)||!d.monitor)throw Error('수집 상태 확인 필요');
 return {stale:!d.monitor.scan||elapsed(d.monitor.scan,d.at)>12||!!d.monitor.error,
  // Newest first. Alerts that are no longer being checked go last, as on this page.
  open:d.items.filter(r=>r.opened).map(r=>{
   const [name,tip,to]=info(r),old=!r.checked||elapsed(r.checked,d.at)>12;
   return {name,tip,old,opened:Date.parse(r.opened),href:'#/'+to,page:titles[to],state:r.good?'복구 확인 중':old?'지난 경고 · '+stamp(r.opened)+' 발생':stamp(r.opened)+' 발생'};
  }).sort((a,b)=>a.old-b.old||b.opened-a.opened)};
}
export const readOpenFeeds=async()=>openFeeds(await workspaceRpc('mm_ops_dashboard',{}, {timeoutMs:12000}));
export default async function render(view){
 if(workspaceProfile()?.role!=='admin'){view.textContent='관리자 계정으로 확인하세요.';return}
 const host=document.createElement('div');host.className='od-root';view.replaceChildren(host);
 host.innerHTML='<div class="od-flex"><div><h2>자동화 운영 현황</h2><small data-stamp>운영 상태 확인 중…</small></div><button type="button" data-refresh>새로고침</button></div><div role="status"></div><div data-summary></div><section class="od-box" data-panel hidden><div class="od-flex"><div data-tabs></div><input class="input" type="search" aria-label="목록 검색" placeholder="업무명·상태 검색"></div><p data-note></p><div data-results></div></section>';
 const q=s=>host.querySelector(s),search=q('input'),refresh=q('[data-refresh]'),notice=q('[role=status]');
 let tab='list',data,busy=false;
 const tabs={list:'전체 점검',sync:'배차 대조',log:'장애·복구 이력',sms:'문자 발송 이력'};
 const notes={list:'최근 점검 없음은 예약 시간 외이거나 12분 이상 점검 기록이 없는 경우입니다.',sync:'오늘·내일 운송분별 최근 3회 시도입니다. 예약 실행과 실제 대조 성공을 구분합니다.',log:'최근 7일 · 두 번 연속 정상으로 확인된 시각까지의 경과 시간입니다.',sms:'최근 7일 · 장애 문자와 담당자 업무 알림을 함께 표시합니다. 접수는 수신 결과가 확정되기 전 단계입니다.'};
 function list(){
  q('[data-results]').innerHTML=table(data,tab,search.value)||'<p>조건에 맞는 기록이 없습니다.</p>';
 }
 function draw(){
  const d=data,m=d.monitor,unresolved=d.items.filter(r=>r.opened),watch=d.items.filter(r=>r.bad&&!r.opened);
  const metrics=[['미해결',unresolved.length,'list'],['이상 감지',watch.length,'list'],['7일 복구 확인',(d.events||[]).filter(x=>x.event==='resolved').length,'log'],['7일 장애 문자 기록',(d.sms||[]).length,'sms']];
  q('[data-stamp]').textContent='마지막 점검 '+stamp(m.scan)+' · 조회 '+stamp(d.at)+' (한국시간) · 1분마다 화면 갱신';
  q('[data-summary]').innerHTML=(!m.scan||elapsed(m.scan,d.at)>12||m.error?'<p class="od-alert">감시 지연 또는 오류가 있습니다. 최근 기록을 확인하세요.</p>':'')+
   '<div class="od-stats">'+metrics.map(([title,count,key],i)=>'<button type="button" data-tab="'+key+'" class="'+(i<2&&count?'od-hot':'')+'">'+title+'<b>'+count+'건</b></button>').join('')+'</div>'+
   '<section class="od-box"><div class="od-flex"><h3>우선 확인</h3>'+chip('장애 문자 '+(!m.enabled?'꺼짐':m.daytime?'주간만':'켜짐'))+'</div>'+
   ([...unresolved,...watch].map(r=>{const [name,tip,to]=info(r);return line(name,tip,chip(r.opened?stamp(r.opened)+' 발생':'1차 감지','warn'),link('#/'+to,titles[to]));}).join('')||'<p>열려 있는 경고가 없습니다.</p>')+'</section>'+highlight(d);
  q('[data-panel]').hidden=false;
  q('[data-tabs]').innerHTML=Object.entries(tabs).map(([key,title])=>button(key,title+(key==='list'?' '+d.items.length:''),tab===key)).join('');
  q('[data-note]').textContent=notes[tab];list();
 }
 async function load(){
  if(busy||!host.isConnected)return;
  busy=true;refresh.disabled=true;refresh.textContent='조회 중…';
  try{
   const next=await workspaceRpc('mm_ops_dashboard',{}, {timeoutMs:12000});
   if(!host.isConnected)return;
   if(!Array.isArray(next?.items)||!next.monitor)throw Error();
   data=next;notice.textContent='';draw();
  }catch(e){
   if([401,403].includes(Number(e?.status))||workspaceProfile()?.role!=='admin'||/권한|로그인|인증/.test(e?.message||'')){
    data=null;q('[data-summary]').replaceChildren();q('[data-panel]').hidden=true;q('[data-results]').replaceChildren();q('[data-stamp]').textContent='관리자 인증을 확인하세요.';
   }
   notice.textContent=data?'갱신 지연 · 마지막으로 조회한 자료입니다. 다시 조회하세요.':'현황을 확인하지 못했습니다. 로그인 상태를 확인하고 다시 조회하세요.';
  }finally{refresh.disabled=false;refresh.textContent='새로고침';busy=false}
 }
 refresh.onclick=load;search.oninput=()=>{if(data)list()};
 host.addEventListener('click',e=>{
  const b=e.target.closest('[data-tab]');if(!b||!data)return;
  const move=!!b.closest('.od-stats');
  tab=b.dataset.tab;search.value='';draw();
  if(move)q('[data-panel]').scrollIntoView({block:'start'});
 });
 await load();
 if(!host.isConnected)return;
 const timer=setInterval(()=>{
  if(!host.isConnected){clearInterval(timer);return}
  if(!document.hidden)load();
 },60000);
}