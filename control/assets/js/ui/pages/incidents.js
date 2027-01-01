import {maskPhone} from '../../core/contact-privacy.js';
import {safeIncidentImage} from "../../core/incident-image.js";
import {mailInbox} from '../mail-claims.js';
import {matchMany} from '../../core/multi-search.js';
import {picker,bindIncidentLinks} from '../incident-links.js';
import {ensureWorkspaceStores,confirmSupabaseSaved,incidentReportSaved,incidentReportPending} from '../../core/supabase-cloud.js';
import {supabaseMode,workspaceProfile,workspaceSession} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {buildIncidentReport,incidentReportFilename} from '../../core/incident-report.js';
import {INCIDENT_TYPES,incidentTypeLabel,canRegisterDamage,mayCorrectHistory,setIncidentReview} from '../../core/data.js';
import {accidentGrades,gradeLabel,suggestGrade,reviewPoints,reviewableIncident,isMailClaim,confirmedAccident} from '../../core/system-use.js';
import {
  $, esc, icon, nf, num, str, todayStr, shortDate, uid, openModal, openDrawer, confirmBox, toast,
  exportXlsx, debounce, monthStr, timeAgo, dateLabel,
} from '../../core/utils.js';
import { state, saveIncident, deleteIncident, setIncidentStatus } from '../../core/data.js';
import {directoryDrivers,primaryDriverId} from '../../core/driver-directory.js';
import { savePhoto, photosFor, deletePhoto } from '../../core/photos.js';
import { pageHead, searchInput, kpi, banner, field, sectionHead } from '../components.js';
import { optionList } from '../../core/utils.js';

const TYPES = INCIDENT_TYPES;
const typeTone=t=>({사고:'red','클레임':'blue','원인 불명 데미지':'amber','지연':'amber','미출고':'red'})[t]||'purple';
const typeHelp={
  '사고':'사고 경위가 확인된 경우입니다. 관리자 귀책 확정 전에는 감점되지 않습니다.',
  '클레임':'배송 지연이나 응대 불만 등 단순 민원입니다. 메일 대조로 등록된 건은 관리자 귀책·증빙 확인 후 감점을 확정할 수 있습니다.',
  '원인 불명 데미지':'손상은 확인됐지만 원인이나 발생 시점이 불명확합니다. 기사 연결은 운송 확인용이며 감점이나 배차 추천에 반영하지 않습니다.'
};
function typeField(value,attributes){
  return `<label class="field"><span>유형</span><select class="select" data-kind ${attributes}>${TYPES.map(t=>`<option value="${t}" ${value===t?'selected':''}>${incidentTypeLabel(t)}</option>`).join('')}</select><span class="small muted" data-kind-help aria-live="polite">${typeHelp[value]||''}</span></label>`;
}
function bindTypeHint(el){
  const select=el.querySelector('[data-kind]');
  select.addEventListener('change',()=>{el.querySelector('[data-kind-help]').textContent=typeHelp[select.value]||'';});
}
const STATUS = { history: ['과거 이력', 'gray'], open: ['접수', 'red'], processing: ['처리중', 'amber'], closed: ['완료', 'green'] };
const SEV = { 상: 'red', 중: 'amber', 하: 'gray' };

const reportFields=[
  ['time','발생 시각','time',''],['place','사고 장소','text','도로명, 진행 방향, 인근 시설'],
  ['otherVehicle','상대 차량','text','차종 및 번호, 확인된 경우만 입력'],
  ['injury','인명피해','text','피해 여부, 인원, 치료 상황'],
  ['damaged','피해 차량','area','차종과 차대번호를 한 줄에 한 대씩 입력'],
  ['property','물적피해','area','운송차량, 상품차량, 시설물별 피해 부위와 정도'],
  ['cause','사고 원인','area','확인된 사실만 입력'],
  ['compensation','피해 보상','area','보험 접수 및 보상 진행 상황'],
  ['notes','기타','area','추가 확인 사항 또는 특이사항']
];
function reportInputs(item){
  return reportFields.map(([key,label,type,hint])=>{
    const value=esc(item.report?.[key]||'');
    const attrs='aria-label="'+label+'" data-report-key="'+key+'" placeholder="'+hint+'"';
    return field(label,type==='area'?'<textarea class="textarea" rows="2" '+attrs+'>'+value+'</textarea>':
      '<input class="input" type="'+type+'" '+attrs+' value="'+value+'">',{full:key==='notes'});
  }).join('');
}
const historyReport=i=>i.status==='history'&&i.report?.historySource&&!i.report.historySource.originalDescription
  ? {...i.report,property:i.description,compensation:i.request}
  : i.report;
function gradeBadge(i){
  const g=accidentGrades[i.accidentGrade-1];
  if(!g)return i.gradePending?'<span class="badge amber">등급 확인 필요</span>':'<span class="tiny muted">등급 미정</span>';
  return `<span class="badge ${['red','red','amber','blue','gray'][i.accidentGrade-1]}" title="${esc(g[1])}">${i.accidentGrade}등급 · ${g[0]}</span>${i.gradePending?'<div class="tiny strong">예상 · 확인 필요</div>':''}`;
}
function gradeField(){
  return `<section class="full incident-grade">
    <div class="row"><strong>사고 등급</strong> <button type="button" class="btn btn-ghost btn-sm" data-suggest>내용으로 다시 판단</button></div>
    <div role="group" aria-label="사고 등급 선택" class="incident-options">${accidentGrades.map(([title,note],k)=>
      `<button type="button" data-grade="${k+1}" aria-pressed="false"><b>${k+1} · ${title}</b><small>${note}</small></button>`).join('')}</div>
    <div data-grade-help aria-live="polite"></div>
  </section>`;
}
function bindGrades(el,d){
  const q=s=>el.querySelector(s),type=q('#i-type'),buttons=[...el.querySelectorAll('[data-grade]')];
  const suggest=()=>suggestGrade(type.value,q('#i-desc').value,q('#i-req').value,['property','compensation','notes'].map(k=>q('[data-report-key="'+k+'"]').value).join(' '));
  let value=d.accidentGrade!=null?{accidentGrade:d.accidentGrade,gradeBasis:d.gradeBasis||'',gradePending:!!d.gradePending}:suggest();
  let auto=d.accidentGrade==null;
  function draw(){
    const claim=['클레임','원인 불명 데미지'].includes(type.value);
    const relevant=claim||type.value==='사고';
    q('.incident-grade').hidden=!relevant;
    for(const b of buttons){
      b.setAttribute('aria-pressed',String(Number(b.dataset.grade)===value.accidentGrade));
      b.disabled=claim&&b.dataset.grade!=='5';
    }
    q('[data-grade-help]').textContent=(value.accidentGrade?gradeLabel(value):'확인 필요')+' · '+
      (value.gradeBasis||'내용을 입력하거나 등급을 선택하세요.')+
      (value.gradePending?' 등급을 눌러 확인 후 저장하세요.':'');
  }
  function reset(){auto=true;value=suggest();draw();}
  for(const b of buttons)b.onclick=()=>{
    auto=false;value={accidentGrade:Number(b.dataset.grade),gradePending:false,gradeBasis:'담당자 선택'};draw();
  };
  q('[data-suggest]').onclick=reset;
  type.addEventListener('change',reset);
  for(const field of el.querySelectorAll('#i-desc,#i-req,[data-report-key="property"],[data-report-key="compensation"],[data-report-key="notes"]'))field.addEventListener('input',()=>{if(auto||value.gradePending)reset();});
  draw();
  return ()=>auto?suggest():value;
}
function historyContext(d){
 const h=d.report?.historySource||{};
 return `<section class="full card card-pad">
   <b>과거 이력 · 최초 대조 기록</b>
   <p>${esc(h.reference||'')}</p><p class="small">${esc(h.match||'')}</p>
   <details><summary>이관 당시 사고 내용과 조치</summary><p>${esc(h.originalDescription??d.report?.property??'')}</p><p>${esc(h.originalRequest??d.report?.compensation??'')}</p></details>
   <div class="small muted">발생일과 VIN은 고정됩니다. 기사 명부의 현재 차량은 자동으로 적용하지 않습니다. 진행 중·감점·정산 제외</div>
 </section>`;
}

