import {safetyFleet,latestSavedPlans,savedPlanDescription} from '../../core/safety-fleet.js';
import {crewHistoryView} from '../crew-history-view.js';
import {state} from '../../core/data.js';
import {EQUIPMENT_SAFETY_FIELDS,equipmentSafetyValues} from '../../core/equipment-safety.js';
import {directoryPhotoEnabled,directoryPhotoUrl} from '../../core/directory-photo.js';
import {workspaceProfile} from '../../core/supabase-session.js';
import {canOpenPage} from '../../core/workspace-access.js';
import {esc,nf,openModal,todayStr,toast,exportXlsx} from '../../core/utils.js';
import {equipmentAlerts,EQUIPMENT_STATUS,SERVICE_TYPES} from '../../core/equipment-management.js';
import {equipmentServiceRecords,addEquipmentService,canManageEquipment} from '../../core/equipment-service-store.js';
import {supabaseMode} from '../../core/supabase-session.js';
import {confirmSupabaseSaved,ensureWorkspaceStores} from '../../core/supabase-cloud.js';
import {registrationValues} from '../../core/vehicle-registration.js';
export async function confirmEquipmentSync(){
 if(!supabaseMode())return;
 await confirmSupabaseSaved();
}
import {equipmentStructure} from '../../core/equipment-policy.js';
import {operationLabel} from '../../core/operation-profile.js';
export function serviceEditor(){
 if(!canManageEquipment())return '';
 const input=(name,label,type='text',extra='')=>`<label class="field">${label}<input class="input" name="${name}" type="${type}" ${extra}></label>`;
 return `<details data-ui-layout="layout-margin-top-18px-2bdf8e"><summary><b>정비 이력 추가</b></summary><p class="small muted">현재 등록된 차량에 별도로 저장됩니다. 실제 수행한 작업만 기록하세요. 금액은 부가세 별도 공급가이며, 비워 두면 미입력으로 보존합니다. 기존 이력과 차량 운행 상태는 자동 변경하지 않습니다.</p><form id="equipment-service-form"><div class="form-grid">
   ${input('date','정비일','date',`value="${todayStr()}" max="${todayStr()}" required`)}<label class="field">정비 구분<select class="select" name="kind">${Object.entries(SERVICE_TYPES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
   ${input('vendor','정비 업체','text','maxlength="200"')}${input('odometer','누적 주행거리 (km)','number','min="0" step="1"')}${input('supplyCost','정비 공급가 (원, 부가세 별도)','number','min="0" step="1"')}${input('nextDue','다음 점검 예정일','date')}
   <label class="field full">정비 내용<textarea class="textarea" name="description" required maxlength="2000" placeholder="고장 증상, 실제 작업 및 교환 부품"></textarea></label>
  </div><p id="equipment-service-error" role="alert" data-ui-layout="layout-color-var---danger-b42318--7d0cc0"></p><button class="btn btn-primary" type="submit">정비 이력 저장</button></form></details>`;
}
export function bindServiceEditor(el,equipment){
   const form=el.querySelector('#equipment-service-form');if(!form)return;let applied=false;
   form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]'),error=el.querySelector('#equipment-service-error');if(button.disabled)return;button.disabled=true;error.textContent='';
    try{if(!applied){await addEquipmentService(equipment.id,Object.fromEntries(new FormData(form)));applied=true;for(const field of form.querySelectorAll('input,textarea,select'))field.disabled=true;}await confirmEquipmentSync();form.hidden=true;form.parentElement.querySelector("summary").textContent="정비 이력 저장 완료";toast(supabaseMode()?'정비 이력의 서버 저장을 확인했습니다.':'정비 이력을 이 PC에 저장했습니다.','success');}
    catch(e){error.textContent=e.message;button.textContent=applied?'서버 저장 다시 확인':'정비 이력 저장';}finally{button.disabled=false;}
   };
}

