import {displayDate} from '../../core/utils.js';
import {countPanel} from '../equipment-safety-fields.js';
import {canManageEquipment} from '../../core/equipment-service-store.js';
import {openEquipmentCard,confirmEquipmentSync} from './equipment-card.js';
import renderSafetyPlans from './safety-plan-center.js';
import {state} from '../../core/data.js';
import {reloadSupabase,ensureWorkspaceStores} from '../../core/supabase-cloud.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {getPhoto} from '../../core/photos.js';
import * as db from '../../core/db.js';
import {esc,todayStr,toast} from '../../core/utils.js';
import {pageHead} from '../components.js';
import {SAFETY_OUTCOMES,vehicleSafetyBlock} from '../../core/vehicle-safety-policy.js';
import {safetyTemplate,safetyDocuments,latestDocuments,saveSafetyDocument,recordSafetyEvent,prepareSafetyPhotos,installSafetyWorkbooks,SOURCE_KEY} from '../../core/vehicle-safety.js';

const KIND={daily:'일일 작업 전 점검',periodic:'분기 정기점검',plan:'안전작업계획서',review:'검토·승인 기록',correction:'시정조치',release:'제한 해제 확인'};
const STAGE={review:'검토 확인',approve:'내부 승인 확인',external:'SDS 확인 기록'};
const styles=`<style>
body.role-mode .vs-workspace{padding:16px 12px}.vs-workspace{max-width:1160px;margin:auto;color:var(--text,#182638);font-size:15px}.vs-workspace .vs-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.vs-workspace label.vs-field{display:flex;flex-direction:column;gap:6px;font-weight:650}.vs-workspace input:not([type=radio]):not([type=checkbox]),.vs-workspace select,.vs-workspace textarea{width:100%;min-height:44px;padding:10px;border:1px solid #c7d2e0;border-radius:8px;background:#fff;color:#172638;font:inherit;box-sizing:border-box}.vs-workspace textarea{min-height:82px;line-height:1.6}.vs-workspace .vs-card{padding:18px;border:1px solid #d5deea;border-radius:12px;background:#fff;margin:12px 0}.vs-workspace .vs-actions{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0}.vs-workspace .vs-hint{color:#52627a;line-height:1.65;font-size:14px}.vs-workspace h3{font-size:18px;margin:10px 0}.vs-workspace .vs-choice{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.vs-workspace .vs-choice label{border:1px solid #c6d2e3;padding:11px 15px;border-radius:8px;cursor:pointer;min-height:44px;box-sizing:border-box}.vs-workspace .vs-choice label:has(input:checked){background:#e3efff;border-color:#285eab;color:#173e77;font-weight:bold}.vs-workspace .vs-alert{padding:13px;background:#fff0df;border-left:4px solid #ba6500;line-height:1.7;margin:12px 0}.vs-workspace .vs-photo{max-width:250px;max-height:180px;object-fit:contain}.vs-workspace pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.7}.vs-workspace .vs-sticky{position:sticky;bottom:0;padding:12px;background:#fff;border-top:1px solid #ccd6e5;z-index:2}.vs-workspace .vs-error{color:#a42020;font-weight:650;line-height:1.6}.vs-workspace button{min-height:42px}.vs-workspace .vs-risk{display:grid;grid-template-columns:90px 90px 1fr;gap:10px}.vs-workspace .vs-badge{display:inline-block;background:#eaf0f7;padding:4px 9px;border-radius:6px;font-size:13px;margin-right:5px}.vs-workspace .vs-toolbar{display:grid;grid-template-columns:2fr 1fr 1fr;gap:12px}@media(max-width:650px){.vs-workspace .vs-grid,.vs-workspace .vs-toolbar{grid-template-columns:1fr}.vs-workspace .vs-card{padding:13px}.vs-workspace .vs-risk{grid-template-columns:1fr 1fr}.vs-workspace .vs-risk>:last-child{grid-column:1/-1}.vs-workspace .vs-actions .btn{flex:1;white-space:normal}.vs-workspace .vs-photo{max-width:100%}}
</style>`;
const input=(name,label,value='',type='text',extra='')=>`<label class="vs-field">${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area=(name,label,value='')=>`<label class="vs-field">${esc(label)}<textarea name="${esc(name)}">${esc(value)}</textarea></label>`;
const options=(values,selected)=>values.map(v=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(v)}</option>`).join('');
const choices=(name,value,critical=false)=>`<div class="vs-choice">${['O','△','X'].map((v,i)=>`<label><input type="radio" name="${name}" value="${v}" ${value===v?'checked':''}> ${v} ${['양호','주의','불량'][i]}${critical&&v==='X'?' · 작업 중지':''}</label>`).join('')}</div>`;
const files=(name,label,multiple=false)=>`<label class="vs-field">${label}<input name="${name}" type="file" accept="image/*" ${multiple?'multiple':'capture="environment"'}></label>`;
const section=(title,body)=>`<section class="vs-card"><h3>${title}</h3>${body}</section>`;

