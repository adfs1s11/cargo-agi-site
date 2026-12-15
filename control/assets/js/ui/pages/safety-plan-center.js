import {matchMany} from '../../core/multi-search.js';
import {displayDate} from '../../core/utils.js';
import {savedPlanDescription} from '../../core/safety-fleet.js';
import {countPanel} from '../equipment-safety-fields.js';
import{submissionEssentials}from '../../core/essential-submission.js';
import{openEssentialBatch}from './essential-batch.js';
import {essentialMarkup,bindEssentialConfirm,updateEssentialCount,planTrainingMarkup,bindPlanTraining} from '../plan-training-ui.js';
import {trainingRecords} from '../../core/training-store.js';
import {planDriverName} from '../../core/safety-plan-catalog.js';
import {SAFETY_LOAD_NOTICE} from '../../core/safety-load.js';
import {PLAN_COMMON_FIELDS,PLAN_WORK_FIELDS,PLAN_COMMON_TARGET_FIELDS,applyPlanCommon,planCommonChanges} from '../../core/safety-plan-common.js';
import {planCommon,savePlanCommon} from '../../core/safety-plan-store.js';
import {completePlanReport,planTransportWeight} from '../../core/safety-plan-catalog.js';
import {planProductMarkup,bindPlanProducts} from '../safety-plan-products.js';
import {applyPlanVariant,inferPlanVariant} from '../../core/safety-plan-variants.js';
import {variantEditorMarkup,bindVariantEditor,openVariantBatch} from './safety-plan-variants-ui.js';
import {openPlanEnhancement} from './safety-plan-enhance.js';
import {fillPlanFromRecords,planRecordChanges} from '../../core/safety-plan-fill.js';
import {REGISTRATION_FIELDS,registrationValues} from '../../core/vehicle-registration.js';
import {state} from '../../core/data.js';
import {esc,todayStr,toast} from '../../core/utils.js';
import {workspaceProfile,supabaseMode} from '../../core/supabase-session.js';
import {safetyDocuments,safetyTemplate} from '../../core/vehicle-safety.js';
import {trainingDefault} from '../../core/training-default.js';
import {currentDocumentNumber,canEditPlans,latestVehiclePlan,planEditorCells,planDownload,savePlanDrafts,planReference,recoverPlanEdit,rememberPlanEdit} from '../../core/safety-plan-store.js';
import {PLAN_GROUPS,loadCheck,readPlanFiles,matchPlanImports,packPlanDownloads} from '../../core/safety-plan-workbook.js';
import {confirmEquipmentSync} from './equipment-card.js';

