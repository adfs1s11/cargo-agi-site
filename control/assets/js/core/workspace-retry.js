import {canonical,delta,overlayChanges,recordKey} from './cloud-model.js';
import {normalizePlate} from './utils.js';

const newPlan = c => c.store==='safety' && c.before===null && c.after?.recordType==='vehicleSafety' &&
 c.after.kind==='plan' && c.after.status==='draft' && c.after.vehicleId && c.after.plan?.workbookFields;
export const onlyNewPlans = changes => !!changes?.length && changes.every(newPlan);

function equipmentEdit(changes){
 return changes?.some(c=>c.store==='equipment') && changes.every(c=>
  (c.store==='equipment'||c.store==='drivers') && c.before && c.after);
}
export function onlyNewIncident(changes){
 const c=changes?.[0];
 return changes?.length===1&&c.store==='incidents'&&c.before===null&&c.after?.id===c.key&&
   /^inc_[a-z0-9-]+$/i.test(c.key)&&!!c.after.date&&c.after.status!=='history'&&!c.after.incidentReview;
}
export const canAutoRetry = changes => onlyNewPlans(changes)||equipmentEdit(changes)||onlyNewIncident(changes);

function checkIncidentSources(base,latest,changes){
 if(!onlyNewIncident(changes))return;
 const row=changes[0].after;
 const links={drivers:row.driverId,dispatch:row.report?.dispatchId,equipment:row.report?.equipmentId,products:row.report?.productId};
 for(const [store,id] of Object.entries(links)){
   if(!id)continue;
   const find=s=>s.records[store]?.find(x=>x.id===id);
   if(!find(base)||canonical(find(base))!==canonical(find(latest)))
     throw Error('연결된 기사·배차·차량 자료를 다시 확인하세요. 사고 입력은 보관 중입니다.');
 }
 const norm=v=>String(v||'').toUpperCase().replace(/[\s-]/g,'');
 for(const c of delta(base.records,latest.records,['incidents'])){
   for(const other of [c.before,c.after]){
     if(!other)continue;
     const samePhoto=row.photos?.some(id=>other.photos?.includes(id));
     const sameVehicle=['vin','vehicleNo','driverId'].some(k=>norm(row[k])&&norm(row[k])===norm(other[k]));
     if(samePhoto||(other.date===row.date&&sameVehicle))
       throw Error('같은 사진 또는 같은 날의 차량·기사에 다른 사고 기록이 있습니다. 중복 여부를 확인하세요.');
   }
 }
}

function checkFleetLinks(base,latest,changes){
 if(!equipmentEdit(changes))return;
 const plates=new Set(),drivers=new Set();
 for(const c of changes){
  for(const row of [c.before,c.after]){
   const plate=normalizePlate(c.store==='equipment'?row.plateNo:row.vehicleNo);
   const driver=c.store==='equipment'?row.driverId:row.id;
   if(plate)plates.add(plate);
   if(driver)drivers.add(driver);
  }
 }
 for(const c of delta(base.records,latest.records,['drivers','equipment'])){
  if([c.before,c.after].some(row=>row && (plates.has(normalizePlate(c.store==='equipment'?row.plateNo:row.vehicleNo)) ||
     drivers.has(c.store==='equipment'?row.driverId:row.id)))){
   throw Error('이 차량 또는 연결 기사의 원장도 변경되었습니다. 입력은 보관 중입니다. 작업 백업 후 최신 차량·기사 정보와 대조하세요.');
  }
 }
}

function checkPlanSources(base,latest,changes){
 const plans=changes.filter(newPlan).map(c=>c.after);
 if(!plans.length)return;
 const ids=new Set(plans.map(p=>p.vehicleId));
 const fields=['safety','equipment','drivers','products','meta'];
 if(!fields.every(s=>base.loadedStores.includes(s)))throw Error('계획서와 연결된 자료를 모두 조회한 뒤 저장 상태를 확인하세요.');
 for(const c of delta(base.records,latest.records,fields)){
  const related=c.store==='safety'?[c.before,c.after].some(r=>r?.kind==='plan'&&ids.has(r.vehicleId)):
   c.store==='equipment'?ids.has(c.key):
   c.store==='meta'?/^(vehicleSafety|safetyTraining:)/.test(c.key):true;
  if(related)throw Error('계획서 또는 연결된 차량·기사·상품차량·안전 자료가 변경되었습니다. 작업 백업 후 최신 내용과 대조하세요.');
 }
}

export function rebasePendingRecords(base,latest,local){
 if(base.manifest.baseImportId!==latest.manifest.baseImportId||canonical(base.manifest.profile)!==canonical(latest.manifest.profile)||canonical(base.loadedStores)!==canonical(latest.loadedStores))throw Error('원장 기준 또는 권한이 변경됐습니다. 작업을 백업한 뒤 관리자에게 확인하세요.');
 const changes=delta(base.records,local,base.loadedStores);
 checkPlanSources(base,latest,changes);
 checkFleetLinks(base,latest,changes);
 checkIncidentSources(base,latest,changes);
 for(const c of changes){
  const remote=(latest.records[c.store]||[]).find(r=>recordKey(c.store,r)===c.key)??null;
  if(canonical(remote)!==canonical(c.before))throw Error('같은 자료가 다른 곳에서도 변경되어 자동으로 합치지 않았습니다. 입력은 보관 중입니다. 작업 백업 후 관리자에게 확인하세요.');
 }
 return {records:overlayChanges(latest.records,changes),changes};
}