function incidentDriver(d,drivers){
  if(d.status==='history'&&!d.driverId)return null;
  if(d.driverId)return drivers.find(x=>x.id===primaryDriverId(d.driverId));
  const matches=drivers.filter(x=>x.name===d.driverName);
  return matches.length===1?matches[0]:null;
}
const isAdmin=()=>workspaceProfile()?.role==='admin';
const points=i=>reviewPoints(i,state.settings.eval.penalties.incident);
const scoreLabel=i=>i.status==='history'?'이력 전용 · 감점 제외':!reviewableIncident(i)?'':!i.severity?'심각도 입력 필요':confirmedAccident(i)?'감점 확정 · '+points(i)+'점':i.driverId?'감점 미확정':'기사 확인 필요';
function reviewPanel(i,driver){
  if(i.status==='history'){
    const h=i.report?.historySource||{};
    const folder=/^[\w-]{15,128}$/.test(h.folder||'') ? h.folder : '';
    return `<div class="card card-pad"><h3>과거 이력 · ${i.driverId?'기사 연결':'기사 확인 필요'}</h3>
      <b>최초 대조 기록</b><p>${esc(h.reference||'')}</p><p>${esc(h.match||'')}</p>
      <p class="small muted">진행 중 집계와 감점에서 제외됩니다. 처리 메모의 금액은 정산에 반영되지 않습니다.</p>
      ${folder?`<a class="btn btn-ghost" href="https://drive.google.com/drive/folders/${folder}" target="_blank" rel="noopener noreferrer">${h.shared?'공용 사진 폴더 · 차대번호 확인':'원본 사진 폴더 열기'}</a>`:''}</div>`;
  }
  if(!reviewableIncident(i))return '';
  const done=confirmedAccident(i);
  const action=done?'감점 확정 해제':'감점 검토';
  return `<div class="card card-pad">${isMailClaim(i)?'<p>회사 메일 연동 · 자동 접수 건은 수정에서 심각도와 내용을 입력한 후 평가합니다.</p>':''}<h3>기사 평가 · ${scoreLabel(i)}</h3>
    <p class="small">${done?'확인 근거 '+esc(i.incidentReview.reason)+' · '+esc(dateLabel(i.incidentReview.at.slice(0,10))):'관리자가 기사 귀책과 자료를 확인해 확정한 경우만 평가에 반영됩니다.'}</p>
    ${isAdmin()&&(done||driver&&i.driverId&&i.description&&i.severity)?`<button type="button" class="btn btn-ghost" data-review>${action}</button>`:''}
    ${!done&&!i.driverId?'<p>수정에서 등록 기사를 선택하세요.</p>':''}</div>`;
}
function reviewDialog(i,after){
  if(!isAdmin())return;
  const done=confirmedAccident(i);
  let busy=false;
  openModal({title:done?'감점 확정 해제':'기사 귀책 및 근거 자료 확인',canDismiss:()=>!busy,
    sub:[i.date,i.driverName,i.vehicleNo,'심각도 '+i.severity].filter(Boolean).join(' · '),
    body:`<p>${esc(i.description)}</p>${done?'<p>이 기록을 감점에서 제외하고 내용을 수정할 수 있도록 합니다. 사고 이력과 보고서는 유지됩니다.</p>':`<p>확정 시 ${points(i)}점 감점 · 평가 기간 최대 20점</p>
    <p><label><input type="checkbox" data-fault> 해당 기사에게 귀책이 있음을 확인했습니다.</label></p>
    <p><label><input type="checkbox" data-proof> 원문·사진 등 관련 증빙을 직접 검토했습니다.</label></p>
    <label>확인 근거<textarea class="textarea" data-reason maxlength="500" placeholder="검토한 자료와 판단 근거를 입력하세요."></textarea></label>`}<p role="alert"></p>`,
    foot:`<button class="btn" data-close>취소</button><button class="btn btn-primary" data-confirm-review>${done?'확정 해제':'평가 감점 확정'}</button>`,
    onMount(el,close){
      const q=s=>el.querySelector(s);
      q('[data-confirm-review]').onclick=async()=>{
        if(busy)return;
        const review=done?null:{fault:q('[data-fault]').checked,evidence:q('[data-proof]').checked,reason:q('[data-reason]').value.trim()};
        if(review&&(!review.fault||!review.evidence||!review.reason)){q('[role=alert]').textContent='귀책과 증빙을 모두 확인하고 근거를 남기세요.';return;}
        busy=true;q('[data-confirm-review]').disabled=true;
        try{
          await confirmSupabaseSaved();await setIncidentReview(i,review);await confirmSupabaseSaved();
          close();after();toast(done?'감점 확정을 해제했습니다.':'기사 평가에 감점을 반영했습니다.','success');
        }catch(e){q('[role=alert]').textContent=e.message;}
        finally{busy=false;q('[data-confirm-review]').disabled=false;}
      };
    }});
}
const canTeslaDoc=()=>!supabaseMode()||mayCorrectHistory();
const teslaButton=(label='테슬라 Word')=>canTeslaDoc()?'<button type="button" class="btn btn-sm" data-tesla-doc>'+label+'</button>':'';
async function exportTesla(item,button){
  if(!canTeslaDoc()||button.disabled)return;
  const prev=button.textContent;
  button.disabled=true;button.textContent='자료 확인 중…';
  try{
    if(supabaseMode()){
      await confirmSupabaseSaved();
      if(isAdmin()&&item.photos?.some(id=>!id.startsWith('ev1:')))await ensureWorkspaceStores(['photos']);
    }
    const {reviewTeslaDoc}=await import('../tesla-incident-form.js');
    const photos=await photosFor(item.photos||[]);
    reviewTeslaDoc({...item,report:historyReport(item)},photos,canTeslaDoc);
  }catch(e){toast(e.message,'error');}
  finally{button.disabled=false;button.textContent=prev;}
}
async function exportReport(item,button){
  if(button.disabled)return;
  const cloud=supabaseMode(),nonce=workspaceSession()?.nonce,user=workspaceProfile()?.id,access=workspaceProfile()?.accessRevision;
  const allowed=()=>cloud===supabaseMode()&&(!cloud||(nonce&&nonce===workspaceSession()?.nonce&&
    workspaceSession().deadline>Date.now()&&access===workspaceProfile()?.accessRevision&&
    user&&user===workspaceProfile()?.id&&canOpenPage(workspaceProfile()?.role,'incidents')));
  let url,timer;
  function release(){
    clearTimeout(timer);
    window.removeEventListener('pagehide',close);
    button.disabled=false;
    if(url){
      const old=url;
      url=null;
      setTimeout(()=>URL.revokeObjectURL(old),3000);
    }
  }
  const {el,close}=openModal({
    title:'사고보고서 PPTX',
    body:'<p data-progress role="status"></p><p class="small muted" data-help></p>',
    foot:'<button class="btn" data-close>닫기</button><span data-actions></span>',
    onClose:release
  });
  button.disabled=true;
  window.addEventListener('pagehide',close);
  const status=el.querySelector('[data-progress]'),help=el.querySelector('[data-help]'),actions=el.querySelector('[data-actions]');
  function active(){
    if(!el.isConnected){release();return false;}
    if(allowed())return true;
    close();toast('로그인 또는 권한이 변경됐습니다. 사고 목록에서 다시 확인하세요.','error');
    return false;
  }
  async function prepare(draft=false){
    if(!active())return;
    actions.replaceChildren();
    help.textContent='창을 닫으면 다운로드를 취소합니다.';
    const step=text=>{status.textContent=text;};
    step('서버 저장 확인');
    try{
      if(cloud){
        if(draft){
          if(!await incidentReportPending(item))throw Error('저장 상태가 변경됐습니다. 사고 목록에서 다시 확인하세요.');
        }else if(!incidentReportSaved(item)){
          await confirmSupabaseSaved();
          if(!incidentReportSaved(item))throw Error('사고 내용이 변경됐습니다. 목록에서 최신 내용을 확인하세요.');
        }
        if(!active())return;
        if(isAdmin()&&item.photos?.some(id=>!id.startsWith('ev1:'))){
          step('기존 첨부 사진 조회');
          await ensureWorkspaceStores(['photos']);
        }
      }
      if(!active())return;
      step('사고보고서 양식 작성');
      const blob=await buildIncidentReport({...item,report:historyReport(item)},undefined,step,{draft});
      if(!active())return;
      step('다운로드 준비');
      const link=document.createElement('a');
      link.download=(draft?'서버미저장_임시본_':'')+incidentReportFilename(item);
      link.className='btn btn-primary';
      link.textContent=draft?'임시본 PPTX 저장':'PPTX 직접 저장';
      link.href=url=URL.createObjectURL(blob);
      link.onclick=e=>{if(!active()||!url)e.preventDefault();};
      actions.append(link);
      timer=setTimeout(close,5*60*1000);
      step(draft?'서버 저장이 확인되지 않은 임시본입니다. 제출 전 원장 저장을 확인하세요.':
        '파일이 준비됐습니다. 다운로드가 시작되지 않으면 아래에서 직접 저장하세요.');
      help.textContent=draft?'창을 닫은 뒤 저장 상태에서 작업 백업과 저장 다시 확인을 진행하세요.':
        '직접 저장은 5분 동안 가능합니다. 제출 전 내용과 사진을 확인하세요.';
      if(!draft)link.click();
    }catch(err){
      if(!active())return;
      if(url){step('자동 다운로드가 차단됐습니다. 아래에서 직접 저장하세요.');return;}
      const pending=!draft&&cloud&&await incidentReportPending(item).catch(()=>false);
      if(!active())return;
      step(pending?'원장 저장 충돌 · 새로 등록하지 마세요.':'보고서 다운로드 실패 · '+status.textContent);
      help.textContent=err.message||'연결을 확인하고 다시 시도하세요.';
      if(pending){
        const proof=document.createElement('button');
        proof.className='btn';proof.textContent='미저장 임시본 만들기';
        proof.onclick=()=>prepare(true);
        actions.append(proof);
      }
      const retry=document.createElement('button');
      retry.className='btn btn-primary';retry.textContent='다시 시도';
      retry.onclick=()=>prepare();
      actions.append(retry);
    }
  }
  await prepare();
}

