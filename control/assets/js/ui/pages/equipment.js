import {downloadButton,bindDownload} from '../fleet-list.js';
import {mountFleetReview} from '../fleet-review.js';
import {dispatchEditor,editOperational} from './dispatch-edit.js';
import {directoryOrder} from '../../core/directory-sort.js';
import {matchMany} from '../../core/multi-search.js';
import {cleanRegistrationFields,registrationValues} from '../../core/vehicle-registration.js';
import {directoryPhotoField,bindDirectoryPhoto} from '../directory-photo-field.js';
import {openFleetIntegrity} from '../fleet-integrity-view.js';
import {openChangeHistory} from '../fleet-change-view.js';
import {affiliation} from '../../core/fleet-lifecycle.js';
import {crewHistoryView} from '../crew-history-view.js';
import {ensureWorkspaceStores,workspaceStoresReady} from '../../core/supabase-cloud.js';
import {operationProfileFields,readOperationProfile,operationBadge} from '../operation-profile-fields.js';
import {OPERATIONS,departmentMatch} from '../../core/operation-profile.js';
import {SAFETY_COUNTS,equipmentSafetyValues} from '../../core/equipment-safety.js';
import {equipmentSafetyFields,readEquipmentSafety} from '../equipment-safety-fields.js';
import {createFleetLinks} from '../../core/operating-status.js';
import {workspaceProfile} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {openOcrVehicles} from './ocr-vehicles.js';
import {serviceEditor,bindServiceEditor,openEquipmentCard,confirmEquipmentSync} from './equipment-card.js';
import {canManageEquipment} from '../../core/equipment-service-store.js';
import {equipmentAlerts} from '../../core/equipment-management.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {vehicleSafetyBlock} from '../../core/vehicle-safety-policy.js';
import { EQUIPMENT_STRUCTURES, CAPACITY_CATEGORIES, equipmentStructure, capacityCategory, capacityLabel, capacityFromSelection } from '../../core/equipment-policy.js';
import { openFleetManager } from './drivers.js';
import { fleetClass } from '../../core/fleet.js';
import {
  $, esc, icon, nf, num, normalizePlate, openModal, confirmBox, toast, exportXlsx, debounce, todayStr, diffDays, ddayLabel, dday, addDays,
} from '../../core/utils.js';
import { state, saveEquipment, deleteEquipment, importEquipmentFromSafety } from '../../core/data.js';
import {safetyFleet,savedPlanDescription} from '../../core/safety-fleet.js';
import { safetySummary } from '../../core/safety.js';
import { pageHead, searchInput, kpi, sectionHead, banner, field } from '../components.js';
import { optionList } from '../../core/utils.js';


const TYPES = EQUIPMENT_STRUCTURES;