const show=value=>esc(String(value??'').trim().replace(/(?:0\d{1,2})[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g,'[연락처 제외]')||'미등록');
const group=(title,fields)=>`<section><h4>${esc(title)}</h4><dl>${fields.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${show(v)}</dd></div>`).join('')}</dl></section>`;
const photo=label=>`<figure><figcaption>${label}</figcaption><div class="eq-photo">사진 확인 중…</div></figure>`;
async function fillPhoto(box,record,label){
 const path=record?.directoryCard?.photoPath;
 if(!directoryPhotoEnabled()){box.textContent='사진 조회 제한';return;}
 if(!path){box.textContent='사진 미등록';return;}
 let timer;
 try{
  const image=new Image();
  image.alt=label;
  await Promise.race([(async()=>{image.src=await directoryPhotoUrl(path);await image.decode();})(),
    new Promise((_,reject)=>{timer=setTimeout(reject,9000);})]);
  if(box.isConnected&&directoryPhotoEnabled())box.replaceChildren(image);
 }catch{box.textContent='사진 불러오기 실패';}finally{clearTimeout(timer);}
}
export async function openEquipmentCard(selected,{focusCounts=false}={}){
 if(supabaseMode())await ensureWorkspaceStores(['equipment','drivers','safety','incidents','meta']);
 const equipment=state.equipment.find(e=>e.id===selected?.id);
 if(!equipment)throw Error('장비가 삭제되었거나 조회 권한이 변경되었습니다.');
 const editable=canManageEquipment(),editLink=`#/equipment?editVehicle=${encodeURIComponent(equipment.id)}&q=${encodeURIComponent(equipment.plateNo)}`;
 if(focusCounts&&editable){location.hash=editLink+'&focusCounts=1';return;}
 const records=await equipmentServiceRecords(equipment.id);
 const driver=equipment.driverId&&state.drivers.find(d=>d.id===equipment.driverId);
 const survey=safetyFleet(state.equipment,state.safety,state.drivers).find(r=>r.equipmentId===equipment.id&&!r.noSafetyRecord);
 const legacy=survey&&state.safety.find(x=>x.id===survey.safetyRecordId);
 const safety=equipmentSafetyValues(equipment,legacy),v=registrationValues(equipment);
 if(!Object.hasOwn(equipment,'year')&&!v.year)v.year=equipment.sourceRoster?.vehicleYear||legacy?.year;
 if(!Object.hasOwn(equipment,'maxLoadKg')&&!Object.hasOwn(equipment.registration?.fields||{},'maxLoadKg')&&Number(legacy?.tonnage)>0)v.maxLoadKg=Number(legacy.tonnage)*1000;
 const alerts=editable?equipmentAlerts(equipment,todayStr()):[];
 const status=equipment.retiredKind||EQUIPMENT_STATUS[equipment.status]||'확인 필요';
 const count=k=>safety[k]===''?'미입력':safety[k]+'개';
 const details=EQUIPMENT_SAFETY_FIELDS.filter(([k])=>['fallProtectionNote','structureNote','deckLift','deckFall'].includes(k)&&safety[k]);
 openModal({title:'운송장비 카드',size:'wide',sub:'차량 정보 수정에서 등록한 자료입니다. 연락처와 정비 금액은 인쇄되지 않습니다.',body:`
 <article class="eq-sheet">
  <header><div><small>M&amp;M통운　/　운송장비 카드</small><strong>${show(equipment.plateNo)}</strong></div><div><b>${show(status)}</b><small>조회일　${todayStr()}</small></div></header>
  <div class="eq-summary">${photo('운송차량')}${photo('배정 기사')}
   ${group('운행 정보',[['배정 기사',driver?.name||equipment.driverName],['적재 대수',Number(equipment.capacity)>0?equipment.capacity+'대':'미설정'],['장비 구조',equipmentStructure(equipment)],['운행 부서',operationLabel(equipment)],['운송사',equipment.company??legacy?.company],['소속 구분',equipment.ownership??legacy?.ownership]])}
  </div>
  ${group('차량 제원',[['제작사',v.manufacturer],['차명',v.model],...(equipment.directoryCard?.model&&equipment.directoryCard.model!==v.model?[['조직도 모델',equipment.directoryCard.model]]:[]),['연식',v.year],['최초 등록일',v.firstRegisteredAt],['등록 차종',v.registeredType],['제작연월',v.manufacturedAt],['총중량 (kg)',v.grossWeightKg],['최대 적재량 (kg)',v.maxLoadKg],['길이 (mm)',v.lengthMm],['너비 (mm)',v.widthMm],['높이 (mm)',v.heightMm],['특장업체',equipment.upfitter??legacy?.upfitter]])}
  ${editable||equipment.registration?group('등록 정보',[['차대번호',v.vin],['등록명의자',v.ownerName],['신규 등록일',v.newRegisteredAt],['검사 시작일',v.inspectionStart]]):''}
  ${group('안전장치 및 점검',[['스토퍼',count('stopperCount')],['래싱벨트',count('lashingBeltCount')],['고무판',count('rubberPadCount')],['추락방지 시설',safety.fallProtect],['장비 점검일',safety.specialInspection],['점검 결과',safety.specialInspectionResult],['사고 후 구조 점검',safety.structureWatch],...(editable?[['보험 만료일',equipment.insuranceExpiry],['검사 만료일',v.inspectionExpiry]]:[])])}
  ${alerts.length?`<aside>${alerts.map(a=>esc(a.label)).join('　·　')}</aside>`:''}
 </article>
 <div class="eq-screen">
  ${!editable?'<p>사진·만료일·정비 상세는 권한에 따라 표시됩니다.</p>':''}
  ${details.length?group('안전장치 상세',details.map(([k,label])=>[label,safety[k]])):''}
    ${(!supabaseMode()||canOpenPage(workspaceProfile()?.role,'vehicle-safety'))?`<p><a id="equipment-plan-link" class="btn btn-primary" href="#/vehicle-safety?plans=1&vehicle=${encodeURIComponent(equipment.id)}" data-link>안전작업계획서 열기</a><br><small>${esc(savedPlanDescription(latestSavedPlans(state.vehicleSafetyDocuments).get(equipment.id))||'저장된 계획서 없음')}</small></p>`:''}
    ${state.incidents.filter(i=>i.structureEquipmentId===equipment.id).map(i=>`<p class="badge ${i.status==='closed'?'':'amber'}">구조 점검 관련 사고 · ${esc(i.date)} · ${i.status==='closed'?'사고 처리 완료':'중점 확인'}</p>`).join('')}${editable?crewHistoryView(equipment.crewHistory):''}
  <details><summary>정비·점검 이력${records?' ('+records.length+'건)':''} · 화면 전용</summary>  ${records===null?'<p>이 계정에는 정비 이력 조회 권한이 없습니다.</p>':records.length?`<div class="table-scroll"><table class="data"><thead><tr><th>정비일 / 구분</th><th>내용 / 업체</th><th>주행거리</th><th>공급가</th><th>다음 점검</th></tr></thead><tbody>${records.map(r=>`<tr><td>${esc(r.date)}<br>${esc(SERVICE_TYPES[r.kind]||r.kind)}</td><td data-ui-layout="layout-white-space-normal-0e5712">${esc(r.description)}<br><small>${esc(r.vendor||'업체 미입력')} · ${esc(r.actorName)}</small></td><td>${r.odometer===null?'미입력':nf(r.odometer)+' km'}</td><td>${r.supplyCost===null?'미입력':nf(r.supplyCost)+'원'}</td><td>${esc(r.nextDue||'미설정')}</td></tr>`).join('')}</tbody></table></div><button class="btn btn-ghost" id="equipment-service-export">정비 이력 내보내기</button>`:'<p>등록된 정비 이력이 없습니다. 기록 없음은 점검 완료를 뜻하지 않습니다.</p>'}</details>
 </div>`,
 foot:`<button class="btn btn-ghost" data-close>닫기</button>${editable&&supabaseMode()?'<button class="btn btn-primary" data-fleet-docs>전자서류 · 등록 및 이력</button>':''}${editable?`<a id="equipment-details-edit" class="btn btn-ghost" href="${esc(editLink)}" data-link>차량 정보 수정</a>`:''}<button type="button" class="btn btn-primary" data-eq-print disabled>사진 확인 중…</button>`,
 onMount(el,close){
  el.querySelector('[data-fleet-docs]')?.addEventListener('click',()=>import('../fleet-documents.js').then(m=>m.openFleetDocuments(equipment.id)).catch(e=>toast(e.message,'error')));
   el.querySelectorAll('#equipment-details-edit,#equipment-plan-link').forEach(a=>a.addEventListener('click',()=>close()));
      const exportButton=el.querySelector('#equipment-service-export');if(exportButton)exportButton.onclick=()=>exportXlsx({'정비 이력':[['차량번호','정비일','구분','내용','업체','누적 주행거리(km)','공급가(부가세 별도)','다음 점검일','작성자'],...records.map(r=>[equipment.plateNo,r.date,SERVICE_TYPES[r.kind],r.description,r.vendor,r.odometer??'',r.supplyCost??'',r.nextDue,r.actorName])]},`M&M_정비이력_${equipment.plateNo}.xlsx`);
   const print=el.querySelector('[data-eq-print]');
   const [vehicleBox,driverBox]=el.querySelectorAll('.eq-photo');
   Promise.all([fillPhoto(vehicleBox,equipment,'차량 사진'),fillPhoto(driverBox,driver,'기사 사진')]).then(()=>{
    print.disabled=false;print.textContent='장비카드 인쇄';print.onclick=()=>window.print();
   });
 }
 });
}
