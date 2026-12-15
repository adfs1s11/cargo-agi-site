import {matchMany} from '../core/multi-search.js';
import {state,saveEquipment,correctDriverIdentities} from '../core/data.js';
import {confirmSupabaseSaved} from '../core/supabase-cloud.js';
import {supabaseMode} from '../core/supabase-session.js';
import {canManageEquipment} from '../core/equipment-service-store.js';
import {EQUIPMENT_STRUCTURES} from '../core/equipment-policy.js';
import {norm,normalizePlate,esc,todayStr,confirmBox} from '../core/utils.js';

import {driverIdentity} from '../core/driver-master.js';
import {affiliation} from '../core/fleet-lifecycle.js';

function candidates(kind){
 const {drivers,equipment}=state;
 if(kind==='identity')return drivers.flatMap(d=>{
  const next=driverIdentity(d.name,affiliation(d));
  return next.name!==d.name||next.company!==affiliation(d)?[{key:d.id,d,next,plate:d.vehicleNo||''}]:[];
 });
 const plate=value=>normalizePlate(value);
 const owners=p=>drivers.filter(d=>plate(d.vehicleNo)===p);
 const units=p=>equipment.filter(e=>plate(e.plateNo)===p);
 const named=(d,n)=>[d.name,...(d.aliases||[])].some(v=>norm(v)===norm(n));
 const available=d=>d&&(!d.status||d.status==='active')&&!equipment.some(e=>e.driverId===d.id);
 if(kind==='create')return drivers.filter(d=>available(d)&&/^(?:[가-힣]{2})?\d{2,3}[가-힣]\d{4}$/.test(plate(d.vehicleNo))&&owners(plate(d.vehicleNo)).length===1&&!units(plate(d.vehicleNo)).length).map(d=>({key:d.id,d,plate:plate(d.vehicleNo)}));
 const rows=[];
 for(const e of equipment){
  const p=plate(e.plateNo);if(!p||units(p).length!==1||e.retiredKind)continue;
  if(kind==='details'){if(!Number(e.capacity)||e.status==='pending')rows.push({key:e.id,e,plate:p,d:drivers.find(d=>d.id===e.driverId)});continue;}
  if(e.driverId)continue;
  const byPlate=owners(p),byName=e.driverName?drivers.filter(d=>named(d,e.driverName)):[];
  const possible=byPlate.length?byPlate.filter(d=>!e.driverName||named(d,e.driverName)):byName;
  if(possible.length!==1||!available(possible[0])||byPlate.length>1)continue;
  const d=possible[0];if(d.vehicleNo&&plate(d.vehicleNo)!==p)continue;
  rows.push({key:e.id,e,d,plate:p});
 }
 return rows;
}
export function mountFleetCorrections(host){
 if(!canManageEquipment())return;
 const options=(values)=>values.map(x=>'<option>'+esc(x)+'</option>').join('');
 host.innerHTML='<h3>기사·차량 마스터 일괄 보정</h3><div class="toolbar"><label>작업 <select data-kind><option value="create">미등록 차량 생성</option><option value="link">승무 연결 확정</option><option value="identity">기사명·소속 표기 통일</option><option value="details">적재량·운행 상태 수정</option></select></label><label>소속·구분 검색 <input data-search></label></div><div data-list></div><div class="toolbar"><label>변경일 <input type="date" data-date></label><label>사유 <input data-reason maxlength="160"></label><label>구조 <select data-structure><option value="">기존 값 유지</option>'+options(EQUIPMENT_STRUCTURES)+'</select></label><label>적재 대수 <input type="number" data-cap min="1" max="50" placeholder="기존 값 유지"></label><label>운행 상태 <select data-status><option value="">기존 값 유지</option><option value="pending">확인 필요</option><option value="active">가동</option><option value="maintenance">정비</option><option value="idle">휴차</option></select></label><button class="btn btn-primary" data-save>선택 내용 미리보기</button></div><p role="status"></p>';
 const get=name=>host.querySelector('[data-'+name+']'),note=host.querySelector('[role=status]');let shown=[],busy=false;
 get('date').value=todayStr();
 function draw(){
  const kind=get('kind').value,q=get('search').value.trim();
  shown=candidates(kind).filter(r=>matchMany(norm([r.d?.name,r.d?.company,r.d?.type,r.plate,r.e?.company].join(' ')), q));
  get('list').innerHTML='<div class="table-scroll"><table class="data"><thead><tr><th><label><input type="checkbox" data-select-all aria-label="표시된 후보 전체 선택"> 선택</label></th><th>차량번호</th><th>기사</th><th>소속·구분</th><th>'+(kind==='identity'?'저장할 기사명 · 소속':'현재 적재량 · 상태')+'</th></tr></thead><tbody>'+shown.map((r,i)=>'<tr><td><input type="checkbox" value="'+i+'" aria-label="'+esc(r.plate)+' 선택"></td><td>'+esc(r.plate)+'</td><td>'+esc(r.d?.name||r.e?.driverName||'미연결')+'</td><td>'+esc([r.d?.company||r.e?.company,r.d?.type].filter(Boolean).join(' · '))+'</td><td>'+esc(r.next?[r.next.name,r.next.company].filter(Boolean).join(' · '):(r.e?.capacity?r.e.capacity+'대':'미설정')+' · '+({active:'가동',pending:'확인 필요',maintenance:'정비',idle:'휴차'}[r.e?.status]||'미등록'))+'</td></tr>').join('')+'</tbody></table></div>';
  const selectAll=get('list').querySelector('[data-select-all]');
  const boxes=[...get('list').querySelectorAll('tbody input')];
  selectAll.onchange=()=>boxes.forEach(box=>{box.checked=selectAll.checked;});
  boxes.forEach(box=>box.onchange=()=>{selectAll.checked=boxes.every(b=>b.checked);selectAll.indeterminate=!selectAll.checked&&boxes.some(b=>b.checked);});
  for(const n of ['cap','structure','status'])get(n).disabled=kind==='link'||kind==='identity';
  note.textContent='조건에 맞는 후보 '+shown.length+'건';
 }
 get('kind').onchange=draw;get('search').oninput=draw;draw();
 get('save').onclick=async()=>{
  if(busy||!canManageEquipment())return;
  const kind=get('kind').value,rows=[...get('list').querySelectorAll('tbody :checked')].map(b=>shown[Number(b.value)]);
  const reason=get('reason').value.trim(),effectiveDate=get('date').value,structure=get('structure').value,status=get('status').value,cap=get('cap').value;
  if(!rows.length||!reason||!effectiveDate){note.textContent='대상 차량, 변경일과 사유를 입력하세요.';return;}
  if(kind==='create'&&!structure){note.textContent='신규 차량의 구조를 선택하세요.';return;}
  if(kind==='details'&&!cap&&!structure&&!status){note.textContent='변경할 항목을 지정하세요.';return;}
  if(kind!=='link'&&kind!=='identity'&&cap&&(!Number.isInteger(+cap)||+cap<1||+cap>50||+cap===3)){note.textContent='적재량은 1·2·4·5·6대 또는 7~50대로 입력하세요.';return;}
  busy=true;let count=0;
  try{
   const description=kind==='identity'?rows.map(r=>r.d.name+' → '+r.next.name+' · '+r.next.company).join(', '):kind==='link'?'승무 연결': [structure,cap&&cap+'대',status?get('status').selectedOptions[0].text:kind==='create'?'확인 필요':'기존 상태 유지'].filter(Boolean).join(' · ');
   if(!await confirmBox(rows.map(r=>r.plate).join(', ')+' / '+description+' / '+effectiveDate+' / '+reason,{title:rows.length+'대 변경 미리보기',ok:'선택 차량 저장'}))return;
   if(kind==='identity'){
     if(supabaseMode())await confirmSupabaseSaved();
     const change=await correctDriverIdentities(rows,{effectiveDate,reason});
     if(supabaseMode()&&change.updated)await confirmSupabaseSaved();
     draw();note.textContent=change.updated+'명 저장 확인 · 동명이인 확인 필요 '+change.held+'명';return;
   }
   for(const row of rows){
    const fresh=candidates(kind).find(v=>v.key===row.key);
    if(!fresh||fresh.d?.id!==row.d?.id||fresh.d?.updatedAt!==row.d?.updatedAt||fresh.e?.updatedAt!==row.e?.updatedAt||fresh.plate!==row.plate)throw Error('후보 자료가 변경되었습니다. 목록에서 다시 확인하세요.');
    const item={...(row.e||{}),plateNo:row.plate,crewChange:{reason,effectiveDate},fleetCorrection:{link:kind!=='details',driverVersion:row.d?.updatedAt||''}};
    if(kind!=='details'){item.driverId=row.d.id;item.driverName=row.d.name;}
    if(kind!=='link'){if(structure)item.structure=structure;if(cap)item.capacity=+cap;if(status||!row.e)item.status=status||'pending';}
    await saveEquipment(item);if(supabaseMode())await confirmSupabaseSaved();count++;
   }
   draw();note.textContent=count+'대 저장 확인 완료';
  }catch(e){draw();note.textContent=count+'대 저장 확인 · 추가 처리 중지 · '+e.message;}
  finally{busy=false;}
 };
}