export default function renderEquipment(view,ctx={}) {
  const fleetLinks=createFleetLinks(state.drivers,state.equipment);
  const editable=canManageEquipment(), planAccess=!supabaseMode()||!dispatchEditor()&&canOpenPage(workspaceProfile()?.role,'vehicle-safety');
  const canCases=supabaseMode()&&['admin','dispatch','safety'].includes(workspaceProfile()?.role);
  const cases=id=>import('./vehicle-admin.js').then(m=>{if(view.isConnected)m.openVehicleAdmin(state.equipment,id);}).catch(e=>toast(e.message,'error'));
  let filteredRows=[];
  const ui = { q: ctx.params?.get('q')||new URLSearchParams(location.hash.split('?')[1]).get('q')||'', status: '', structure:'', capacity:'', attention:'',operation:'' };
  let safetyReady=!supabaseMode()||workspaceStoresReady(['safety']);
  const summaries=new Map(),planLabels=new Map();
  const safetyFor=e=>summaries.get(e.id);
  function indexInspections(){
    const surveys=new Map(state.safety.map(row=>[row.id,row]));
    summaries.clear();planLabels.clear();
    for(const row of safetyFleet(state.equipment,state.safety,state.drivers,undefined,planAccess?state.vehicleSafetyDocuments:[])){
      if(row.savedPlan)planLabels.set(row.equipmentId,savedPlanDescription(row.savedPlan));
      if(row.equipmentId&&!row.noSafetyRecord)summaries.set(row.equipmentId,{row,sum:safetySummary(row),survey:surveys.get(row.safetyRecordId)});
    }
  }
  if(safetyReady)indexInspections();
  const attentionCount=()=>Array.from(summaries.values()).filter(entry=>entry.sum.attention>0).length;
  const safetyNotice=()=>{
    if(!safetyReady)return '<button class="btn btn-ghost" type="button" data-load-inspections>안전점검 · 계획서 현황 불러오기</button>';
    const count=attentionCount();
    return count?banner('Tesla 안전점검에서 확인·조치가 필요한 차량이 <b>'+count+'대</b> 있습니다. <a class="link" href="#/safety" data-link>안전점검 열기 →</a>','warn'):'';
  };
  const expiring = state.equipment.filter((e) => {
    const a = dday(e.insuranceExpiry), b = dday(e.inspectionExpiry);
    return (a !== null && a <= 30) || (b !== null && b <= 30);
  });

  view.innerHTML = `
    ${pageHead('장비 관리', '차량번호로 관리 카드를 열고, 차량 정보 수정에서 소속·적재·검사·운행 정보를 입력합니다.', `

      ${editable&&supabaseMode()?'<button class="btn btn-primary" id="fleet-documents">전자서류 보관함 · 일괄 등록</button>':''}
      ${editable?'<button class="btn btn-ghost" id="btn-master-workbook">표준 엑셀 일괄 등록</button>':''}
      ${canCases?'<button class="btn btn-primary" id="vehicle-admin">대관업무</button>':''}
      ${canCases?'<button class="btn btn-primary" id="district-contracts">구청 점검 · 운수종사자 계약 현황</button>':''}
      ${editable?'<button class="btn btn-ghost" id="equipment-changes">장비 변경 이력</button>':''}<button class="btn btn-primary" id="btn-add">${icon('plus')} 차량 추가</button>
      ${downloadButton('equipment')}
      <button class="btn btn-ghost" id="btn-ocr-vehicles">등록증 OCR · 장비정보</button>
      ${editable?'<button class="btn btn-ghost" id="btn-registry">등록원부 한 대 확인</button> <button class="btn btn-ghost" id="btn-registry-batch">등록원부 PDF 일괄 대조</button>':''}
      ${editable?'<button class="btn btn-ghost" id="btn-directory">기사·차량 통합 검색 및 조직도</button>':''}
      <details class="ops-tools"><summary class="btn btn-ghost">안전·명단·엑셀</summary><div class="ops-tools-list">
      ${editable?'<button class="btn btn-primary" id="btn-fleet-integrity">기사·차량 연계 점검</button>':''}
      ${planAccess?'<a class="btn btn-primary" href="#/vehicle-safety?plans=1" data-link>차량별 안전작업계획서</a>':''}
      ${planAccess?'<button class="btn btn-primary" id="btn-tesla-pool">안전관리 현황 · 완료 차량 엑셀</button>':''}
      <button class="btn btn-ghost" id="btn-fleet-import">${icon('upload')} 운영현황 엑셀 반영</button>
      ${editable?'<button class="btn btn-ghost" id="btn-safety-counts">안전장치 수량 엑셀 반영</button>':''}
      <a class="btn btn-ghost" href="#/safety" data-link>${icon('shield')} 안전점검</a>
      <button class="btn btn-ghost" id="btn-safety-import">${icon('download')} 안전차량 반영</button>
      <button class="btn btn-ghost" id="btn-export">${icon('download')} 내보내기</button></div></details>`)}
    <div class="grid grid-4 layout-margin-bottom-14px-42a6ce">
      ${kpi({ label: '등록 차량', value: nf(state.equipment.length), unit: '대', iconName: 'truck', foot: `가동 <b>${nf(state.equipment.filter((e) => e.status === 'active').length)}</b>대 · <button type="button" class="row-detail" id="equipment-pending">상태 확인 ${nf(state.equipment.filter(e=>e.status==='pending').length)}대</button>` })}
      ${kpi({ label: '총 적재 능력', value: nf(state.equipment.reduce((s, e) => s + (num(e.capacity) || 0), 0)), unit: '대', iconName: 'grid', foot: `1회 기준 합계 · <button type="button" class="row-detail" id="equipment-unset">미설정 ${nf(state.equipment.filter(e=>capacityCategory(e.capacity)==='unset').length)}대</button>` })}
      ${kpi({ label: '만료 임박', value: nf(expiring.length), unit: '대', iconName: 'warning', tone: expiring.length ? 'warn' : 'good', foot: '보험·검사 30일 이내' })}
      ${kpi({ label: '정비·휴차', value: nf(state.equipment.filter((e) => ['maintenance','idle'].includes(e.status)).length), unit: '대', iconName: 'clock', foot: '가배차에서 제외' })}
    </div>
    ${expiring.length ? banner(`보험·검사가 30일 이내인 차량이 <b>${expiring.length}대</b> 있습니다. 만료 전 갱신해 주세요.`, 'warn') : ''}
    ${editable&&supabaseMode()&&expiring.some(e=>!e.retiredKind)?'<p><button class="btn btn-sm" id="fleet-documents-due">만료·30일 이내 서류 확인 →</button></p>':''}
    <div data-inspection-note role="status">${safetyNotice()}</div>
    <div class="toolbar layout-margin-bottom-12px-b56987">
      ${searchInput('f-q', '차량번호·모델·기사 검색',ui.q)}
      <select class="select select-sm" id="f-operation" aria-label="주력·지원 운영 부서"><option value="">전체 운영 부서</option>${Object.entries(OPERATIONS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select><select class="select select-sm" id="f-status">
        <option value="">전체 상태</option>
        <option value="pending">상태 확인 필요</option><option value="active">가동</option>
        <option value="maintenance">정비</option>
        <option value="idle">휴차</option>
      </select>
      <select class="select select-sm" id="f-structure" aria-label="장비 구조·용도 필터"><option value="">전체 장비 구조·용도</option>${TYPES.map(t=>`<option>${t}</option>`).join('')}<option value="unknown">구조 확인 필요</option></select>
      <select class="select select-sm" id="f-capacity" aria-label="적재량 필터"><option value="">전체 적재량</option>${CAPACITY_CATEGORIES.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}<option value="unset">미설정</option><option value="review">기존 적재량 확인 필요</option></select>
      <div data-ui-layout="layout-flex-1-83725d"></div>
      ${editable?'<select class="select select-sm" id="f-attention" aria-label="장비 확인 사항"><option value="">전체 확인 사항</option><option value="structure">사고 후 구조 중점 점검</option><option value="overdue">보험·검사 만료</option><option value="due">30일 이내 만료</option><option value="unknown">정보 확인 필요</option></select>':''}
      <span class="small muted" id="cnt"></span>
    </div>
    <div class="table-wrap">
      <div class="table-scroll">
        <table class="data">
          <thead><tr><th>차량번호</th><th>장비 구조·용도 / 모델</th><th class="num">적재량 구분</th><th>배정 기사</th><th>보험 만료</th><th>검사 만료</th><th>안전점검</th><th>상태</th><th data-ui-layout="layout-width-44px-d1caea"></th></tr></thead>
          <tbody id="tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  if(!editable){for(const id of ['btn-ocr-vehicles','btn-fleet-import','btn-safety-import','btn-add'])view.querySelector('#'+id)?.setAttribute('hidden','');}
  if(!editable){view.querySelectorAll('.kpi')[2]?.setAttribute('hidden','');}
  const openDocs=filter=>import('../fleet-documents.js').then(m=>m.openFleetDocuments('',filter)).catch(e=>toast(e.message,'error'));
  view.querySelector('#fleet-documents')?.addEventListener('click',()=>openDocs(''));
  view.querySelector('#fleet-documents-due')?.addEventListener('click',()=>openDocs('due'));
  view.querySelector('#vehicle-admin')?.addEventListener('click',()=>cases(''));
  view.querySelector('#district-contracts')?.addEventListener('click',()=>import('./district-contract-view.js').then(m=>m.openDistrictContracts()).catch(e=>toast(e.message,'error')));
  view.querySelector('#btn-directory')?.addEventListener('click',()=>import('./fleet-directory.js').then(m=>m.openFleetDirectory()).catch(e=>toast(e.message,'error')));
  view.querySelector('#btn-fleet-integrity')?.addEventListener('click',()=>openFleetIntegrity().catch(e=>toast(e.message,'error')));
  view.querySelector('#btn-tesla-pool')?.addEventListener('click',()=>import('../tesla-pool-export.js').then(m=>m.openTeslaPoolExport()).catch(e=>toast(e.message,'error')));
  view.querySelector('#btn-registry-batch')?.addEventListener('click',()=>import('../registry-batch.js').then(m=>m.openRegistryBatch(()=>renderEquipment(view))).catch(e=>toast(e.message,'error')));
  view.querySelector('#btn-registry')?.addEventListener('click',()=>openOcrVehicles({documentType:'registry',onSaved:()=>renderEquipment(view)}).catch(e=>toast(e.message,'error')));
  $('#btn-ocr-vehicles').onclick = () => {if(editable)openOcrVehicles({onSaved:()=>renderEquipment(view)}).catch(e=>toast(e.message,'error'));};
  const renderRows = () => {
    const q = ui.q.trim().toLowerCase();
    let rows = state.equipment.filter(e=>departmentMatch(e,ui.operation)).filter((e) => !ui.status || e.status === ui.status);
    if(ui.structure)rows=rows.filter(e=>ui.structure==='unknown'?!equipmentStructure(e):equipmentStructure(e)===ui.structure);
    if(ui.capacity)rows=rows.filter(e=>capacityCategory(e.capacity)===ui.capacity);
    const structuralIncidents=new Set(state.incidents.filter(i=>i.structureEquipmentId&&i.status!=='closed').map(i=>i.structureEquipmentId));
    if(ui.attention)rows=rows.filter(e=>equipmentAlerts(e,todayStr()).some(a=>a.level===ui.attention)||(ui.attention==='structure'&&structuralIncidents.has(e.id)));
    if (q) rows = rows.filter((e) => matchMany(`${e.plateNo} ${e.model} ${e.driverName} ${fleetLinks.vehicle(e).name} ${equipmentStructure(e)}`.toLowerCase(), q));
    rows=directoryOrder(rows,e=>e.plateNo,e=>e.driverName);
    filteredRows=rows;
    $('#cnt').textContent = `${rows.length}대`;
    const tbody = $('#tbody');
    if (!rows.length) {
      const message=state.equipment.length?'조회 조건에 맞는 차량 정보가 없습니다. 검색어나 필터를 변경하세요.':'등록된 차량 정보가 없습니다.';
      tbody.innerHTML=`<tr><td colspan="9"><div class="empty">${message}</div></td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((e) => {
      const ins = dday(e.insuranceExpiry), insp = dday(e.inspectionExpiry);
      const saf = safetyFor(e),linked=fleetLinks.vehicle(e);
      const fleet=fleetClass(e,[],state.settings.fleet);
      const roster=fleet.source||e.sourceRoster;
      return `<tr class="clickable" data-id="${esc(e.id)}">
        <td><button class="btn btn-sm btn-ghost" data-card="${esc(e.id)}" aria-label="${esc(e.plateNo)} 관리 카드">${esc(e.plateNo)}</button>${canCases?'<button type="button" class="btn btn-sm btn-ghost" data-case-id="'+esc(e.id)+'" aria-label="'+esc(e.plateNo)+' 대관업무">대관업무</button>':''}<div data-ui-layout="layout-margin-5px-0-de6aed">${operationBadge(e)} ${structuralIncidents.has(e.id)?'<span class="badge amber">사고 구조 점검 대상</span>':''}</div><div class="tiny muted">${esc(e.memo || '')}</div>${editable?equipmentAlerts(e,todayStr()).map(a=>`<div class="tiny ${a.level==='overdue'?'text-danger':'muted'}">${esc(a.label)}</div>`).join(''):''}</td>
        <td><div class="small">${esc(equipmentStructure(e)||'구조 확인 필요')}</div><div class="tiny muted">원본 참고: ${esc(e.model || '-')}</div>${(e.year||roster?.vehicleYear)?`<div class="tiny muted">연식 ${esc(e.year||roster.vehicleYear)}</div>`:''}<div class="small strong">${esc(fleet.label)}</div></td>
        <td class="num">${esc(capacityLabel(e.capacity))}${capacityCategory(e.capacity)==='7plus'?`<div class="tiny muted">실제 한도 ${nf(e.capacity)}대</div>`:''}</td>
        <td>${linked.name?`<a data-fleet-link class="link" href="#/drivers?q=${encodeURIComponent(linked.name)}">${esc(linked.name)}</a>`:'<span class="muted small">미배정</span>'}${linked.issues.map(message=>`<div class="op-link-warning">${esc(message)}</div>`).join('')}</td>
        <td>${ins === null ? '<span class="muted small">-</span>' : `<span class="badge ${ins < 0 ? 'red' : ins <= 30 ? 'amber' : 'gray'}">${ins < 0 ? `${Math.abs(ins)}일 경과` : `${ins}일 남음`}</span><div class="tiny muted">${esc(e.insuranceExpiry)}</div>`}</td>
        <td>${insp === null ? '<span class="muted small">-</span>' : `<span class="badge ${insp < 0 ? 'red' : insp <= 30 ? 'amber' : 'gray'}">${insp < 0 ? `${Math.abs(insp)}일 경과` : `${insp}일 남음`}</span><div class="tiny muted">${esc(e.inspectionExpiry)}</div>`}</td>
        <td>${saf ? `<span class="badge ${saf.sum.status === 'risk' ? 'red' : saf.sum.status === 'ok' ? 'green' : 'amber'}" title="${esc(saf.row.company || '')}">${esc(saf.sum.label)}</span><div class="tiny muted">${saf.sum.completion}% 완료</div>` : (safetyReady?'점검 미입력':'점검 조회 전')}</td>
        <td><span class="badge ${e.status === 'active' ? 'green' : e.status === 'maintenance' ? 'amber' : 'gray'}">${e.status === 'active' ? '가동' : e.status === 'maintenance' ? '정비' : e.status === 'pending' ? '확인 필요' : '휴차'}</span></td>
        <td>${planAccess?`<a class="btn btn-sm btn-ghost" data-vehicle-safety href="#/vehicle-safety?plans=1&vehicle=${encodeURIComponent(e.id)}" data-link>계획서 확인·다운로드</a><div class="tiny muted">${esc(safetyReady?(planLabels.get(e.id)||'저장된 계획서 없음'):'계획서 조회 전')}</div>`:''}${vehicleSafetyBlock(e,todayStr())?`<span class="badge red" title="${esc(vehicleSafetyBlock(e,todayStr()))}">안전 확인 필요</span>`:''}<button type="button" class="btn btn-sm btn-ghost" data-edit="${esc(e.id)}" aria-label="${esc(e.plateNo)} 차량 정보 수정">차량 정보 수정</button></td>
      </tr>`;
    }).join('');
    tbody.querySelectorAll('[data-fleet-link]').forEach(a=>a.addEventListener('click',e=>e.stopPropagation()));
    tbody.querySelectorAll('[data-vehicle-safety]').forEach(a=>a.addEventListener('click',e=>e.stopPropagation()));
    tbody.querySelectorAll('[data-case-id]').forEach(b=>b.onclick=event=>{event.stopPropagation();cases(b.dataset.caseId);});
    tbody.querySelectorAll('[data-card]').forEach(button=>button.onclick=async event=>{event.stopPropagation();try{await openEquipmentCard(state.equipment.find(e=>e.id===button.dataset.card));}catch(e){toast(e.message,'error');}});
    if(!editable&&!dispatchEditor())tbody.querySelectorAll('[data-edit]').forEach(button=>button.hidden=true);
    tbody.querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = event => {
      const e = state.equipment.find((x) => x.id === tr.dataset.id);
      if (e) {if(event.target.closest("[data-edit]")&&(editable||dispatchEditor()))openEditor(e);else openEquipmentCard(e).catch(error=>toast(error.message,'error'));}
    });
  };

  async function prepareInspections(){
    if(!safetyReady){
      const note=view.querySelector('[data-inspection-note]');
      try{
        note.textContent='안전점검 · 계획서 조회 중…';
        await ensureWorkspaceStores(['safety']);
        if(!note.isConnected)return false;
        if(!safetyReady){indexInspections();safetyReady=true;note.innerHTML=safetyNotice();renderRows();}
      }catch(error){
        if(note.isConnected){note.innerHTML=safetyNotice();toast(error.message,'error');}
        return false;
      }
    }
    return true;
  }
  view.querySelector('[data-inspection-note]').onclick=event=>{
    if(event.target.closest('[data-load-inspections]'))void prepareInspections();
  };
  for(const button of view.querySelectorAll('.ops-tools button,#btn-master-workbook,#btn-directory,#btn-ocr-vehicles,#btn-registry,#btn-registry-batch,#district-contracts')){
    button.addEventListener('click',async event=>{
      if(safetyReady)return;
      event.stopImmediatePropagation();
      button.disabled=true;
      try{if(await prepareInspections()&&button.isConnected){button.disabled=false;button.click();}}
      finally{button.disabled=false;}
    },true);
  }
  async function openEditor(e = null, incoming = null) {
    if(dispatchEditor())return editOperational('equipment',e);
    if(!await prepareInspections())return;
    if(e){e=state.equipment.find(item=>item.id===e.id);if(!e)return toast('차량 목록을 다시 조회하세요.','warn');}
    if(!editable)return toast('장비 정보 변경은 관리자에게 요청하세요.','warn');
    const d = e || { plateNo: incoming?.vehicleNo || '', type: '', structure:'', model: '', capacity: 0, driverId: '', driverName: '', insuranceExpiry: '', inspectionExpiry: '', status: 'pending', memo: '' };
    const saf = e ? safetyFor(e) : null;
    const registration=registrationValues(d);
    const fleetFields=[['company','운송사'],['ownership','소속 구분'],['upfitter','특장업체'],['replacePlan','교체 예정']];
    const initial=Object.fromEntries(fleetFields.map(([key])=>[key,String(d[key]??saf?.survey?.[key]??'')]));
    const modelYear=String(registration.year||(!Object.hasOwn(d,'year')?(d.sourceRoster?.vehicleYear||saf?.survey?.year||''):''));
    const surveyTonnes=Number(saf?.survey?.tonnage);
    const loadKg=registration.maxLoadKg||(!Object.hasOwn(d,'maxLoadKg')&&!Object.hasOwn(d.registration?.fields||{},'maxLoadKg')&&surveyTonnes>0?surveyTonnes*1000:'');
    const made=String(registration.manufacturedAt??'');
    let preparing=false,editor;
    openModal({canDismiss:()=>{
      if(!preparing)return true;
      // Keep the original controls available in case local validation or the photo upload fails.
      editor.style.display='none';
      return false;
    },
      title: e ? '차량 수정' : '차량 추가',
      sub: incoming?`배정 기사 ${incoming.name} · ${e?'기존 차량':'신규 차량'}${e?.driverName?' · 현재 기사 '+e.driverName:''} · 차량 저장 시 반영됩니다.`:'장비 구조·용도와 적재량을 별도로 관리합니다. 원본 톤급은 참고 정보로 보존합니다.',
      size: 'wide',
      body: `${saf ? `<div class="insight layout-margin-bottom-12px-b56987">${icon('shield')}<div><b>안전점검 연동</b> · ${esc(saf.row.company || '')} · ${esc(saf.sum.label)} · 완료율 ${saf.sum.completion}% <a class="link" href="#/safety?plate=${encodeURIComponent(d.plateNo)}" data-link>상세 →</a></div></div>` : ''}<div class="form-grid">
        ${field('차량번호', `<input class="input" id="e-plate" value="${esc(d.plateNo)}" placeholder="경기12가3456">`, { req: true })}
        <label class="check"><input type="checkbox" id="e-port-primary" ${d.portPrimary?'checked':''}> 항작업 주력 화물차량</label>
        ${fleetFields.map(([key,label])=>field(label,`<input class="input" id="e-${key}" maxlength="200" value="${esc(initial[key])}">`)).join('')}
        ${field('장비 구조·용도', `<select class="select" id="e-type"><option value="">확인 필요</option>${TYPES.map((t) => `<option ${t === equipmentStructure(d) ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
        ${field('상품차 적재 가능 대수', `<select class="select" id="e-capacity-category"><option value="unset">미설정</option>${CAPACITY_CATEGORIES.map(([v,l])=>`<option value="${v}" ${v===capacityCategory(d.capacity)?'selected':''}>${l}</option>`).join('')}${capacityCategory(d.capacity)==='review'?'<option value="review" selected>기존 적재량 유지 · 분류 확인 필요</option>':''}</select>`)}
        <div id="e-capacity-actual-wrap" ${capacityCategory(d.capacity)==='7plus'?'':'hidden'}>${field('실제 적재 가능 대수 (7대 이상)', `<input class="input" type="number" id="e-cap" min="7" max="50" step="1" value="${Number(d.capacity)>=7?d.capacity:''}" placeholder="예: 8">`)}<p class="small muted">배차 한도는 실제 대수로 적용합니다.</p></div>
        ${field('배정 기사', `<input class="input" id="e-driver-search" type="search" aria-label="배정 기사 검색" placeholder="기사 이름 또는 차량번호 검색" autocomplete="off" aria-controls="e-driver"><p class="tiny muted layout-margin-6px-0-5c2df3">이름순 정렬 · 한글 가나다 / 영문 ABC</p><select class="select" id="e-driver" size="5" data-ui-layout="layout-height-auto-67b582" aria-label="배정 기사 선택" aria-describedby="e-driver-count"></select><p class="tiny muted" id="e-driver-count" role="status" data-ui-layout="layout-margin-6px-0-5c2df3"></p>`)}
        ${field('운영 종료',`<select class="select" id="e-retire">${optionList(['매각','대폐차'].map(v=>({value:v,label:v})),d.retiredKind,'운영 중')}</select>`)}
        ${field('대체 전 장비',`<select class="select" id="e-replaces">${optionList(state.equipment.filter(v=>v.retiredKind==='대폐차'&&v.id!==d.id).map(v=>({value:v.id,label:v.plateNo+' · '+(v.model||'')})),d.replacesEquipmentId,'해당 없음')}</select>`)}
        ${field('운행 상태', `<select class="select" id="e-status"><option value="pending" ${d.status === 'pending' ? 'selected' : ''}>확인 필요</option><option value="active" ${d.status === 'active' ? 'selected' : ''}>가동</option><option value="maintenance" ${d.status === 'maintenance' ? 'selected' : ''}>정비</option><option value="idle" ${d.status === 'idle' ? 'selected' : ''}>휴차</option></select>`)}
        ${directoryPhotoField('차량 사진')}
      <div class="field full"><details id="e-crew-details"><summary><b>기사·번호·운영 종료 변경일과 사유</b></summary><label>승무 변경일<input class="input" id="e-crew-date" type="date" value="${todayStr()}" max="${todayStr()}"></label><label>변경 사유<input class="input" id="e-crew-reason" maxlength="500" placeholder="차량 교체, 매입, 대체 승무 등"></label><p class="small muted">선택한 기사의 기존 차량 연결도 함께 정리하고 이력을 보존합니다. 과거 배차와 제출한 계획서는 유지됩니다.</p></details></div>${operationProfileFields(d)}</div>${crewHistoryView(d.crewHistory)}
      <details class="ops-fields" ${e?'open':''}><summary>차량 제원·보험·검사</summary><div class="form-grid">
        ${field('제작연월', `<input class="input" id="e-made" value="${esc(made)}" placeholder="YYYY-MM" maxlength="10">`)}
        ${field('연식 (모델연도)', `<input class="input" id="e-year" value="${esc(modelYear)}" placeholder="YYYY" maxlength="10">`)}
        ${field('제작사명', `<input class="input" id="e-manufacturer" aria-label="제작사명" maxlength="120" value="${esc(d.manufacturer??d.registration?.fields?.manufacturer??d.sourceRoster?.manufacturer??'')}" placeholder="예: 현대자동차, 타타대우, 볼보">`)}
        ${field('모델 / 원본 참고 제원', `<input class="input" id="e-model" value="${esc(registration.model)}" placeholder="현대 파비스 등 원본 모델·제원">`)}
        ${field('가능 상품분류 (쉼표 구분)', `<input class="input" id="e-classes" value="${esc((d.supportedClasses || []).join(', '))}" placeholder="세단, SUV">`)}
        ${field('최대 적재중량 (kg)', `<input class="input" type="number" id="e-loadkg" min="0" step="any" value="${esc(loadKg)}">`)}
        ${field('보험 만료일', `<input class="input" type="date" id="e-ins" value="${esc(d.insuranceExpiry)}">`)}
        ${field('검사 만료일', `<input class="input" type="date" id="e-insp" value="${esc(registration.inspectionExpiry)}">`)}
        ${field('메모', `<textarea class="textarea" id="e-memo" placeholder="정비 이력, 특이사항">${esc(d.memo)}</textarea>`, { full: true })}
</div></details>
      <details class="ops-fields" ${e?'open':''}><summary>안전장치·정비 점검 입력</summary>${equipmentSafetyFields(d,saf?.survey)}</details>${e?serviceEditor():''}<p id="e-save-status" role="status" aria-live="polite" data-ui-layout="layout-white-space-pre-wrap-092af9"></p>`,
      foot: `${e ? '<button class="btn btn-danger" id="e-del" data-ui-layout="layout-margin-right-auto-b01451">삭제</button>' : ''}<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="e-save">저장</button>`,
      onMount(el, close) {
        editor=el;
        if(e)bindServiceEditor(el,e);
        if(ctx.params?.get('focusCounts')==='1')el.querySelector('[name="safety-stopperCount"]')?.focus();
        const selectedPhoto=bindDirectoryPhoto(el,e);
        let applied=false;
        const driverSelect=el.querySelector('#e-driver'),driverSearch=el.querySelector('#e-driver-search');
        const driverOrder=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
        const drivers=[...state.drivers].sort((a,b)=>driverOrder.compare(a.name||'',b.name||'')||driverOrder.compare(a.vehicleNo||'',b.vehicleNo||'')||String(a.id).localeCompare(String(b.id)));
        const searchKey=value=>String(value||'').normalize('NFC').replace(/\s+/g,'').toLocaleLowerCase();
        let selectedDriverId=incoming?.id||d.driverId||'';
        const renderDrivers=()=>{
          const q=driverSearch.value.trim(),matches=drivers.filter(x=>!q||matchMany([x.name,x.vehicleNo].join(' '), q));
          const current=drivers.find(x=>x.id===selectedDriverId);
          const keep=selectedDriverId&&!matches.some(x=>x.id===selectedDriverId)?`<optgroup label="현재 선택 유지"><option value="${esc(selectedDriverId)}" selected>${esc(current?`${current.name} (${current.vehicleNo||'차량 미지정'})`:`${d.driverName||'기존 기사'} (명부 연결 확인 필요)`)}</option></optgroup>`:'';
          driverSelect.innerHTML=optionList(matches.map(x=>({value:x.id,label:[x.name,affiliation(x),x.vehicleNo||'차량 미지정',String(x.phone||'').slice(-4)].filter(Boolean).join(' · ')})),selectedDriverId,'미배정')+keep;
          driverSelect.value=selectedDriverId;
          el.querySelector('#e-driver-count').textContent=`${q?'검색 결과':'전체'} ${matches.length}명`+(q&&!matches.length?' · 일치하는 기사가 없습니다.':'')+(keep?' · 기존 선택을 유지합니다.':'');
        };
        driverSearch.oninput=renderDrivers;
        driverSelect.onchange=()=>{selectedDriverId=driverSelect.value;el.querySelector('#e-crew-details').open=selectedDriverId!==(d.driverId||'');renderDrivers();};
        for(const id of ['e-plate','e-retire'])el.querySelector('#'+id).addEventListener('change',()=>{el.querySelector('#e-crew-details').open=true;});
        renderDrivers();
        if(incoming&&selectedDriverId!==(d.driverId||''))el.querySelector('#e-crew-details').open=true;
        el.querySelector('#e-capacity-category').onchange=()=>{el.querySelector('#e-capacity-actual-wrap').hidden=el.querySelector('#e-capacity-category').value!=='7plus';};
        el.querySelector('#e-save').onclick = async () => {
          const button=el.querySelector('#e-save'),saveStatus=el.querySelector('#e-save-status');if(button.disabled)return;preparing=!applied;button.disabled=true;saveStatus.textContent='입력 내용 확인 중…';
          try{
          if(!applied){
          const plateNo = el.querySelector('#e-plate').value.trim();
          if (!plateNo) throw Error('차량번호를 입력하세요.');
          const structure=el.querySelector('#e-type').value;if(!TYPES.includes(structure)&&!(e&&!structure&&!equipmentStructure(e)))throw Error('장비 구조·용도를 선택하세요.');
          let capacity;try{capacity=capacityFromSelection(el.querySelector('#e-capacity-category').value,el.querySelector('#e-cap').value,d.capacity);}catch(error){throw error;}
          const driverId = el.querySelector('#e-driver').value;
          const driver = state.drivers.find((x) => x.id === driverId);
          const changed={};
          for(const [key] of fleetFields){
            const value=el.querySelector('#e-'+key).value.trim();
            if(value!==initial[key])changed[key]=value;
          }
          for(const [key,id,old] of [['manufacturedAt','e-made',made],['year','e-year',modelYear]]){
            const value=el.querySelector('#'+id).value.trim();
            if(value!==old)changed[key]=value?cleanRegistrationFields({[key]:value})[key]:'';
          }
          const weight=el.querySelector('#e-loadkg');
          if(!weight.validity.valid)throw Error('최대 적재중량을 kg 단위로 확인하세요.');
          if(weight.value!==String(loadKg))changed.maxLoadKg=Number(weight.value)===0?0:cleanRegistrationFields({maxLoadKg:weight.value}).maxLoadKg;
          const expiry=el.querySelector('#e-insp').value;
          if(expiry!==registration.inspectionExpiry&&expiry&&registration.inspectionStart&&expiry<registration.inspectionStart)throw Error('검사 만료일은 검사 시작일 이후여야 합니다.');
          await saveEquipment({
            ...(e || {}), ...changed,
            equipmentSafety:readEquipmentSafety(el),operationProfile:readOperationProfile(el),
            plateNo,portPrimary:el.querySelector('#e-port-primary').checked,
            structure, type:structure==='세이프티로더'?'세이프티로더':'카캐리어',
            manufacturer:el.querySelector('#e-manufacturer').value.trim(),
            model: el.querySelector('#e-model').value.trim(),
            capacity,
            supportedClasses: el.querySelector('#e-classes').value.split(',').map(s=>s.trim()).filter(Boolean),
            retiredKind:el.querySelector('#e-retire').value,replacesEquipmentId:el.querySelector('#e-replaces').value,driverId,crewChange:{effectiveDate:el.querySelector('#e-crew-date').value,reason:el.querySelector('#e-crew-reason').value.trim()},
            driverName: driver?.name || (driverId===(d.driverId||'')?d.driverName||'':''),
            status: el.querySelector('#e-status').value,
            insuranceExpiry: el.querySelector('#e-ins').value,
            inspectionExpiry: expiry,
            memo: el.querySelector('#e-memo').value.trim(),
          },await selectedPhoto());
          applied=true;preparing=false;
          for(const field of el.querySelectorAll('input,textarea,select,#e-del'))field.disabled=true;
          el.querySelector('.modal-foot [data-close]').textContent='닫기';
          if(el.style.display==='none')close();
          }
          saveStatus.textContent='입력 내용을 이 브라우저에 보관했습니다. 이 창을 닫아도 서버 저장 확인을 계속합니다.';
          await confirmEquipmentSync();
          const refreshList=el.isConnected||(!document.querySelector('#modal-root > *')&&view.querySelector('#btn-ocr-vehicles'));
          close();
          toast(supabaseMode()?'차량 정보의 서버 저장을 확인했습니다. 안전작업계획서는 최신정보를 반영한 뒤 다시 저장하세요.':'차량 정보를 이 PC에 저장했습니다.', 'success',8000);
          if(refreshList&&view.querySelector('#btn-ocr-vehicles'))renderEquipment(view);
          }catch(error){
            if(!applied)el.style.display='';
            saveStatus.textContent=error.message;saveStatus.style.color='var(--danger,#b42318)';
            toast(error.message,'error',8000);button.textContent=applied?'서버 저장 다시 확인':'저장';
          }finally{preparing=false;button.disabled=false;}
        };
        if (e) el.querySelector('#e-del').onclick = async () => {
          if (!(await confirmBox(`${e.plateNo} 차량을 삭제할까요?`, { title: '차량 삭제', ok: '삭제', danger: true }))) return;
          try{if(supabaseMode())await ensureWorkspaceStores(['dispatch','assignments','drivers','safety','meta']);await deleteEquipment(e.id);await confirmEquipmentSync();}catch(error){return toast(error.message,'error',8000);}
          close();
          toast('삭제했습니다.', 'success');
          renderEquipment(view);
        };
      },
    });
  }

  $('#btn-fleet-import').onclick=()=>openFleetManager(()=>renderEquipment(view),{registerMissing:true});
  view.querySelector('#btn-safety-counts')?.addEventListener('click',()=>import('./equipment-count-import.js').then(m=>m.openCountImport()).catch(e=>toast(e.message,'error')));
  $('#btn-safety-import').onclick = () => {
    const companies = [...new Set(state.safety.map((r) => r.company).filter(Boolean))];
    const active = state.safety.filter((r) => r.active);
    openModal({
      title: '안전점검 차량을 운송차량에 반영',
      sub: '안전점검 목록의 차량번호를 기준으로 운송차량을 생성합니다. 이미 등록된 차량은 건드리지 않습니다.',
      body: `<div class="form-grid">
        ${field('운송사', `<select class="select" id="si-company">${companies.map((c) => `<option value="${esc(c)}" ${c === 'M&M' ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`)}
        ${field('대상', `<label class="check layout-height-34px-2702c4"><input type="checkbox" id="si-active" checked> 운행 중인 차량만</label>`)}
      </div>
      <div class="insight layout-margin-top-12px-0ee7f6">${icon('info')}<div>현재 안전점검 <b>${nf(state.safety.length)}대</b> · 운행 <b>${nf(active.length)}대</b> · 등록 차량 <b>${nf(state.equipment.length)}대</b>. 차량번호가 같은 기존 운송차량은 유지됩니다.</div></div>`,
      foot: `<button class="btn btn-ghost" data-close>취소</button><button class="btn btn-primary" id="si-go">${icon('check')} 반영</button>`,
      onMount(el, close) {
        el.querySelector('#si-go').onclick = async () => {
          const company = el.querySelector('#si-company').value;
          const onlyActive = el.querySelector('#si-active').checked;
          close();
          const res = await importEquipmentFromSafety(state.safety, { company, onlyActive });
          toast(`안전점검 차량 ${nf(res.created)}대를 운송차량에 등록했습니다.${res.skipped ? ` (${nf(res.skipped)}대 기존 등록)` : ''}`, 'success', 5000);
          renderEquipment(view);
        };
      },
    });
  };
  view.querySelector('#btn-master-workbook')?.addEventListener('click',()=>import('../master-workbook.js').then(m=>m.openMasterWorkbook('equipment',()=>renderEquipment(view,ctx))).catch(e=>toast(e.message,'error')));
  view.querySelector('#equipment-changes')?.addEventListener('click',()=>openChangeHistory(state.equipment,'equipment'));
  if(dispatchEditor())$('#btn-add').hidden=false;
  $('#btn-add').onclick = () => openEditor();
  bindDownload(view,'equipment',state);
  if(editable)mountFleetReview(view,state.equipment,false,row=>openEditor(row),()=>view.querySelector('#btn-ocr-vehicles').click());
  $('#btn-export').onclick = () => {
    const rows = [['차량번호', '장비 구조·용도', '모델 / 원본 참고', '적재량 구분', '실제 적재 가능 대수', '기사', '보험만료', '검사만료', '상태', '메모', ...SAFETY_COUNTS.map(([,label])=>label)]];
    for (const e of filteredRows) {
      const safety=equipmentSafetyValues(e);
      const counts=SAFETY_COUNTS.map(([key])=>safety[key]===''?null:Number(safety[key]));
      rows.push([e.plateNo, equipmentStructure(e), e.model, capacityLabel(e.capacity), e.capacity, e.driverName, e.insuranceExpiry, e.inspectionExpiry, e.status, e.memo, ...counts]);
    }
    exportXlsx({ 운송차량: rows }, 'M&M_운송차량.xlsx');
  };
  $('#f-q').addEventListener('input', debounce((ev) => { ui.q = ev.target.value; renderRows(); }, 180));
  function openEquipmentList(field,value){
    for(const key of ['operation','status','structure','capacity','attention','q']){
      ui[key]=key===field?value:'';
      const input=view.querySelector('#f-'+key);if(input)input.value=ui[key];
    }
    renderRows();
    view.querySelector('#f-'+field).focus();
  }
  $('#equipment-pending').onclick=()=>openEquipmentList('status','pending');
  $('#equipment-unset').onclick=()=>openEquipmentList('capacity','unset');
  $('#f-structure').onchange=e=>{ui.structure=e.target.value;renderRows();};
  $('#f-capacity').onchange=e=>{ui.capacity=e.target.value;renderRows();};
  $('#f-operation').onchange=ev=>{ui.operation=ev.target.value;renderRows();};
  $('#f-status').addEventListener('change', (ev) => { ui.status = ev.target.value; renderRows(); });
  view.querySelector('#f-attention')?.addEventListener('change',event=>{ui.attention=event.target.value;renderRows();});
  renderRows();

  const editId=ctx.params?.get('editVehicle');
  if(editId){
    const equipment=state.equipment.find(item=>item.id===editId);
    history.replaceState(null,'','#/equipment?q='+encodeURIComponent(ui.q));
    if(!editable&&!dispatchEditor())return toast('차량 정보 수정은 관리자에게 요청하세요.','warn');
    if(!equipment)return toast('해당 차량을 찾을 수 없습니다. 차량번호를 확인하세요.','warn');
    openEditor(equipment);
    return;
  }
  const incomingId=ctx.params?.get('linkDriver');
  if(editable&&incomingId){
    const driver=state.drivers.find(item=>item.id===incomingId);
    history.replaceState(null,'','#/equipment');
    if(!driver?.vehicleNo)return toast('기사와 차량번호를 확인하세요.','warn');
    const plate=normalizePlate(driver.vehicleNo);
    const matches=state.equipment.filter(item=>normalizePlate(item.plateNo)===plate);
    if(matches.length>1){ui.q=plate;$('#f-q').value=plate;renderRows();return toast('같은 차량번호가 여러 건입니다. 장비 원장을 확인하세요.','warn');}
    openEditor(matches[0]||null,driver);
  }
}