export default function renderVehicleSafety(view,{params}={}){
  if(params?.get('plans')==='1')return renderSafetyPlans(view,{params});
  const instance=Symbol('vehicleSafety');view.__vehicleSafetyInstance=instance;
  let vehicle=params?.get('vehicle')||'',kind='',date='',template,docs=[],screen='list',dirty=false;
  const current=()=>view.isConnected&&view.__vehicleSafetyInstance===instance;
  const navigate=e=>{if(current()&&dirty&&e.target.closest('a[href]')&&!window.confirm('저장하지 않은 내용이 있습니다. 이동할까요?')){e.preventDefault();e.stopImmediatePropagation();}};document.addEventListener('click',navigate,true);
  const unload=e=>{if(current()&&dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',unload);
  // Remove the handler after leaving this page; forms use an explicit back action.
  const observer=new MutationObserver(()=>{if(!current()||!view.querySelector('.vs-workspace')){dirty=false;window.removeEventListener('beforeunload',unload);document.removeEventListener('click',navigate,true);window.removeEventListener('vehicle-safety-sync',onSync);observer.disconnect();}});observer.observe(view,{childList:true});if(view.parentNode)observer.observe(view.parentNode,{childList:true});
  const shell=html=>{view.innerHTML=styles+`<div class="vs-workspace">${pageHead('일일·분기 안전점검','기사는 앱에서 작업 전 셀프점검을 제출합니다. 장비 담당자는 여기서 분기 정기점검과 시정조치를 기록합니다.',`<a class="btn btn-primary" href="#/vehicle-safety?plans=1" data-link>관리자 안전작업계획서</a><a class="btn btn-primary" href="#/driver-safety" data-link>기존 고객사 장비조사</a><a class="btn btn-ghost" href="#/equipment" data-link>운송차량 목록</a>`)}${html}</div>`;};
  const run=fn=>async e=>{e?.preventDefault();try{await fn(e);}catch(error){const box=view.querySelector('[data-error]');if(box){box.textContent=error.message;box.scrollIntoView({block:'center'});}else toast(error.message,'error');}};
  const refresh=async()=>{[template,docs]=await Promise.all([safetyTemplate(),safetyDocuments()]);};
  const onSync=()=>{if(view.__vehicleSafetyInstance!==instance||!view.querySelector('.vs-workspace'))return;if(screen==='list')refresh().then(list).catch(e=>toast(e.message,'error'));};window.addEventListener('vehicle-safety-sync',onSync);
  const back=async()=>{if(dirty&&!window.confirm('저장하지 않은 내용이 있습니다. 목록으로 돌아갈까요?'))return;dirty=false;screen='list';await refresh();list();};
  function actionLabelsByDocument(records){
    const counts=new Map();
    for(const event of records){
      if(!event.targetId||!['review','correction','release'].includes(event.kind))continue;
      const entry=counts.get(event.targetId)||{review:0,correction:0,release:0};
      entry[event.kind]++;
      counts.set(event.targetId,entry);
    }
    return counts;
  }
  function list(){
    const actionCounts=actionLabelsByDocument(docs);
    const eq=state.equipment.find(e=>e.id===vehicle),rows=latestDocuments(docs).filter(r=>r.kind!=='plan'&&(!vehicle||r.vehicleId===vehicle)&&(!kind||r.kind===kind)&&(!date||r.date===date)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    shell(`${!template?`<div class="vs-alert">안전 표준양식을 공용 원장에 먼저 등록하세요. 아래에서 제공하신 두 원본 엑셀을 함께 선택하면 점검 항목만 등록합니다. 작성예시의 사람·차량·점검결과는 등록하지 않습니다.</div>`:''}
      <details class="vs-card" ${!template?'open':''}><summary><b>표준양식·원본 관리</b></summary><p class="vs-hint">${template?esc(template.label)+' · 일일 '+template.daily.length+'개 / 정기 '+template.periodic.length+'개 / 위험성평가 '+template.hazards.length+'개':'등록된 표준양식 없음'}<br>원본과 점검 항목은 로그인한 직원의 공용 원장에 저장합니다. 기존 작성 기록의 항목은 변경하지 않습니다.</p><div class="vs-actions"><input id="vs-templates" type="file" multiple accept=".xlsx" aria-label="표준양식 두 파일"><button class="btn btn-ghost" id="vs-install">표준양식 등록</button>${template?'<button class="btn btn-ghost" id="vs-originals">빈 표준양식 다운로드 (차량별 작성내용 없음)</button>':''}</div></details>
      <div class="vs-toolbar"><label class="vs-field">차량 선택<select id="vs-vehicle"><option value="">전체 차량</option>${state.equipment.map(e=>`<option value="${esc(e.id)}" ${vehicle===e.id?'selected':''}>${esc(e.plateNo)} · ${esc(e.structure||'구조 미확인')} · ${esc(e.driverName||state.drivers.find(d=>d.id===e.driverId)?.name||'기사 미연결')}</option>`).join('')}</select></label><label class="vs-field">기록 종류<select id="vs-kind"><option value="">전체</option>${['daily','periodic'].map(k=>`<option value="${k}" ${kind===k?'selected':''}>${KIND[k]}</option>`).join('')}</select></label>${input('filterDate','작성 일자',date,'date')}</div>
      ${eq&&vehicleSafetyBlock(eq,todayStr())?`<div class="vs-alert">${esc(vehicleSafetyBlock(eq,todayStr()))} · 기존 배차는 자동 취소하지 않습니다.</div>`:''}
      ${eq?countPanel(eq,canManageEquipment()):''}
      <div class="vs-actions"><a href="driver-app/" target="_blank" rel="noopener" class="btn btn-ghost">기사 앱 · 일일 셀프점검</a><button id="vs-results" class="btn btn-primary">월간·분기 점검결과 엑셀</button></div>
      <div class="vs-actions"><button class="btn btn-ghost" id="vs-refresh">목록 새로고침</button>${['periodic'].map(k=>`<button class="btn ${k==='daily'?'btn-primary':'btn-ghost'}" data-new="${k}" ${!template?'disabled':''}>${KIND[k]} 작성</button>`).join('')}</div>
      <p class="vs-hint">★ 핵심항목 X는 작업 중지 대상입니다. 기록 없음은 양호로 간주하지 않습니다. 기사 앱 제출에는 로그인한 기사 정보가 기록됩니다. 분기점검은 실제 점검자 이름으로 작성하세요.</p><p data-error class="vs-error" role="alert"></p>
      ${rows.length?rows.map(r=>{const action=actionCounts.get(r.id);return `<article class="vs-card"><div><span class="vs-badge">${r.source==='driverApp'?'기사 셀프점검':KIND[r.kind]}</span><span class="vs-badge">${r.status==='draft'?'초안':action?.review?'확인 기록 '+action.review+'건':'제출 · 검토 대기'}</span>${action?.correction?`<span class="vs-badge">시정조치 ${action.correction}건</span>`:''}${action?.release?`<span class="vs-badge">제한 해제 확인 ${action.release}건</span>`:''}</div><h3>${esc(r.plateNo)} · ${esc(r.date)}</h3><p>${esc(r.inspector)} · ${esc(r.kind==='plan'?r.plan.workplace:SAFETY_OUTCOMES[r.result?.outcome]||'미확인')}</p>${r.validUntil?`<p class="vs-hint">유효기한 ${esc(r.validUntil)}${r.conditionDue?' · 조치기한 '+esc(r.conditionDue):''}</p>`:''}<button class="btn btn-ghost" data-open="${esc(r.id)}">기록·조치 이력 열기</button></article>`;}).join(''):'<div class="vs-card">조건에 해당하는 실제 작성 기록이 없습니다.</div>'}`);
    view.querySelector('[data-edit-counts]')?.addEventListener('click',run(()=>openEquipmentCard(eq,{focusCounts:true,onSafetySaved:list})));
    view.querySelector('#vs-results').onclick=run(async()=>{const {openInspectionReport}=await import('../inspection-report.js');await openInspectionReport({equipment:state.equipment,docs:await safetyDocuments(),vehicle});});
    view.querySelector('#vs-refresh').onclick=run(async()=>{if(supabaseMode())await reloadSupabase();if(view.__vehicleSafetyInstance===instance){await refresh();list();}});
    view.querySelector('#vs-vehicle').onchange=e=>{vehicle=e.target.value;list();};view.querySelector('#vs-kind').onchange=e=>{kind=e.target.value;list();};view.querySelector('[name=filterDate]').onchange=e=>{date=e.target.value;list();};
    view.querySelectorAll('[data-new]').forEach(b=>b.onclick=()=>{if(!vehicle)return toast('차량을 먼저 선택하세요.','warn');form(b.dataset.new);});view.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>detail(docs.find(r=>r.id===b.dataset.open)));
    view.querySelector('#vs-install').onclick=run(async()=>{const selected=[...view.querySelector('#vs-templates').files];if(template&&!window.confirm('표준양식을 새로 등록할까요? 작성된 점검 기록은 유지됩니다.'))return;const button=view.querySelector('#vs-install');button.disabled=true;try{await installSafetyWorkbooks(selected);await refresh();list();toast('표준양식을 공용 저장 대상으로 등록했습니다. 상단 동기화 완료를 확인하세요.','success');}finally{button.disabled=false;}});
    const download=view.querySelector('#vs-originals');if(download)download.onclick=run(async()=>{const source=await db.get('meta',SOURCE_KEY);if(!source?.value?.files?.length)throw Error('보관된 원본이 없습니다. 두 원본 양식을 등록하세요.');for(const f of source.value.files){const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:f.mime})),a=document.createElement('a');a.href=url;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}});
  }
  function form(type,previous=null,recheck=null){
    screen='form';const eq=state.equipment.find(e=>e.id===vehicle);if(!eq)return;const p=previous?.plan||{},answers=previous?.answers||{};
    shell(`<button class="btn btn-ghost" id="vs-back">← 기록 목록</button><div data-form-counts>${countPanel(eq,canManageEquipment())}</div><form id="vs-form"><h3>${KIND[type]} · ${esc(eq.plateNo)}</h3>${recheck?`<div class="vs-alert">${esc(recheck.date)} 기록의 재점검입니다. 결과는 새로 입력하세요.</div>`:''}
      <div class="vs-grid">${input('date','점검·작성일',previous?.date||todayStr(),'date','required')}${input('inspector','실제 작성자 이름',previous?.inspector||'','text','required')}${input('workplace','작업장소 / PDI',p.workplace||previous?.workplace||'')}${input('company','운송사',previous?.company||'')}</div>
      ${type==='plan'?planFields(p):`${type==='periodic'?section('점검 조건',`<label class="vs-field">직전 3개월 일일점검 이행 확인<select name="compliance"><option value="unknown">확인 자료 없음 / 미확인</option><option value="complete" ${previous?.compliance==='complete'?'selected':''}>누락 없음 확인</option><option value="insufficient" ${previous?.compliance==='insufficient'?'selected':''}>누락·미이행 있음</option></select></label>${area('complianceNote','확인 근거 / 미이행 내용',previous?.complianceNote||'')}`):''}
      ${template[type].map((item,i)=>section(`${i+1}. ${item.critical?'★ ':''}${esc(item.label)}`,`<p class="vs-hint">${esc(item.criterion)}</p>${choices(item.id,answers[item.id]?.value,item.critical)}${area(item.id+'-note','이상 내용 및 조치 (주의·불량 시 필수)',answers[item.id]?.note||'')}`)).join('')}`}
      ${section('사진·첨부',`<p class="vs-hint">정기점검 제출 시 전면·후면 사진이 각각 필요합니다. 사진은 최대 6장, 모바일에서는 카메라로 촬영할 수 있습니다. 사진은 이 기록과 함께 저장합니다. 초안 재작성 시 필요한 사진을 다시 첨부하세요.</p><div class="vs-grid">${files('front','차량 전면 (번호판 확인)')}${files('rear','차량 후면 (번호판 확인)')}</div>${files('evidence',type==='plan'?'배치도·작업동선·교육/TBM 등 추가 증빙':'이상 부위·조치 등 추가 증빙',true)}`)}
      ${area('note','종합 의견 / 추가 전달 사항',previous?.note||'')}
      <div class="vs-sticky"><p data-error class="vs-error" role="alert"></p><div class="vs-actions"><button class="btn btn-ghost" type="button" id="vs-draft">초안 저장</button><button class="btn btn-primary" type="submit">작성 완료 · 검토 요청</button></div><p class="vs-hint">저장한 기록은 수정 전 내용을 보존합니다. ‘작성 완료’는 외부 승인 완료를 의미하지 않습니다.</p></div></form>`);
    const countBox=view.querySelector('[data-form-counts]');
    countBox.onclick=run(async event=>{
      if(!event.target.closest('[data-edit-counts]'))return;
      const current=state.equipment.find(e=>e.id===vehicle);
      if(current)await openEquipmentCard(current,{focusCounts:true,onSafetySaved:updated=>{countBox.innerHTML=countPanel(updated,canManageEquipment());}});
    });
    view.querySelector('#vs-back').onclick=back;const f=view.querySelector('#vs-form');const formState=()=>JSON.stringify(Array.from(new FormData(f),([name,value])=>[name,
      typeof value==='string'?value:[value.name,value.size,value.name?value.lastModified:0]]));
    const baseline=formState();
    const checkEdits=()=>{dirty=formState()!==baseline;};
    f.addEventListener('input',checkEdits);f.addEventListener('change',checkEdits);
    let pending;
    const save=async status=>{const buttons=[...f.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{if(!pending){const data=new FormData(f),get=n=>String(data.get(n)||'').trim(),photoFiles=[],roles=[];for(const role of ['front','rear','evidence'])for(const file of f.elements[role].files){photoFiles.push(file);roles.push(role);}const photos=await prepareSafetyPhotos(photoFiles,roles);const row={kind:type,vehicleId:vehicle,previousId:previous?.id||'',recheckOf:recheck?.id||previous?.recheckOf||'',date:get('date'),inspector:get('inspector'),company:get('company'),workplace:get('workplace'),status,note:get('note')};
      if(type==='plan'){const names=['workName','method','period','supervisor','safetyLead','emergency','workSequence','stopCriteria','unitWeightKg','units','maxLoadKg','maxUnits','speedLimit','signal','roles','training','tbm','cargoModel'];row.plan=Object.fromEntries(names.map(n=>[n,get(n)]));row.plan.workplace=get('workplace');row.plan.risks=Object.fromEntries(template.hazards.map(h=>[h.id,{likelihood:get(h.id+'-l'),severity:get(h.id+'-s'),control:get(h.id+'-c'),responsible:get(h.id+'-r')}]));row.plan.essentials=Object.fromEntries(template.essentials.map(i=>[i.id,get(i.id)]));}
      else{row.answers=Object.fromEntries(template[type].map(i=>[i.id,{value:get(i.id),note:get(i.id+'-note')}]));row.compliance=get('compliance')||'unknown';row.complianceNote=get('complianceNote');if(type==='periodic'&&row.compliance==='complete'&&!row.complianceNote&&status==='submitted')throw Error('직전 3개월'+' 이행을 확인한 근거를 입력하세요.');}
      pending=await saveSafetyDocument(row,photos);for(const input of f.querySelectorAll('input,textarea,select'))input.disabled=true;}await confirmEquipmentSync();dirty=false;await refresh();await detail(pending);toast('점검 기록 저장을 확인했습니다.','success');}finally{buttons.forEach(b=>b.disabled=false);if(pending&&f.isConnected){const retry=f.querySelector('[type=submit]');retry.textContent='저장 결과 다시 확인';f.querySelector('#vs-draft').disabled=true;}}};
    f.onsubmit=run(()=>save('submitted'));view.querySelector('#vs-draft').onclick=run(()=>save('draft'));
  }
  function planFields(p){
    return section('작업 기본정보',`<p class="vs-hint">작업장소 × 장비 구조를 기준으로 작성합니다. 다른 차량은 별도 계획서로 작성하거나 원본의 제원 별첨을 증빙으로 첨부하세요.</p><div class="vs-grid">${input('workName','작업명',p.workName||'')}${input('period','작업기간·시간',p.period||'')}${input('cargoModel','상품차량 모델',p.cargoModel||'')}${input('speedLimit','현장 제한속도 (km/h)',p.speedLimit||'','number','min="1"')}${input('signal','신호방법',p.signal||'')}${input('supervisor','관리감독자 / 연락처',p.supervisor||'')}${input('safetyLead','안전책임자 / 연락처',p.safetyLead||'')}</div>${area('method','작업내용·방법',p.method||'')}${area('roles','참여 인원·역할·연락처·자격·보호구',p.roles||template.roles.join('\n'))}${area('training','교육 이수 확인 및 교육 내용',p.training||'')}${area('tbm','TBM 실시 일시·진행자·참석자·전달내용',p.tbm||'')}`)
      +section('적재 계획',`<div class="vs-grid">${input('unitWeightKg','상품차량 1대 중량 (kg)',p.unitWeightKg||'','number','min="1"')}${input('units','계획 적재 대수',p.units||'','number','min="1" step="1"')}${input('maxLoadKg','장비 최대 허용 중량 (kg)',p.maxLoadKg||'','number','min="1"')}${input('maxUnits','장비 최대 적재 대수',p.maxUnits||'','number','min="1" step="1"')}</div><p class="vs-hint">총중량 = 1대 중량 × 적재 대수. 등록 차량의 적재 한도와 함께 검증합니다. 이 입력은 차량 제원을 자동 변경하지 않습니다.</p>`)
      +section('작업 순서·중지 기준',`${area('workSequence','작업 순서',p.workSequence??template.workSequence)}${area('stopCriteria','작업 중지 기준',p.stopCriteria??template.stopCriteria)}${area('emergency','비상연락망·대피·신고 절차',p.emergency||'')}`)
      +section('위험성평가',`<p class="vs-hint">가능성·중대성 각 1~3점. 곱이 6점 이상이면 고위험으로 검토합니다. 예시 점수는 자동 입력하지 않습니다.</p>${template.hazards.map(h=>{const r=p.risks?.[h.id]||{};return `<article class="vs-card"><b>${esc(h.stage)} · ${esc(h.hazard)}</b><div class="vs-risk">${input(h.id+'-l','가능성',r.likelihood||'','number','min="1" max="3" step="1"')}${input(h.id+'-s','중대성',r.severity||'','number','min="1" max="3" step="1"')}${input(h.id+'-r','담당자',r.responsible||'')}</div>${area(h.id+'-c','예방·저감 대책',r.control??h.control)}</article>`;}).join('')}`)
      +section('필수 안전조치',template.essentials.map(i=>`<div class="vs-card"><b>${esc(i.label)}</b>${choices(i.id,p.essentials?.[i.id])}</div>`).join(''));
  }
  async function detail(r){
    screen='detail';vehicle=r.vehicleId;const history=docs.filter(d=>d.id!==r.id&&(d.rootId||d.id)===(r.rootId||r.id));const events=docs.filter(d=>d.targetId===r.id).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)),snapshot=r.kind==='plan'?r.plan.templateSnapshot:null;
    shell(`<div class="vs-actions"><button class="btn btn-ghost" id="vs-back">← 기록 목록</button>${r.status==='draft'?'<button class="btn btn-primary" id="vs-edit">초안 이어 작성</button>':r.kind!=='plan'?'<button class="btn btn-primary" id="vs-recheck">새 재점검 작성</button>':'<button class="btn btn-primary" id="vs-recheck">새 개정본 작성</button>'}</div>
      ${section(KIND[r.kind],`<h3>${esc(r.plateNo)} · ${esc(r.date)}</h3><p>작성자 ${esc(r.inspector)} · ${r.status==='draft'?'초안':'제출'}</p><p class="vs-hint">기록번호 ${esc(r.id)}<br>양식 ${esc(r.templateId)} · 작성 시 장비 ${esc(r.vehicleSnapshot?.structure||'미확인')} / ${esc(r.vehicleSnapshot?.capacity||'미설정')}대</p>${r.result?`<h3>${SAFETY_OUTCOMES[r.result.outcome]}</h3><p>미입력 ${r.result.missing}개 · 이상 ${r.result.abnormal.length}개</p>`:''}${r.kind==='periodic'?`<p>직전 3개월 이행 확인: ${esc(({complete:'누락 없음 확인',insufficient:'누락·미이행 있음',unknown:'미확인'})[r.compliance]||'미확인')}</p><pre>${esc(r.complianceNote||'')}</pre>`:''}${r.validUntil?`<p>유효기한 ${esc(r.validUntil)}${r.conditionDue?' · 조치기한 '+esc(r.conditionDue):''}</p>`:''}<pre>${esc(r.note||'')}</pre>`)}
      ${r.kind==='plan'?section('작성된 작업계획',`<div class="vs-grid">${Object.entries(r.plan||{}).filter(([k,v])=>!['risks','essentials','templateSnapshot'].includes(k)&&typeof v!=='object').map(([k,v])=>`<div><b>${esc(({workplace:'작업장소',workName:'작업명',method:'작업방법',period:'작업기간',supervisor:'관리감독자',safetyLead:'안전책임자',emergency:'비상절차',roles:'참여 인원',training:'교육',tbm:'TBM',workSequence:'작업 순서',stopCriteria:'중지 기준',units:'적재 대수',unitWeightKg:'1대 중량 kg',maxLoadKg:'허용 중량 kg',maxUnits:'장비 적재 대수',cargoModel:'차종',speedLimit:'제한속도',signal:'신호방법'})[k]||k)}</b><pre>${esc(v)}</pre></div>`).join('')}</div>${(snapshot?.hazards||[]).map(h=>{const a=r.plan.risks?.[h.id]||{},score=Number(a.likelihood)*Number(a.severity);return `<div class="vs-card"><b>${esc(h.stage)} · ${esc(h.hazard)}</b><p>위험도 ${score||'미평가'} ${score>=6?'· 고위험':''} · 담당 ${esc(a.responsible||'미입력')}</p><pre>${esc(a.control||'')}</pre></div>`;}).join('')}${(snapshot?.essentials||[]).map(i=>`<p>${esc(i.label)} · <b>${esc(r.plan.essentials?.[i.id]||'미입력')}</b></p>`).join('')}`):(r.items||[]).map(i=>section(`${i.critical?'★ ':''}${esc(i.label)}`,`<p><b>${esc(r.answers?.[i.id]?.value||'미입력')}</b> · ${esc(i.criterion)}</p><pre>${esc(r.answers?.[i.id]?.note||'')}</pre>`)).join('')}
      ${history.length?section('이전 저장 이력',history.map(h=>`<button class="btn btn-ghost" data-history="${esc(h.id)}">${esc(displayDate(h.createdAt))} · ${esc(h.inspector)}</button>`).join('')):''}<div class="vs-card" id="vs-photos"><h3>첨부 사진</h3></div>
      ${section('검토·시정조치 이력',`${events.length?events.map(e=>`<article class="vs-card"><b>${esc(e.kind==='review'?STAGE[e.stage]:KIND[e.kind])}</b> · ${esc(e.inspector)} · ${esc(e.createdAt.slice(0,10))}<pre>${esc(e.note||'')}</pre><div data-event-photos="${esc(e.id)}"></div></article>`).join(''):'아직 확인·조치 기록이 없습니다.'}`)}
      ${r.status==='submitted'?section('확인·조치 기록 추가',`<form id="vs-event"><div class="vs-grid"><label class="vs-field">기록 종류<select name="eventType"><option value="review">검토 확인</option>${r.kind==='plan'?'<option value="approve">내부 승인 확인</option><option value="external">SDS 확인 기록</option>':'<option value="correction">시정조치 및 증빙</option><option value="release">제한 해제 확인</option>'}</select></label>${input('inspector','실제 확인자 이름')}</div><p class="vs-hint">외부 확인은 실제 받은 내용과 근거를 기록하세요. 공용 계정으로 직원별 권한이나 서명을 증명하지 않습니다.</p>${area('note','확인 내용 / 근거 / 시정조치 사유')}<label class="vs-field">제한 해제 시 검토 완료된 양호 재점검<select name="recheckId"><option value="">선택</option>${docs.filter(d=>d.recheckOf===r.id&&d.status==='submitted'&&d.result?.outcome==='pass').map(d=>`<option value="${esc(d.id)}">${esc(d.date)} · ${esc(d.inspector)}</option>`).join('')}</select></label>${files('evidence','조치·확인 증빙 사진',true)}<p data-error class="vs-error" role="alert"></p><button class="btn btn-primary" type="submit">확인·조치 기록 저장</button></form>`):''}`);
    view.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>detail(docs.find(d=>d.id===b.dataset.history)));view.querySelector('#vs-back').onclick=back;view.querySelector('#vs-edit')?.addEventListener('click',()=>form(r.kind,r));view.querySelector('#vs-recheck')?.addEventListener('click',()=>form(r.kind,null,r.kind==='plan'?null:r));
    const showPhotos=async(ids,target)=>{
      if(supabaseMode()&&ids?.some(id=>!String(id).startsWith('ev1:'))){
        try{await ensureWorkspaceStores(['photos']);}catch{target.textContent='기존 사진을 불러오지 못했습니다. 상세 화면을 다시 열어주세요.';return;}
      }
      for(const id of ids||[]){
        const photo=await getPhoto(id).catch(()=>null);
        if(!target?.isConnected)return;
        if(!photo){target.append(document.createTextNode('사진을 열지 못했습니다. 다시 조회하세요. '));continue;}
        const img=document.createElement('img');
        img.className='vs-photo';img.src=photo.dataUrl;
        img.alt=photo.role==='front'?'전면 사진':photo.role==='rear'?'후면 사진':'증빙 사진';
        target.append(img);
      }
    };
    await showPhotos(r.photos,view.querySelector('#vs-photos'));for(const e of events)await showPhotos(e.photos,view.querySelector(`[data-event-photos="${CSS.escape(e.id)}"]`));
    const f=view.querySelector('#vs-event');if(f)f.onsubmit=run(async()=>{const button=f.querySelector('button');button.disabled=true;try{const data=new FormData(f),type=String(data.get('eventType')),photo=await prepareSafetyPhotos([...f.elements.evidence.files]);await recordSafetyEvent({kind:['correction','release'].includes(type)?type:'review',stage:type,targetId:r.id,inspector:String(data.get('inspector')||''),note:String(data.get('note')||''),recheckId:String(data.get('recheckId')||'')},photo);await refresh();await detail(r);toast('확인·조치 기록을 저장했습니다.','success');}finally{button.disabled=false;}});
  }
  shell('<div class="vs-card">공용 안전관리 자료를 불러오는 중입니다.</div>');refresh().then(list).catch(error=>shell(`<div class="vs-alert">${esc(error.message)}</div>`));
}