const css=`<link rel="stylesheet" href="assets/css/safety-plan-center-view.css?v=20261208-closing-review">`;
const download=(bytes,name,type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')=>{const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
const linkedLabels={...Object.fromEntries(REGISTRATION_FIELDS.map(([key,label])=>['registration.'+key,label])),H39:'운전자 면허·자격',K20:'운전자 자격 확인',I20:'운전자 교육',J20:'운전자 보호구',H36:'차량번호',C20:'운전자',E20:'연락처',C36:'장비 구조',C37:'모델·제작연월',C38:'적재중량',H38:'적재 대수',C40:'보험 만료일',H40:'검사 만료일',C39:'인양·낙하·추락방지 장치',C41:'장비 점검 결과',H41:'장비 점검일'};
const loadSummary=c=>{const kg=planTransportWeight(c);return '1회 운송중량: '+(kg!==''?Number(c.C33).toLocaleString('ko-KR')+'kg × '+c.H38+'대 = '+kg.toLocaleString('ko-KR')+'kg':'상품차량 중량·장비 최대 적재 대수 확인 필요')+' · 적재 확인: '+loadCheck(c);};
const safeName=s=>String(s).replace(/[\\/:*?"<>|]/g,'_');
export default async function renderSafetyPlans(view,{params}={}){
 const token=Symbol('plans');view.__vehicleSafetyInstance=token;let docs=[],template,common,dirty=false,busy=false,search='',filter='all';
 const active=()=>view.isConnected&&view.__vehicleSafetyInstance===token&&!!view.querySelector('.sp-center');
 const unload=e=>{if(active()&&dirty){e.preventDefault();e.returnValue='';}};
 const leave=e=>{if(active()&&dirty&&e.target.closest('a[href]')&&!confirm('저장하지 않은 내용이 있습니다. 이동할까요?')){e.preventDefault();e.stopImmediatePropagation();}};
 window.addEventListener('beforeunload',unload);document.addEventListener('click',leave,true);
 const observer=new MutationObserver(()=>{if(!active()){window.removeEventListener('beforeunload',unload);document.removeEventListener('click',leave,true);observer.disconnect();}});
 const shell=html=>{view.innerHTML=css+`<div class="sp-center"><h2>관리자 안전작업계획서</h2><p class="sp-muted">차량·기사 원장을 바탕으로 관리자가 작업계획을 작성합니다. 기사 일일점검과 분기 정기점검은 점검 현황에서 확인하세요.</p><div class="sp-actions"><a class="btn btn-ghost" href="#/equipment" data-link>장비 관리</a><a class="btn btn-ghost" href="#/vehicle-safety" data-link>점검·검토 이력</a></div>${html}</div>`;};
 const error=e=>{const box=view.querySelector('[data-error]');if(box){box.textContent=e.message;box.scrollIntoView({block:'center'});}else toast(e.message,'error');};
 const run=fn=>async e=>{e?.preventDefault();if(busy)return;busy=true;try{await fn(e);}catch(e){error(e);}finally{busy=false;}};
 const refresh=async()=>{[docs,template,common]=await Promise.all([safetyDocuments(),safetyTemplate(),planCommon()]);};
 const back=async()=>{if(dirty&&!confirm('저장하지 않은 내용을 버리고 목록으로 돌아갈까요?'))return;dirty=false;await refresh();list();};
 const attention=r=>r?.plan?.workbookFields&&!r.plan.workbookFields.PLAN_VARIANT||r?.plan?.sourceNotes&&/설치 예정|미사용 장비|불일치/.test(r.plan.sourceNotes)||loadCheck(r?.plan?.workbookFields||{})==='초과-작업불가';
 function list(){
  const equipment=state.equipment.filter(e=>matchMany(e.plateNo+' '+(e.driverName||''), search)).filter(e=>{const r=latestVehiclePlan(docs,e.id);return filter==='all'||filter==='missing'&&!r||filter==='attention'&&attention(r);});
  const count=state.equipment.filter(e=>latestVehiclePlan(docs,e.id)).length;
  shell(`<div class="sp-card"><h2>등록 차량 ${state.equipment.length}대 · 계획서 ${count}대 · 미작성 ${state.equipment.length-count}대</h2><p class="sp-muted">현재 작성본에는 공통 설정과 5번 기본 체크를 반영합니다. 예외와 개별 서명·추가 결재를 확인한 뒤 제출하세요. 이전 저장 이력은 보존합니다. ${canEditPlans()?'수정할 때마다 이전 내용을 보존합니다.':'현재 계정에서는 조회·다운로드가 가능합니다. 수정·일괄 등록은 관리자에게 요청하세요.'}</p><div class="sp-grid"><label>차량번호·기사 검색<input id="sp-search" value="${esc(search)}"></label><label>보기<select id="sp-filter"><option value="all">전체 차량</option><option value="missing" ${filter==='missing'?'selected':''}>계획서 미작성</option><option value="attention" ${filter==='attention'?'selected':''}>우선 확인 사항 있음</option></select></label></div><div class="sp-actions"><button class="btn btn-ghost" id="sp-refresh">새로고침</button><button class="btn btn-primary" id="sp-zip">선택 계획서 일괄 다운로드 (ZIP)</button>${canEditPlans()?'<button class="btn btn-ghost" id="sp-common">공통 작업정보·담당자 설정·기존 계획서 반영</button><button class="btn btn-primary" id="sp-essential-batch">선택 차량 5번 일괄 체크</button><button class="btn btn-ghost" id="sp-import">엑셀·ZIP 일괄 업로드</button><button class="btn btn-ghost" id="sp-variants">유형별 4·5번·작업절차 일괄 적용</button><button class="btn btn-ghost" id="sp-enhance">작성예시·차량·기사 정보 일괄 반영</button>':''}</div><p class="sp-error" data-error role="alert"></p></div>
  <div class="sp-card sp-scroll"><table><thead><tr><th><input id="sp-select-all" type="checkbox" aria-label="다운로드 가능한 전체 차량 선택"></th><th>차량 / 기사</th><th>계획서</th><th>확인 사항</th><th>작업</th></tr></thead><tbody>${equipment.map(e=>{const r=latestVehiclePlan(docs,e.id),essentialReview=r?.plan?.workbookFields?submissionEssentials(r.plan.workbookFields,e,r.plan):null;return `<tr><td><input type="checkbox" data-select="${esc(e.id)}" aria-label="${esc(e.plateNo)} 선택" ${!r?.plan?.workbookFields?'disabled':''}></td><td><strong>${esc(e.plateNo)}</strong><br>${esc(e.driverName||'기사 확인 필요')}</td><td>${r?esc(savedPlanDescription(r))+'<br>'+esc(r.plan?.workbookFields?.PLAN_VARIANT==='loader'?'세이프티로더':r.plan?.workbookFields?.PLAN_VARIANT==='other'?'비세이프티로더':'유형 확인 필요'):'미작성'}</td><td>${r?.plan?.workbookFields&&planRecordChanges(r,e,state.drivers).length?'<strong class="sp-error">차량정보 변경 · 계획서 갱신 필요</strong><br>':''}${essentialReview?.exceptions.length||essentialReview?.general.length?'<strong class="sp-error">5번 예외 '+(essentialReview.exceptions.length+essentialReview.general.length)+'건 · 보완 필요</strong><br>':''}${attention(r)?'<span class="sp-tag">우선 확인 사항</span>':r?'현장 확인 필요':'자료 등록 필요'}</td><td><button class="btn btn-ghost" data-open="${esc(e.id)}">${r?'내용 확인·수정':canEditPlans()?'계획서 작성':'내용 확인'}</button> ${r?.plan?.workbookFields?`<button class="btn btn-ghost" data-download="${esc(e.id)}">엑셀</button>`:''}</td></tr>`;}).join('')||'<tr><td colspan="5">해당 차량이 없습니다.</td></tr>'}</tbody></table></div>`);
  view.querySelector('#sp-essential-batch')?.addEventListener('click',run(()=>openEssentialBatch([...view.querySelectorAll('[data-select]:checked')].map(c=>c.dataset.select),docs,async()=>{await refresh();list();})));
  view.querySelector('#sp-common')?.addEventListener('click',run(commonScreen));
  view.querySelector('#sp-search').onchange=e=>{search=e.target.value.trim();list();};view.querySelector('#sp-filter').onchange=e=>{filter=e.target.value;list();};
  view.querySelector('#sp-variants')?.addEventListener('click',run(()=>openVariantBatch(async()=>{await refresh();list();})));view.querySelector('#sp-refresh').onclick=run(async()=>{await refresh();list();});view.querySelector('#sp-import')?.addEventListener('click',run(importScreen));view.querySelector('#sp-enhance')?.addEventListener('click',run(()=>openPlanEnhancement(async()=>{await refresh();list();}))); 
  view.querySelectorAll('[data-open]').forEach(b=>b.onclick=run(()=>editor(b.dataset.open)));
  view.querySelectorAll('[data-download]').forEach(b=>b.onclick=run(async()=>{const r=latestVehiclePlan(docs,b.dataset.download),eq=state.equipment.find(e=>e.id===b.dataset.download);if(planRecordChanges(r,eq,state.drivers).length)throw Error('차량정보가 변경됐습니다. 내용 확인·수정에서 최신정보를 반영하고 저장·다운로드하세요. 이전 작성본은 저장 이력에서 받을 수 있습니다.');download(await planDownload(r),safeName(r.plateNo)+'_안전작업계획서.xlsx');}));
  view.querySelector('#sp-select-all').onchange=e=>view.querySelectorAll('[data-select]:not(:disabled)').forEach(c=>c.checked=e.target.checked);
  view.querySelector('#sp-zip').onclick=run(async()=>{const ids=[...view.querySelectorAll('[data-select]:checked')].map(c=>c.dataset.select);if(!ids.length)throw Error('다운로드할 차량을 먼저 선택하세요.');const outdated=ids.filter(id=>{const r=latestVehiclePlan(docs,id);return planRecordChanges(r,state.equipment.find(e=>e.id===id),state.drivers).length;});if(outdated.length)throw Error(outdated.length+'대의 차량정보가 변경됐습니다. 계획서에 최신정보를 반영하고 저장한 뒤 다운로드하세요.');const button=view.querySelector('#sp-zip'),entries={};button.disabled=true;try{for(let i=0;i<ids.length;i++){button.textContent=`엑셀 준비 중 ${i+1} / ${ids.length}`;const r=latestVehiclePlan(docs,ids[i]);entries[safeName(r.plateNo)+'_안전작업계획서.xlsx']=await planDownload(r);await new Promise(resolve=>setTimeout(resolve,0));}download(packPlanDownloads(entries),'차량별_안전작업계획서_'+todayStr()+'.zip','application/zip');}finally{button.disabled=false;button.textContent='선택 계획서 일괄 다운로드 (ZIP)';}});
 }
 function field([a,label,type],cells){return `<label>${esc(label)}${type?`<input name="${a}" ${a==='F33'?'readonly aria-readonly="true"':''} type="number" min="1" ${type==='integer'?'step="1"':'step="any"'} value="${esc(cells[a])}">`:`<textarea name="${a}" rows="2" ${['H39','K20'].includes(a)||common?.cells&&PLAN_COMMON_TARGET_FIELDS.some(([key])=>key===a)?'readonly aria-readonly="true"':''}>${esc(cells[a])}</textarea>`}</label>`;}
 async function editor(id){
  const eq=state.equipment.find(e=>e.id===id);if(!eq)throw Error('등록 차량을 찾을 수 없습니다.');const record=latestVehiclePlan(docs,id);if(!record&&!canEditPlans())throw Error('아직 등록된 계획서가 없습니다.');const savedCells=await planEditorCells(record,eq),linkedChanges=record?.plan?.workbookFields?planRecordChanges(record,eq,state.drivers):[],example=await planReference(),editable=canEditPlans(),expectedId=record?.id||'';
  let selectedDriverId=record?.plan?.selectedDriverId||'',filled=fillPlanFromRecords(savedCells,eq,state.drivers,example,{selectedDriverId}),cells=editable?filled.cells:savedCells;
  const [number,signatures]=await Promise.all([currentDocumentNumber(record),trainingDefault()]);
  const signaturePreview=(image,name,title)=>{
    const match=image?.name&&String(image.name).replace(/\s/g,'')===String(name||'').replace(/\s/g,'');
    if(!match||!['image/png','image/jpeg'].includes(image.mime)||!image.base64)return '<span>'+esc(title)+' · 서명 확인 필요</span>';
    return '<span data-ui-layout="layout-display-inline-grid-b94181">'+esc(title+' · '+image.name)+'<img data-ui-layout="layout-width-84px-461891" alt="'+esc(title+' 서명')+'" src="data:'+image.mime+';base64,'+esc(image.base64)+'"></span>';
  };
  const trainingRows=editable?await trainingRecords():[];
  if(editable&&!record)cells=applyPlanVariant(cells,inferPlanVariant(eq,cells)||'other');
  const recovery=editable?await recoverPlanEdit(id):null;let restored=false;if(recovery&&recovery.expectedId===expectedId){cells=recovery.cells;selectedDriverId=recovery.selectedDriverId||'';restored=true;}cells=submissionEssentials(applyPlanCommon(cells,common),eq,record?.plan).cells;dirty=editable&&restored;
  shell(`<div class="sp-actions"><button class="btn btn-ghost" id="sp-back">← 차량 목록</button></div><h2>${esc(eq.plateNo)} · 안전작업계획서</h2><p><b>문서번호: ${esc(number||(record?'관리자 발급 필요':'첫 저장 시 자동 발급'))}</b> · 최초 발급 연도 기준 연속번호 · 수정 시 유지</p><div class="sp-card"><b>현재 엑셀에 표시할 서명</b><p>${signaturePreview(signatures.supervisorSignature,cells.C17,'안전관리자')}${signaturePreview(signatures.signature,cells.D85,'안전보건관리책임자')}</p></div><p class="sp-muted">${common?.cells?'공통 작업정보·담당자 자동 적용 · 소속회사·용차 구분 없이 모든 차량에 동일하게 적용됩니다. 담당자는 차량 목록의 공통 작업정보·담당자 설정에서 변경하세요.':'공통 담당자 미설정 · 차량 목록에서 공통 담당자 정보를 먼저 등록하세요.'}</p><div class="sp-alert">제출 작성용 계획서입니다. 5번은 기본 ○로 채우며, 기존 X·△와 차량 원장의 문제는 예외로 표시합니다. 담당자·제원·위험성평가도 함께 확인하세요.<br><strong id="sp-load-check">${loadSummary(cells)}</strong><p class="sp-muted">${SAFETY_LOAD_NOTICE}</p></div>${record?.plan?.sourceNotes?`<details class="sp-card"><summary>차량별 확인 사항·자료 출처</summary><pre>${esc(record.plan.sourceNotes)}</pre></details>`:''}<form id="sp-form" novalidate><fieldset ${editable?'':'disabled'} data-ui-layout="layout-border-0-410cf9"><div class="sp-card"><h3>차량·기사 정보 연결</h3><p class="sp-muted">면허·운송자격은 기사 관리에 등록한 정보와 담당자 확인 결과를 사용합니다. 자격 미등록은 확인 필요로 표시하며, 최신정보 반영 후 저장하면 엑셀과 작업절차에도 연결됩니다.</p>${linkedChanges.length?`<div class="sp-alert"><b>차량 원장과 저장된 계획서가 ${linkedChanges.length}개 항목에서 다릅니다.</b><p>${esc(linkedChanges.map(c=>linkedLabels[c.cell]).join(', '))}</p><p>초안은 현재 입력한 내용 그대로 저장할 수 있습니다. 제출용 다운로드 전에는 아래 ‘차량·기사 최신정보 반영’으로 변경 항목을 확인하세요. 이전 작성본은 보존됩니다.</p><div class="sp-scroll"><table><thead><tr><th>항목</th><th>계획서 저장값</th><th>현재 차량 원장</th></tr></thead><tbody>${linkedChanges.map(c=>`<tr><td>${esc(linkedLabels[c.cell])}</td><td>${esc(String(c.before||'미등록'))}</td><td>${esc(String(c.after||'미등록'))}</td></tr>`).join('')}</tbody></table></div></div>`:''}${countPanel(eq)}<details><summary>현재 차량 원장 · 등록증 제원 확인</summary><p class="sp-muted">운송장비의 제원입니다. 상품차량 제원 칸에 넣지 않습니다. 계획서 저장 시 함께 보관하고 엑셀의 ‘웹 저장 확인사항’ 시트에도 표시합니다.</p><div class="sp-grid">${REGISTRATION_FIELDS.map(([k,label])=>`<div><b>${esc(label)}</b><p>${esc(String(registrationValues(eq)[k]??'')||'미확인')}</p></div>`).join('')}</div></details><p class="sp-muted">차량번호 ${esc(eq.plateNo)} · 등록 기사 ${esc(eq.driverName||'미등록')}<br>${esc(filled.driverBasis)}</p><label>계획서 운전자<select id="sp-driver"><option value="">차량 명부에서 자동 확인</option>${state.drivers.map(d=>'<option value="'+esc(d.id)+'" '+(selectedDriverId===d.id?'selected':'')+'>'+esc(d.name)+' · '+esc(d.vehicleNo||'차량 미등록')+'</option>').join('')}</select></label><div class="sp-actions"><button class="btn btn-ghost" type="button" id="sp-fill-current">차량·기사 최신정보 반영</button><button class="btn btn-ghost" type="button" id="sp-fill-example">작성예시 공통내용 채우기</button></div><p id="sp-fill-info" class="sp-muted">${esc(filled.warnings.join(' '))}</p></div><div class="sp-card"><label>등록·수정자 이름<input name="actor" required value="${esc(workspaceProfile()?.name||'')}"></label></div>${planTrainingMarkup(cells,trainingRows)}${planProductMarkup(cells,state.products)}${PLAN_GROUPS.map(([title,fields],i)=>`<details class="sp-card" ${i===0?'open':''}><summary>${i+1}. ${esc(title)}</summary><div class="sp-grid">${fields.map(f=>f[0]==='C5'?'<label>문서번호<input name="C5" readonly value="'+esc(number)+'" placeholder="첫 저장 시 자동 발급"></label>':field(f,cells)).join('')}</div></details>`).join('')}
  <details class="sp-card"><summary>안전작업계획서 4번 · 위험성평가</summary><p class="sp-muted">가능성·중대성은 1~3점입니다. 기존 원본의 예시 점수는 자동 승인하지 않습니다.</p>${Array.from({length:20},(_,i)=>{const r=45+i;return `<div class="sp-risk"><h3 data-risk-title="${r}">${i+1}. ${esc(cells['B'+r]||'추가 작업')} · ${esc(cells['C'+r]||'추가 위험요인')}</h3><div class="sp-grid">${i>=17?field(['B'+r,'작업 단계'],cells)+field(['C'+r,'위험요인'],cells):''}${['E','F'].map((c,j)=>`<label>${j?'중대성':'가능성'}<select name="${c+r}"><option value="">미평가</option>${[1,2,3].map(n=>`<option ${Number(cells[c+r])===n?'selected':''}>${n}</option>`).join('')}</select></label>`).join('')}${field(['H'+r,'예방대책'],cells)}${field(['K'+r,'담당자'],cells)}</div></div>`;}).join('')}</details>
  ${essentialMarkup(cells,eq)}${variantEditorMarkup(cells,eq)}</fieldset>
  <div class="sp-sticky"><p class="sp-error" data-error role="alert"></p><p class="sp-muted" id="sp-save-state">${record?'기존 저장본: '+esc(displayDate(record.createdAt))+' · '+esc(record.inspector):'아직 저장되지 않은 새 계획서'}</p><div class="sp-actions">${editable?'<button type="submit" class="btn btn-primary" id="sp-save">초안 저장</button><button type="button" class="btn btn-ghost" id="sp-save-download">현재 내용 저장·엑셀 다운로드</button>':''}${record?.plan?.workbookFields?'<button type="button" class="btn btn-ghost" id="sp-saved-download">저장된 작성본 다운로드</button>':''}</div></div></form>
  ${record?`<details class="sp-card"><summary>이전 저장 이력</summary>${docs.filter(d=>d.kind==='plan'&&d.vehicleId===id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(d=>`<p>${esc(displayDate(d.createdAt))} · ${esc(d.inspector)} · ${d.status==='draft'?'초안':'제출'} ${d.plan?.workbookFields?`<button class="btn btn-ghost" data-history-download="${esc(d.id)}">해당 버전 다운로드</button>`:''}</p>`).join('')}</details>`:''}`);
  const form=view.querySelector('#sp-form');let saved=null,editWrite=Promise.resolve();
  const collect=()=>{const next={...cells};for(const [k,v] of new FormData(form))if(k!=='actor')next[k]=String(v).trim();next.H36=eq.plateNo;return completePlanReport(applyPlanCommon(next,common));};
  const status=view.querySelector('#sp-save-state');
  const initialStatus=status.textContent;
  const signature=values=>JSON.stringify([selectedDriverId,form.elements.actor.value,
    Object.keys(values).sort().map(k=>[k,String(values[k]??'')])]);
  let baseline,lastSignature;
  const changed=()=>{
    const values=collect();
    updateEssentialCount(form,values,eq);
    form.elements.namedItem('F33').value=String(values.F33);
    view.querySelector('#sp-load-check').textContent=loadSummary(values);
    const current=signature(values);
    if(current===lastSignature)return;
    lastSignature=current;
    dirty=current!==baseline;
    status.textContent=dirty?'수정 중 · 서버 저장 전 (이 PC에 입력 내용 임시 보관)':initialStatus;
    const draft=dirty?{cells:values,expectedId,selectedDriverId,actor:form.elements.actor.value,baseline,at:new Date().toISOString()}:null;
    editWrite=editWrite.then(()=>rememberPlanEdit(id,draft)).catch(e=>{status.textContent='임시 보관 실패: '+e.message;});
  };
  view.querySelector('#sp-back').onclick=run(async()=>{
    if(dirty){
      if(!confirm('저장하지 않은 내용을 버리고 목록으로 돌아갈까요?'))return;
      await editWrite;
      await rememberPlanEdit(id,null);
      dirty=false;
    }
    await back();
  });
  bindEssentialConfirm(form,collect,changed,eq);
  bindPlanTraining(form,trainingRows,collect,next=>{cells=next;},()=>{const d=state.drivers.find(d=>d.id===filled.driverId);return d&&planDriverName(collect().C20)===planDriverName(d.name)?d.id:'';},changed);
  bindVariantEditor(form,eq,collect,changed,next=>{cells=next;});
  bindPlanProducts(form,state.products,collect);
  if(restored)form.elements.actor.value=recovery.actor??form.elements.actor.value;
  lastSignature=signature(submissionEssentials(collect(),eq).cells);
  baseline=restored?(recovery.baseline??null):lastSignature;
  dirty=editable&&lastSignature!==baseline;
  form.oninput=changed;form.onchange=changed;
  if(restored&&dirty){status.textContent='저장하지 않은 입력을 이 PC에서 복원했습니다. 서버 저장을 눌러 완료하세요.';}
  else if(filled.changes.length)status.textContent='등록 자료로 빈 항목을 채웠습니다. 현재 표시값으로 작성본을 남기려면 초안 저장을 누르세요.';
  if(recovery&&recovery.expectedId!==expectedId)status.textContent='서버에 더 최근 기록이 있어 임시 입력을 자동 덮어쓰지 않았습니다. 현재 저장본을 확인하세요.';
  const fill=refreshLinked=>{selectedDriverId=view.querySelector('#sp-driver').value;filled=fillPlanFromRecords(collect(),state.equipment.find(e=>e.id===id)||eq,state.drivers,example,{selectedDriverId,refreshLinked});cells=filled.cells;for(const [name,value] of Object.entries(cells)){const control=form.elements.namedItem(name);if(control&&'value' in control)control.value=String(value);}view.querySelector('#sp-fill-info').textContent=filled.changes.length+'개 항목 반영 · '+filled.driverBasis+' · '+filled.warnings.join(' ');changed();};
  view.querySelector('#sp-fill-current').onclick=()=>fill(true);view.querySelector('#sp-fill-example').onclick=()=>fill(false);
  view.querySelector('#sp-driver').onchange=()=>{selectedDriverId=view.querySelector('#sp-driver').value;view.querySelector('#sp-fill-info').textContent='선택한 기사 정보를 가져오려면 차량·기사 최신정보 반영을 누르세요.';};
  const save=async withDownload=>{let confirmed=false;const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{if(!saved){await editWrite;const inputs=collect();if(!form.elements.actor.value.trim())throw Error('등록·수정자 이름을 입력하세요.');saved=(await savePlanDrafts([{vehicleId:id,cells:inputs,expectedId,sourceNotes:record?.plan?.sourceNotes||'',name:record?.plan?.sourceFile||'웹 작성',selectedDriverId,fillWarnings:filled.warnings}],form.elements.actor.value))[0];form.querySelector('fieldset').disabled=true;}await confirmEquipmentSync();confirmed=true;dirty=false;await rememberPlanEdit(id,null);const remaining=planRecordChanges(saved,state.equipment.find(e=>e.id===id)||eq,state.drivers);await refresh();await editor(id);view.querySelector('#sp-save-state').textContent=(supabaseMode()?'서버 저장 확인 완료':'이 PC에 저장 완료')+' · '+new Date(saved.createdAt).toLocaleString('ko-KR')+(remaining.length?' · 차량·기사 변경 '+remaining.length+'개 항목 확인 필요':'');toast('작성 내용을 저장하고 다시 불러와 확인했습니다.','success');if(withDownload){if(remaining.length)throw Error('초안은 저장되었습니다. 제출용 다운로드 전에 차량·기사 최신정보 반영으로 변경 항목을 확인하세요.');download(await planDownload(saved),safeName(eq.plateNo)+'_안전작업계획서.xlsx');}}catch(e){if(saved&&!confirmed)view.querySelector('#sp-save').textContent='서버 저장 다시 확인';throw e;}finally{buttons.forEach(b=>b.disabled=false);}};
  form.onsubmit=run(()=>save(false));view.querySelector('#sp-save-download')?.addEventListener('click',run(()=>save(true)));view.querySelector('#sp-saved-download')?.addEventListener('click',run(async()=>{if(dirty)throw Error('화면에 저장하지 않은 내용이 있습니다. 현재 내용 저장·엑셀 다운로드를 선택하세요.');download(await planDownload(record),safeName(eq.plateNo)+'_안전작업계획서.xlsx');}));
  view.querySelectorAll('[data-history-download]').forEach(b=>b.onclick=run(async()=>{const r=docs.find(d=>d.id===b.dataset.historyDownload);download(await planDownload(r,{history:true}),safeName(r.plateNo)+'_'+r.createdAt.slice(0,10)+'_이전본.xlsx');}));
 }
 async function commonScreen(){
  if(!canEditPlans())throw Error('관리자 권한이 필요합니다.');await refresh();let pending=false;
  const targets=state.equipment.map(eq=>({eq,record:latestVehiclePlan(docs,eq.id)})).filter(x=>x.record?.plan?.workbookFields);
  shell('<button class="btn btn-ghost" id="sp-back">← 차량 목록</button><div class="sp-card"><h2>전 차량 공통 작업정보·담당자</h2><p class="sp-muted">작업장소·작업기간·시간과 담당자를 소속회사·용차·기타 구분 없이 신규 작성, 수정, 업로드와 현재 작성본 다운로드에 적용합니다. 이전 저장본 다운로드는 작성 당시 값을 유지합니다. 비상조치·연락체계의 운송사 관리감독자도 같은 이름·연락처를 사용합니다. 기존 차량별 내용과 점검 결과, 이전 저장 이력은 보존합니다.</p><form id="sp-common-form"><div class="sp-grid">'+[...PLAN_WORK_FIELDS,...PLAN_COMMON_FIELDS].map(([key,label])=>'<label>'+esc(label)+'<input name="'+key+'" required value="'+esc(common?.cells?.[key]||'')+'"></label>').join('')+'</div><div class="sp-actions"><button class="btn btn-primary" type="submit">공통 작업정보·담당자 서버 저장</button></div></form><p class="sp-error" data-error role="alert"></p><p id="sp-common-result" role="status"></p></div><div class="sp-card"><h2>기존 계획서 점검·반영</h2><p>저장된 계획서 '+targets.length+'대 · 아직 미작성 '+(state.equipment.length-targets.length)+'대 (새로 작성할 때 자동 적용)</p><button class="btn btn-ghost" id="sp-common-preview">기존 계획서 변경 항목 확인</button><div id="sp-common-preview-result"></div></div>');
  view.querySelector('#sp-back').onclick=run(back);
  view.querySelector('#sp-common-form').onsubmit=run(async()=>{if(!pending){common=await savePlanCommon(Object.fromEntries(new FormData(view.querySelector('#sp-common-form'))));pending=true;}await confirmEquipmentSync();pending=false;view.querySelector('#sp-common-result').textContent='공통 작업정보·담당자 서버 저장 확인 완료 · 새 차량에도 자동 반영됩니다.';view.querySelector('#sp-common-preview-result').innerHTML='';});
  view.querySelector('#sp-common-form').oninput=()=>{pending=false;};
  view.querySelector('#sp-common-preview').onclick=run(async()=>{
   common=await planCommon();if(!common?.cells)throw Error('공통 담당자를 먼저 저장하세요.');
   const changes=targets.map(x=>({...x,changes:planCommonChanges(x.record.plan.workbookFields,common)})).filter(x=>x.changes.length);let applied=false;
   view.querySelector('#sp-common-preview-result').innerHTML='<h3>반영 대상 '+changes.length+'대</h3><p>작업장소·기간·담당자 및 등록된 운전자 자격을 반영하고 비어 있는 작업절차를 보완합니다. 기입한 점검 결과·위험성 점수는 변경하지 않습니다.</p><div class="sp-scroll"><table><thead><tr><th>차량</th><th>변경 항목</th></tr></thead><tbody>'+changes.map(x=>'<tr><td>'+esc(x.eq.plateNo)+'</td><td>'+esc(x.changes.map(c=>PLAN_COMMON_TARGET_FIELDS.find(([key])=>key===c.cell)?.[1]||'작업절차 '+c.cell).join(', '))+'</td></tr>').join('')+'</tbody></table></div><button class="btn btn-primary" id="sp-common-apply" '+(changes.length?'':'disabled')+'>확인한 기존 계획서에 공통 정보 반영</button><p id="sp-common-apply-result" role="status"></p>';
   view.querySelector('#sp-common-apply').onclick=run(async()=>{const button=view.querySelector('#sp-common-apply');button.disabled=true;try{if(!applied){await savePlanDrafts(changes.map(({eq,record})=>({vehicleId:eq.id,expectedId:record.id,cells:record.plan.workbookFields,selectedDriverId:record.plan.selectedDriverId,sourceNotes:record.plan.sourceNotes,name:record.plan.sourceFile,fillWarnings:record.plan.fillWarnings})),workspaceProfile()?.name||'관리자');applied=true;}await confirmEquipmentSync();view.querySelector('#sp-common-apply-result').textContent=changes.length+'대 공통 정보 서버 저장 확인 완료 · 이전 기록 보존';button.textContent='반영 완료';await refresh();}catch(e){button.disabled=false;button.textContent=applied?'서버 저장 다시 확인':'확인한 기존 계획서에 공통 정보 반영';throw e;}});
  });
 }
 async function importScreen(){
  if(!canEditPlans())throw Error('관리자 권한이 필요합니다.');let prepared=[],applied=false;
  shell(`<button class="btn btn-ghost" id="sp-back">← 차량 목록</button><div class="sp-card"><h2>1. 파일 선택 → 2. 차량 대조 → 3. 선택한 초안 등록</h2><p class="sp-muted">SDS 원본 양식의 ‘안전작업계획서’ 시트와 H36 차량번호를 사용합니다. 여러 엑셀 파일 또는 ZIP을 선택하세요. 차량 정보와 승인 상태는 변경하지 않습니다. 기존 계획서는 이전 버전으로 보존됩니다.</p><label>엑셀·ZIP 파일 (합계 24MB, 최대 200개 계획서)<input id="sp-files" type="file" multiple accept=".xlsx,.zip"></label><label data-ui-layout="layout-margin-top-14px-c53ea1">등록자 이름<input id="sp-actor" value="${esc(workspaceProfile()?.name||'')}" placeholder="실제 등록자 이름"></label><div class="sp-actions"><button id="sp-preview" class="btn btn-primary">차량 대조 미리보기</button></div><p class="sp-error" data-error role="alert"></p></div><div id="sp-preview-result"></div>`);
  view.querySelector('#sp-back').onclick=run(back);
  view.querySelector('#sp-preview').onclick=run(async()=>{await refresh();prepared=matchPlanImports(await readPlanFiles([...view.querySelector('#sp-files').files]),state.equipment,docs);const valid=prepared.filter(r=>!r.error);view.querySelector('#sp-preview-result').innerHTML=`<div class="sp-card"><h2>등록 가능 ${valid.length}개 · 제외 ${prepared.length-valid.length}개</h2><p class="sp-muted">파일명과 차량번호를 대조하세요. 체크한 파일만 초안으로 저장합니다.</p><div class="sp-scroll"><table><thead><tr><th>선택</th><th>차량 / 파일</th><th>결과</th></tr></thead><tbody>${prepared.map((r,i)=>`<tr><td><input type="checkbox" data-import="${i}" aria-label="${esc(r.plate||r.name)} 등록" ${r.error?'disabled':'checked'}></td><td>${esc(r.plate||'차량 확인 불가')}<br><small>${esc(r.name)}</small></td><td class="${r.error?'sp-error':''}">${esc(r.error||((r.expectedId?'기존 이력 보존 · 새 초안':'신규 초안')+(r.warnings?.length?' / '+r.warnings.join(' / '):'')))}</td></tr>`).join('')}</tbody></table></div><div class="sp-actions"><button class="btn btn-primary" id="sp-apply" ${valid.length?'':'disabled'}>선택한 계획서 초안 등록</button></div><p id="sp-result" role="status"></p></div>`;
   view.querySelector('#sp-apply').onclick=run(async()=>{const b=view.querySelector('#sp-apply');b.disabled=true;try{if(!applied){const selected=[...view.querySelectorAll('[data-import]:checked')].map(c=>prepared[Number(c.dataset.import)]);if(!selected.length)throw Error('등록할 계획서를 선택하세요.');await savePlanDrafts(selected,view.querySelector('#sp-actor').value);applied=true;view.querySelector('#sp-files').disabled=true;view.querySelector('#sp-preview').disabled=true;view.querySelector('#sp-actor').disabled=true;view.querySelectorAll('[data-import]').forEach(c=>c.disabled=true);view.querySelector('#sp-result').textContent=selected.length+'개 초안을 PC에 보관했습니다. 서버 저장을 확인합니다.';}await confirmEquipmentSync();view.querySelector('#sp-result').textContent=supabaseMode()?'선택한 계획서의 서버 저장을 확인했습니다. 차량 목록에서 확인·수정·다운로드할 수 있습니다.':'선택한 계획서를 이 PC에 저장했습니다.';b.textContent='등록 완료';await refresh();}catch(e){b.disabled=false;b.textContent=applied?'서버 저장 다시 확인':'선택한 계획서 초안 등록';throw e;}});
  });
 }
 shell('<div class="sp-card">계획서 자료를 불러오는 중입니다.</div>');observer.observe(view,{childList:true});if(view.parentNode)observer.observe(view.parentNode,{childList:true});
 try{await refresh();if(params?.get('vehicle'))await editor(params.get('vehicle'));else list();}catch(e){shell(`<div class="sp-alert">${esc(e.message)}</div>`);}
}