export default function renderIncidents(view) {
  const ui = { grade:'',q: '', type: '', status: '', page: 1 };
  const thisMonth = monthStr(state.workdate || todayStr());
  const history = state.incidents.filter(i=>i.status==='history');
  const current = state.incidents.filter(i=>i.status!=='history');
  const open = current.filter(i=>i.status!=='closed');
  const monthList = current.filter((i) => String(i.date).startsWith(thisMonth));
  const cost = current.reduce((s, i) => s + (num(i.cost) || 0), 0);
  const byDriver = new Map();
  for (const i of current) {
    const key=i.driverId?primaryDriverId(i.driverId):i.driverName;
    if(key&&i.type!=='원인 불명 데미지')byDriver.set(key,(byDriver.get(key)||0)+1);
  }
  const repeat = [...byDriver.entries()].filter(([, n]) => n >= 2).length;

  view.innerHTML = `
    ${pageHead('사고 · 클레임', '사고 접수부터 보고서 작성, 조치, 기사 평가까지 같은 기록으로 관리합니다.', `
      <button class="btn btn-ghost" id="btn-export">${icon('download')} 내보내기</button>
      <button type="button" class="btn btn-primary" id="mail-claims" hidden>이메일 컴플레인</button>
      <button class="btn btn-ghost" id="btn-add">${icon('plus')} 이슈 등록</button>
      <button class="btn btn-primary" id="btn-report">사고보고서 작성</button>`)}
    <div class="grid grid-4 layout-margin-bottom-14px-42a6ce">
      ${kpi({ label: '진행 중', value: nf(open.length), unit: '건', iconName: 'alert', tone: open.length ? 'warn' : 'good', foot: `접수 ${state.incidents.filter((i) => i.status === 'open').length} · 처리중 ${state.incidents.filter((i) => i.status === 'processing').length}` })}
      ${kpi({ label: '이번 달', value: nf(monthList.length), unit: '건', iconName: 'calendar', foot: `${thisMonth.replace('-', '년 ')}월` })}
      ${kpi({ label: '누적 비용', value: nf(Math.round(cost / 10000)), unit: '만원', iconName: 'chart', foot: `전체 ${state.incidents.length}건` })}
      ${kpi({ label: '반복 이슈 기사', value: nf(repeat), unit: '명', iconName: 'users', tone: repeat ? 'warn' : '', foot: '2건 이상' })}
    </div>
    <div class="toolbar layout-margin-bottom-12px-b56987">
      ${searchInput('f-q', '기사·차량·내용 검색')}
      <select class="select select-sm" id="f-type"><option value="">전체 유형</option>${TYPES.map((t) => `<option value="${t}">${incidentTypeLabel(t)}</option>`).join('')}</select>
      <select class="select select-sm" aria-label="사고 등급 조회" id="f-grade"><option value="">전체 등급</option><option value="pending">확인 필요</option>${accidentGrades.map(([name],i)=>`<option value="${i+1}">${i+1}등급 · ${name}</option>`).join('')}</select>
      <select class="select select-sm" id="f-status"><option value="">전체 상태</option><option value="unlinked">과거 이력 · 기사 확인</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      <div data-ui-layout="layout-flex-1-83725d"></div>
      <button type="button" class="btn btn-ghost btn-sm" data-history="history">과거 이력 ${nf(history.length)}건</button>
      <button type="button" class="btn btn-ghost btn-sm" data-history="unlinked">기사 확인 ${nf(history.filter(i=>!i.driverId).length)}건</button>
      <span class="small muted" id="cnt"></span>
    </div>
    <div class="toolbar" data-incident-types aria-label="유형별 조회"></div>
    <p class="small muted">‘기사 확인’에서 미연결 이력을 찾고, ‘기사 연결·수정’에서 기사와 유형을 정리하세요. 과거 이력은 진행 중·감점에서 제외됩니다.</p>
    <div class="table-wrap">
      <div class="table-scroll">
        <table class="data">
          <thead><tr><th data-ui-layout="layout-width-70px-1ba518">일자</th><th>유형 / 등급</th><th>차량 / 기사</th><th>브랜드·차종 / 내용</th><th class="num">비용</th><th>사진</th><th>상태</th><th>사고보고서</th><th>관리</th></tr></thead>
          <tbody id="tbody"></tbody>
        </table>
      </div>
    </div>
    <div class="section">
      <div class="insight">${icon('info')}<div><b>사고 감점</b> · ${['상','중','하'].map(severity=>severity+' '+points({severity})+'점').join(' · ')} · 메일 클레임은 설정된 기본 감점, 사고는 두 배를 적용합니다. 합산 최대 20점이며 관리자 확정 후 반영합니다. 비용과 처리 완료 여부는 감점에 영향을 주지 않습니다.</div></div>
    </div>
  `;

  const filtered = (allTypes=false) => {
    const q = ui.q.trim().toLowerCase();
    let rows = state.incidents.filter((i) => (allTypes || !ui.type || i.type === ui.type) && (!ui.status || i.status === ui.status || (ui.status==='unlinked' && i.status==='history' && !i.driverId)));
    if(ui.grade)rows=rows.filter(i=>ui.grade==='pending'?i.gradePending||(!i.accidentGrade&&i.type==='사고'):String(i.accidentGrade)===ui.grade);
    if (q) rows = rows.filter((i) => matchMany([i.driverName,i.vehicleNo,i.description,i.customer,i.vin,i.request,i.report?.historySource?.reference,i.report?.historySource?.match,incidentTypeLabel(i.type),...reportFields.map(([k])=>historyReport(i)?.[k])].join(' ').toLowerCase(), q));
    return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  };

  const renderRows = () => {
    const pool=filtered(true),rows=ui.type?pool.filter(i=>i.type===ui.type):pool;
    const types=view.querySelector('[data-incident-types]');
    types.innerHTML=['',...TYPES.slice(0,3)].map(t=>{
      const count=t?pool.filter(i=>i.type===t).length:pool.length;
      return `<button type="button" class="btn btn-sm ${t===ui.type?'btn-primary':'btn-ghost'}" data-itype="${t}" aria-pressed="${t===ui.type}">${t?incidentTypeLabel(t):'전체 유형'} <span class="badge ${t===ui.type?'gray':typeTone(t)}">${nf(count)}건</span></button>`;
    }).join('');
    types.querySelectorAll('button').forEach(b=>b.onclick=()=>{
      $('#f-type').value=b.dataset.itype;
      $('#f-type').dispatchEvent(new Event('change'));
    });
    const pending=state.incidents.filter(i=>i.status==='history'&&!i.driverId).length;
    const unlinked=view.querySelector('[data-history="unlinked"]');
    unlinked.textContent='기사 확인 '+nf(pending)+'건';
    unlinked.classList.toggle('btn-primary',pending>0);
    unlinked.classList.toggle('btn-ghost',!pending);
    $('#cnt').textContent = `${rows.length}건`;
    const tbody = $('#tbody');
    if (!rows.length && (ui.q||ui.type||ui.status||ui.grade)){
      tbody.innerHTML='<tr><td colspan="9" class="empty">현재 조건에 맞는 이력이 없습니다. <button class="btn btn-ghost" type="button" data-reset>전체 보기</button></td></tr>';
      tbody.querySelector('[data-reset]').onclick=()=>{ui.grade=ui.type=ui.q=ui.status='';$('#f-grade').value='';$('#f-q').value=$('#f-type').value=$('#f-status').value='';renderRows();};
      return;
    }
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="9"><div class="empty"><div class="icon">${icon('alert')}</div><h4>등록된 이슈가 없습니다</h4><p>사고·클레임이 발생하면 기록하세요. 사진을 첨부하면 현장 확인이 빨라집니다.</p><button class="btn btn-primary" id="empty-add">${icon('plus')} 이슈 등록</button></div></td></tr>`;
      $('#empty-add')?.addEventListener('click', () => openEditor());
      return;
    }
    tbody.innerHTML = rows.map((i) => `
      <tr class="clickable" data-id="${esc(i.id)}">
        <td class="num nowrap"><button class="row-detail" type="button" title="사고·클레임 상세">${shortDate(i.date)}</button></td>
        <td><span class="badge ${typeTone(i.type)}">${esc(incidentTypeLabel(i.type))}</span><div>${gradeBadge(i)}</div></td>
        <td><b>${esc(i.vehicleNo || "-")}</b><div class="tiny muted">${esc(i.driverName || '-')}${i.status==='history'&&!i.driverId?' <span class="badge amber">미연결</span>':''}</div></td>
        <td><div data-ui-layout="layout-max-width-320px-d178d2">${i.report?.productLabel?"<b>"+esc(i.report.productLabel)+"</b> · ":""}${esc(i.description)}</div><div class="tiny muted">${esc(i.customer || '')} ${i.vin ? `· ${esc(i.vin)}` : ''}</div></td>
        <td class="num">${i.cost ? nf(i.cost) : '-'}</td>
        <td>${i.photos?.length ? `<span class="badge blue">${i.photos.length}</span>` : '<span class="muted small">-</span>'}</td>
        <td><span class="badge ${STATUS[i.status]?.[1] || 'gray'}">${STATUS[i.status]?.[0] || i.status}</span></td>
        <td><button class="btn btn-sm btn-ghost" type="button" data-pptx>${i.report?'PPTX 받기':'기본 PPTX'}</button>${teslaButton()}</td>
        <td>${i.status==='history'?(mayCorrectHistory()?`<button type="button" data-edit="${esc(i.id)}" class="btn btn-sm ${i.driverId?'btn-ghost':'btn-primary'}">${i.driverId?'이력 수정':'기사 연결·수정'}</button>`:'조회 전용'):confirmedAccident(i)?'<span class="badge red">감점 확정</span>':`<button class="icon-btn" data-edit="${esc(i.id)}" aria-label="사고 기록 수정">${icon('edit')}</button>`}</td>
      </tr>`).join('');
    tbody.querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest('[data-edit]')) return;
      const i = state.incidents.find((x) => x.id === tr.dataset.id);
      const doc=e.target.closest('[data-tesla-doc]');
      if(doc&&i)return exportTesla(i,doc);
      const button=e.target.closest('[data-pptx]');
      if(button&&i)return exportReport(i,button);
      if (i) openDrawerFor(i);
    });
    tbody.querySelectorAll('[data-edit]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); const i = state.incidents.find((x) => x.id === b.dataset.edit); if (i) openEditor(i); });
  };

  async function openDrawerFor(i) {
    if(supabaseMode()){try{await ensureWorkspaceStores(i.photos?.some(id=>!id.startsWith('ev1:'))?['drivers','photos']:['drivers']);}catch(e){toast(e.message,'error');return;}}
    const photos = await photosFor(i.photos || []);
    const driver = incidentDriver(i,directoryDrivers(state.drivers));
    openDrawer({
      title: `${incidentTypeLabel(i.type)} · ${i.driverName||'기사 미연결'}`,
      sub: `${dateLabel(i.date, true)} · ${gradeLabel(i)} · ${STATUS[i.status]?.[0] || i.status}`,
      wide: true,
      body: `
        <div class="row layout-gap-6px-deb0c5">
          <span class="badge ${typeTone(i.type)}">${esc(incidentTypeLabel(i.type))}</span>
          ${gradeBadge(i)}<span class="badge ${SEV[i.severity]||'gray'}">감점 기준 ${esc(i.severity)}</span>
          <span class="badge ${STATUS[i.status]?.[1] || 'gray'}">${STATUS[i.status]?.[0] || i.status}</span>
          ${i.cost ? `<span class="badge gray">${nf(i.cost)}원</span>` : ''}
        </div>
        <div class="card card-pad layout-background-fbfcfe-ecd1f6">
          <div class="small strong layout-line-height-1-7-f0c3d2">${esc(i.description)}</div>
          ${i.request ? `<div class="small muted layout-margin-top-8px-891708">요청/조치: ${esc(i.request)}</div>` : ''}
        </div>
        <div class="grid grid-2 layout-gap-0-18px-44aeae">
          ${[['기사', i.driverName || '-'], ['연락처', maskPhone(driver?.phone,'-')], ['차량번호', i.vehicleNo || '-'], ['등록 상품차량', i.report?.productLabel || '-'], ['VIN / Commission', i.vin || '-'], ['거래처', i.customer || '-'], ['도착지', i.destination || '-'], ['비용', i.cost ? `${nf(i.cost)}원` : '-'], ['등록', timeAgo(i.createdAt)]].map(([k, v]) => `<div data-ui-layout="layout-display-flex-48a412"><span class="small muted">${k}</span><span class="small strong layout-text-align-right-5f3265">${esc(v)}</span></div>`).join('')}
        </div>
        ${i.gradeBasis?`<p class="small muted">등급 근거 · ${esc(i.gradeBasis)}</p>`:''}${reviewPanel(i,driver)}
        ${i.report?`<h3>사고보고서</h3>${reportFields.map(([key,label])=>`<div class="kv"><span>${label}</span><b>${esc(historyReport(i)[key]||'미기재').replaceAll('\n','<br>')}</b></div>`).join('')}`:''}
        ${photos.length ? `<div class="section"><div class="section-head"><h3>첨부 사진</h3><span class="hint">${photos.length}장</span></div><div data-ui-layout="layout-display-grid-258d1d">${photos.map((p) => (p.unavailable||!safeIncidentImage(p.dataUrl)) ? '<span>사진을 열지 못했습니다. 다시 조회하세요.</span>' : `<img src="${esc(p.dataUrl)}" data-photo="${esc(p.id)}" data-ui-layout="layout-width-100--3ff765">`).join('')}</div></div>` : ''}
      `,
      foot: `
        ${i.status==='history'?'':i.status !== 'closed' ? `<button class="btn btn-ghost" id="st-processing">처리중</button><button class="btn btn-primary" id="st-close">${icon('check')} 완료 처리</button>` : '<button class="btn btn-ghost" id="st-reopen" data-ui-layout="layout-margin-left-auto-ca6fc0">다시 열기</button>'}
        <button class="btn btn-ghost" id="inc-edit" ${(i.status==='history'&&!mayCorrectHistory())||confirmedAccident(i)?'disabled':''}>${i.status==='history'?'기사 연결·이력 수정':'수정'}</button>
        <button class="btn btn-primary" id="inc-report">사고보고서 PPTX</button>${teslaButton()}`,
      onMount(el, close) {
        el.querySelector('[data-tesla-doc]')?.addEventListener('click',e=>exportTesla(i,e.currentTarget));
        el.querySelector('#inc-report').onclick=e=>exportReport(i,e.currentTarget);
        el.querySelector('[data-review]')?.addEventListener('click',()=>reviewDialog(i,()=>{close();renderIncidents(view);}));
        el.querySelectorAll('[data-photo]').forEach((img) => img.onclick = () => {
          const p = photos.find((x) => x.id === img.dataset.photo);
          if (p && safeIncidentImage(p.dataUrl)) openModal({ title: '첨부 사진', body: `<img src="${esc(p.dataUrl)}" data-ui-layout="layout-width-100--a3e186">` });
        });
        const update = async (status, msg) => { await setIncidentStatus(i.id, status); close(); toast(msg, 'success'); renderIncidents(view); };
        el.querySelector('#st-processing')?.addEventListener('click', () => update('processing', '처리중으로 변경했습니다.'));
        el.querySelector('#st-close')?.addEventListener('click', () => update('closed', '완료 처리했습니다.'));
        el.querySelector('#st-reopen')?.addEventListener('click', () => update('open', '다시 열었습니다.'));
        el.querySelector('#inc-edit').onclick = () => { close(); openEditor(i); };
      },
    });
  }

  async function openEditor(item = null,reportMode=false) {
    const historical=item?.status==='history';
    if(historical&&!mayCorrectHistory())return toast('관리자·배차·안전 담당자만 수정할 수 있습니다.','warn');
    if(supabaseMode()){try{await ensureWorkspaceStores(['drivers','equipment','products',...(item?.photos?.some(id=>!id.startsWith('ev1:'))?['photos']:[])]);}catch(e){toast(e.message,'error');return;}}
    if(item&&item.updatedAt!==state.incidents.find(r=>r.id===item.id)?.updatedAt)return toast('최신 기록을 다시 확인하세요.','warn');
    const d = item || { id: uid('inc'), date: state.workdate || todayStr(), type: '클레임', severity: '중', driverName: '', vehicleNo: '', vin: '', customer: '', destination: '', description: '', cost: 0, status: 'open', photos: [], request: '' };
    if(!item&&reportMode)d.type='사고';
    const drivers=directoryDrivers(state.drivers),owner=incidentDriver(d,drivers);
    const options=drivers.map(x=>({value:x.id,label:[x.name,x.vehicleNo,x.affiliation||x.company,x.phone?.slice(-4)].filter(Boolean).join(' · ')}));
    if(!owner&&d.driverName)options.unshift({value:'legacy',label:d.driverName+' · 기존 기록 (기사 확인 필요)'});
    const newPhotos = [];
    let saving=false;
    const existing = [...(d.photos || [])];
    const id = d.id;
    const { el, close } = openModal({
      title: historical?'과거 이력 · 사고보고서 수정':item ? '사고·클레임 수정' : reportMode?'사고보고서 작성':'사고·클레임 등록',
      canDismiss:()=>!saving,
      onClose:()=>newPhotos.forEach(p=>URL.revokeObjectURL(p.preview)),
      sub: '사진은 자동 압축됩니다. 운영 사진은 권한이 있는 직원만 열 수 있습니다.',
      size: 'wide',
      body: `<div class="form-grid">
        ${historical?historyContext(d):''}
        ${field('발생일', `<input class="input" type="date" id="i-date" ${historical?'readonly':''} value="${esc(d.date)}">`, { req: true })}
        ${typeField(d.type,'id="i-type"')}
        ${gradeField()}
        ${picker('order')}
        ${picker('product')}
        ${picker('driver')}
        ${picker('truck')}
        ${field('선택 기사', `<select class="select" id="i-driver">${optionList(options,owner?.id||(d.driverName?'legacy':''),'기사 선택')}</select>`,{help:'기사와 차량번호를 함께 확인하세요. 기사 미지정 시 개인 평가에 연결되지 않습니다.'})}
        ${field('구조 중점 점검 대상 장비',`<select class="select" id="i-structure" ${historical?'disabled':''}>${optionList(state.equipment.map(v=>({value:v.id,label:[v.plateNo,v.model].filter(Boolean).join(' · ')})),d.structureEquipmentId,'해당 없음')}</select>`)}
        ${field('운송차량 번호', `<input class="input" id="i-vehicle" value="${esc(d.vehicleNo)}" placeholder="경기12가3456">`)}
        ${field('상품차 VIN / Commission', `<input class="input" id="i-vin" ${historical?'readonly':''} value="${esc(d.vin)}" placeholder="17자리 (선택)">`)}
        ${field('거래처', `<input class="input" id="i-customer" value="${esc(d.customer)}" placeholder="예: 삼성SDS">`)}
        ${historical?'<div class="full small muted">과거 이력 전용 · 사고 등급과 관계없이 감점 및 비용 합산 제외</div>':field('평가 감점 기준 (등급과 별도)', `<select class="select" id="i-sev">${isMailClaim(d)&&!d.severity?'<option value="" selected>심각도 선택</option>':''}${['상', '중', '하'].map((s) => `<option ${s === d.severity ? 'selected' : ''}>${s}</option>`).join('')}</select>`)}
        ${historical?'':field('상태', `<select class="select" id="i-status">${Object.entries(STATUS).filter(([k])=>k!=='history').map(([k, v]) => `<option value="${k}" ${k === d.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>`)}
        ${historical?'':field('발생 비용 (원)', `<input class="input" type="number" id="i-cost" value="${num(d.cost) || ''}" placeholder="0">`)}
        ${field('도착지', `<input class="input" id="i-dest" value="${esc(d.destination)}">`)}
        ${field('내용', `<textarea class="textarea" id="i-desc" placeholder="무슨 일이 있었는지 구체적으로 기록하세요">${esc(d.description)}</textarea>`, { full: true })}
        ${field('조치 / 요청사항', `<textarea class="textarea" id="i-req" placeholder="보험 접수, 고객 안내, 재배차 등">${esc(d.request)}</textarea>`, { full: true })}
        <details class="full card card-pad" ${reportMode||d.report||d.type==='사고'?'open':''}>
          <summary class="strong"><span class="badge blue">사고보고서 추가 항목</span> 장소 · 원인 · 피해 · 보상</summary>
          <p class="small muted">위 내용은 사고 경위로, 조치 / 요청사항은 후속 조치로 들어갑니다. 확인되지 않은 피해는 비워 두세요. 피해가 없다고 확인한 경우에만 ‘없음’으로 기재하세요.</p>
          <div class="form-grid">${reportInputs({...d,report:historyReport(d)})}</div>
        </details>
        <div class="full">
          <label class="small strong layout-font-size-11px-50efbb">현장 사진</label>
          <div class="row layout-margin-top-6px-301647">
            <button class="btn btn-sm btn-ghost" type="button" id="i-photo">${icon('photo')} 사진 촬영·첨부</button>
            <button class="btn btn-sm btn-ghost" type="button" id="i-gallery">파일에서 여러 장 선택</button>
            <span class="small muted" id="i-photo-hint">첫 3장은 1쪽에, 나머지는 별지에 첨부됩니다.</span>
          </div>
          <input type="file" id="i-file" accept="image/*" capture="environment" multiple class="hidden">
          <input type="file" id="i-album" accept="image/*" multiple class="hidden">
          <div class="row layout-margin-top-8px-6ff9e3" id="i-thumbs"></div>
        </div>
      </div>`,
      foot: `${item&&!historical ? '<button class="btn btn-danger" id="i-del" data-ui-layout="layout-margin-right-auto-b01451">삭제</button>' : ''}<button class="btn btn-ghost" data-close>취소</button><button class="btn" id="i-save">저장</button><button class="btn btn-primary" id="i-generate">저장 후 PPTX 받기</button>${teslaButton("저장 후 테슬라 Word 작성")}`,
      onMount(_el, _close) {
        const thumbs = _el.querySelector('#i-thumbs');
        const originals=photosFor(existing);
        const drawThumbs = async () => {
          const old = (await originals).filter(p=>existing.includes(p.id));
          thumbs.innerHTML = [
            ...old.map((p) => (p.unavailable||!safeIncidentImage(p.dataUrl)) ? '<span>기존 첨부 유지 · 사진 조회 실패</span>' : `<div data-ui-layout="layout-position-relative-2a9495"><img src="${esc(p.dataUrl)}" data-ui-layout="layout-width-76px-2536b7"><button type="button" data-old="${esc(p.id)}" data-ui-layout="layout-position-absolute-bebeb6">×</button></div>`),
            ...newPhotos.map((p, idx) => `<div data-ui-layout="layout-position-relative-2a9495"><img src="${p.preview}" data-ui-layout="layout-width-76px-2536b7"><button type="button" data-new="${idx}" data-ui-layout="layout-position-absolute-bebeb6">×</button></div>`),
          ].join('') || '<span class="tiny muted">첨부된 사진이 없습니다.</span>';
          thumbs.querySelectorAll('[data-new]').forEach((b) => b.onclick = () => { URL.revokeObjectURL(newPhotos.splice(Number(b.dataset.new), 1)[0].preview); drawThumbs(); });
          thumbs.querySelectorAll('[data-old]').forEach((b) => b.onclick = async () => {
            const pid = b.dataset.old;
            existing.splice(existing.indexOf(pid), 1);
            // Apply removals only after the edited record is saved.
            drawThumbs();
          });
        };
        drawThumbs();
        _el.querySelector('#i-photo').onclick = () => _el.querySelector('#i-file').click();
        _el.querySelector('#i-gallery').onclick=()=>_el.querySelector('#i-album').click();
        _el.querySelector('#i-album').onchange = _el.querySelector('#i-file').onchange = (ev) => {
          for (const f of ev.target.files || []) {
            if (!f.type.startsWith('image/')) continue;
            newPhotos.push({ file: f, preview: URL.createObjectURL(f) });
          }
          ev.target.value = '';
          drawThumbs();
        };
        _el.querySelector('#i-driver').onchange = (ev) => {
          const drv = drivers.find(x=>x.id===ev.target.value);
          const vehicle=_el.querySelector('#i-vehicle');
          if(!historical&&drv&&(!vehicle.value||vehicle.value===vehicle.dataset.auto)){
            vehicle.value=drv.vehicleNo||'';vehicle.dataset.auto=vehicle.value;
          }
        };
        _el.querySelector('#i-structure').onchange = (ev) => {
          const equipment = state.equipment.find(row => row.id === ev.target.value);
          if (equipment && !_el.querySelector('#i-vehicle').value) {
            _el.querySelector('#i-vehicle').value=equipment.plateNo;
            _el.querySelector('#i-vehicle').dispatchEvent(new Event('input'));
          }
        };
        bindTypeHint(_el);
        const readGrade=bindGrades(_el,d);
        const linked=bindIncidentLinks(_el,d,drivers,state);
        const commit=async generate=>{
          if(saving)return;
          const desc = _el.querySelector('#i-desc').value.trim();
          const selected=_el.querySelector('#i-driver').value;
          const driver=drivers.find(x=>x.id===selected);
          const driverName=selected==='legacy'?d.driverName:driver?.name||'';
          const details=Object.fromEntries([..._el.querySelectorAll('[data-report-key]')].map(el=>[el.dataset.reportKey,el.value.trim()]));
          const links=linked();
          if(isMailClaim(d)||d.type==='사고'&&/^inc_mc_[a-f0-9]{32}$/.test(d.id)){
            links.dispatchId=d.report.dispatchId;
            if(!_el.querySelector('#i-sev').value)return toast('심각도를 선택하세요.','warn');
          }
          if(historical&&d.report?.historySource){
            if(details.property===d.description)details.property=desc;
            if(details.compensation===d.request)details.compensation=_el.querySelector('#i-req').value.trim();
          }
          const report=d.report||generate||reportMode||Object.values(links).some(Boolean)||Object.values(details).some(Boolean)?{...d.report,...details,...links}:undefined;
          if(!_el.querySelector('#i-date').value)return toast('발생일을 입력하세요.','warn');
          if (!desc) return toast('내용을 입력하세요.', 'warn');
          if (!historical && !driverName && !_el.querySelector('#i-vehicle').value.trim()&&!canRegisterDamage(_el.querySelector('#i-type').value,_el.querySelector('#i-vin').value)) return toast(_el.querySelector('#i-type').value==='원인 불명 데미지'?'기사 미상 시 운송차량 번호 또는 상품차 VIN 17자리·Commission 9~10자리를 입력하세요.':'기사 또는 차량번호를 지정하세요.','warn');
          if(_el.querySelector('[data-find="driver"]').value.trim())return toast('검색 결과에서 기사를 선택하거나 검색어를 지워 주세요.','warn');
          if(historical&&(selected==='legacy'?d.driverId||'':driver?.id||'')!==(d.driverId||'')&&!window.confirm('이 사고의 기사를 변경할까요?\n기존 · '+(d.driverName||'미연결')+'\n변경 · '+(driverName||'미연결')+' '+(driver?.company||'')+' '+(driver?.vehicleNo||'')))return;
          saving=true;
          const btn=_el.querySelector(generate==='tesla'?'[data-tesla-doc]':generate?'#i-generate':'#i-save'),label=btn.textContent;
          _el.querySelector('.modal-body').inert=true;
          _el.querySelectorAll('.modal-foot button').forEach(b=>b.disabled=true);
          btn.textContent = '저장 중…';
          try {
            const savedIds = [];
            for (const p of newPhotos) {
              p.saved??=await savePhoto(id,p.file);
              savedIds.push(p.saved.id);
            }
            const saved=await saveIncident({
              ...(item || {}),
              id,
              date: _el.querySelector('#i-date').value,
              type: _el.querySelector('#i-type').value,
              ...readGrade(),
              severity:historical?d.severity:_el.querySelector('#i-sev').value,
              driverName,
              driverId:selected==='legacy'?d.driverId||'':driver?.id||'',
              report,
              structureEquipmentId:_el.querySelector('#i-structure').value,
              vehicleNo: _el.querySelector('#i-vehicle').value.trim(),
              vin: _el.querySelector('#i-vin').value.trim(),
              customer: _el.querySelector('#i-customer').value.trim(),
              destination: _el.querySelector('#i-dest').value.trim(),
              description: desc,
              cost:historical?d.cost:num(_el.querySelector('#i-cost').value),
              status:historical?d.status:_el.querySelector('#i-status').value,
              photos: [...existing, ...savedIds],
              request: _el.querySelector('#i-req').value.trim(),
            });
            for(const pid of item?.photos||[]){if(!existing.includes(pid)&&!pid.startsWith('ev1:'))await deletePhoto(pid);}
            saving=false;_close();
            if(historical&&view.querySelector('#f-grade'))renderRows();else renderIncidents(view);
            if(generate===true){
              const tr=Array.from(view.querySelectorAll('tr[data-id]')).find(t=>t.dataset.id===id);
              await exportReport(saved,tr?.querySelector('[data-pptx]')||document.createElement('button'));
              return;
            }
            if(supabaseMode()){
              try{await confirmSupabaseSaved();}
              catch(error){toast('서버 저장 미확인 · 새로 등록하지 말고 저장 상태를 확인하세요. '+error.message,'error');return;}
            }
            toast(historical?'과거 이력과 등급을 저장했습니다.':saved.type==='원인 불명 데미지'?'원인 불명 데미지로 저장했습니다. 감점 대상에서 제외됩니다.':saved.driverId?'이력을 저장했습니다.':'기사 미연결 상태로 저장했습니다.', 'success');
            if(generate==='tesla'){
              const tr=Array.from(view.querySelectorAll('tr[data-id]')).find(t=>t.dataset.id===id);
              await exportTesla(saved,tr?.querySelector('[data-tesla-doc]')||document.createElement('button'));
            }
          } catch (err) {
            saving=false;
            _el.querySelector('.modal-body').inert=false;
            _el.querySelectorAll('.modal-foot button').forEach(b=>b.disabled=false);
            btn.textContent=label;
            toast(err.message, 'error');
          }
        };
        _el.querySelector('#i-save').onclick=()=>commit(false);
        _el.querySelector('[data-tesla-doc]')?.addEventListener('click',()=>commit('tesla'));
        _el.querySelector('#i-generate').onclick=()=>commit(true);
        if(item&&!historical&&supabaseMode()&&!isAdmin())_el.querySelector('#i-del').hidden=true;
        if (item&&!historical) _el.querySelector('#i-del').onclick = async () => {
          if (!(await confirmBox('이 이슈를 삭제할까요? 첨부 사진도 함께 삭제됩니다.', { title: '이슈 삭제', ok: '삭제', danger: true }))) return;
          await deleteIncident(item.id);
          _close();
          toast('삭제했습니다.', 'success');
          renderIncidents(view);
        };
      },
    });
  }

  if(supabaseMode())mailInbox(view.querySelector('#mail-claims'));
  $('#btn-add').onclick = () => openEditor();
  $('#btn-report').onclick=()=>openEditor(null,true);
  $('#btn-export').onclick = () => {
    const rows = [['발생일','유형','사고 등급','등급 근거','평가 감점 기준','기사','차량번호','차대번호','거래처','도착지','내용','비용','상태','조치',...reportFields.map(f=>f[1]),'사진 수','이력 출처','기사 대조']];
    for(const i of filtered())rows.push([i.date,incidentTypeLabel(i.type),gradeLabel(i),i.gradeBasis||'',i.severity,i.driverName,i.vehicleNo,i.vin,i.customer,i.destination,i.description,i.cost,STATUS[i.status]?.[0]||i.status,i.request,...reportFields.map(([k])=>historyReport(i)?.[k]||''),i.photos?.length||0,i.report?.historySource?.reference||'',i.report?.historySource?.match||'']);
    exportXlsx({ '사고·클레임': rows }, `M&M_사고클레임_${todayStr()}.xlsx`);
  };
  $('#f-q').addEventListener('input', debounce((e) => { ui.q = e.target.value; renderRows(); }, 180));
  $('#f-grade').onchange=e=>{ui.grade=e.target.value;renderRows();};
  $('#f-type').addEventListener('change', (e) => { ui.type = e.target.value; renderRows(); });
  view.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>{
    const select=$('#f-status');
    select.value=b.dataset.history;
    select.dispatchEvent(new Event('change'));
  });
  $('#f-status').addEventListener('change', (e) => { ui.status = e.target.value; renderRows(); });
  const tripVin=new URLSearchParams(location.hash.split('?')[1]||'').get('q')||'';
  if(/^[A-HJ-NPR-Z0-9]{17}$/.test(tripVin))ui.q=$('#f-q').value=tripVin;
  renderRows();
}
