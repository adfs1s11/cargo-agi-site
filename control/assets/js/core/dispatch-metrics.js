import {unitsOf} from "./quantity.js";
import {validDate} from './schedule.js';
import {transportKey} from './dispatch-identity.js';
import {norm,normalizePlate} from './utils.js';
export const dispatchOrigin=row=>String(row.origin??'').trim()||'출발지 미입력';
export const dispatchUnits=unitsOf;
export function dispatchStatus(r){
 const name=String(r.driver||'').trim();
 if([r.vin,r.model,name].some(value=>String(value||'').trim()==='지원'))return 'support';
 return ({취소:'cancelled',미출고:'notshipped'})[name]||r.status||'normal';
}
export const countedDispatch=r=>!['cancelled','notshipped','support'].includes(dispatchStatus(r))&&dispatchUnits(r)>0;
const driverToken=value=>norm(String(value??'').normalize('NFKC')).replace(/[\u200B-\u200D\uFEFF·._\-()\[\]]/g,'');
const assignmentMarkers=new Set(['셀프','셀프배차','셀프진행','셀프출고','작업중','개별배차','개별진행','데미지확인','미확인','배차대기']);
export function dispatchMemo(value){
 const token=driverToken(value);
 if(['연기','연기요청','배차연기','출고연기','익일연기','익일이월'].includes(token))return '배차 연기';
 if(['위치안나옴','위치미확인','위탁재고미배차','미배차','기사미정'].includes(token))return '미배차';
 return '';
}
export const nonPersonDriver=value=>!!dispatchMemo(value)||/^\d+$/.test(norm(value).normalize('NFKC'))||assignmentMarkers.has(driverToken(value));
// The sheet can store the carrier in a separate marker after stripping placeholder vehicle and phone fields.
export const isHanka=value=>['한카','한국카캐리어'].includes(norm(value));
export const partnerLabel=name=>isHanka(name)?'한국카캐리어 (한카)':name;
function hankaCarrier(r){
 if(r.driverId||r.confirmedPlanId)return false;
 if(norm(r.driver))return isHanka(r.driver);
 return isHanka(r.sourceAssignmentMarker)&&!norm(r.vehicleNo)&&!norm(r.driverPhone);
}
export const providerOnly=r=>!r.driverId&&(['h1','gcc','대진','대구캐리어','바르고'].includes(norm(r.driver))||hankaCarrier(r));
// A carrier in the assignment column represents an entrusted job, not a person.
export function carrierAssigned(row){
 return (['대진','h1','대구캐리어'].includes(norm(row.driver)) || (hankaCarrier(row)&&['normal','pending','assigned'].includes(dispatchStatus(row)))) && !row.driverId && !row.confirmedPlanId &&
   !row.manualAssignmentClearedAt && !row.archivedAt && !row.duplicateOf &&
   !['cancelled','notshipped','support'].includes(dispatchStatus(row)) &&
   !String(row.note||'').trimStart().startsWith('[배차 연기]');
}
export const assignedDriver=r=>{const n=norm(r.driver);return !!n&&!providerOnly(r)&&!nonPersonDriver(n)&&!/^([-—–]+|0+|\?+|\.+)$/.test(n)&&!['지원','취소','미출고','회송','변경','사고','미배차','미정','대기','미입력','미상','없음','미지정','미배정','미확인','배차대기','-','unknown','n/a'].includes(n);};
const fields=['customer','model','driver','driverId','vehicleNo','driverPhone','count','turn','departTime','color','position','code','note','billed','unpaid','sourceClaim','sourceHabul','unloadName','unloadPhone','customerName','customerPhone','distanceKm','transportType','cargoClass','status'];
const signature=r=>JSON.stringify(fields.map(k=>['count','turn','billed','unpaid','distanceKm'].includes(k)&&r[k]!==''&&r[k]!=null&&Number.isFinite(Number(r[k]))?Number(r[k]):norm(r[k])));
// Build once per result set. A conflicting master or an obsolete ID is never reassigned.
export function indexDispatchDrivers(drivers,equipment){
 const byId=new Map(drivers.map(d=>[d.id,d])),names=new Map(),owners=new Map(),plates=new Map(),blocked=new Set();
 function add(index,key,value){if(!key||!value)return;if(!index.has(key))index.set(key,new Set());index.get(key).add(value);}
 function own(id,value){const plate=normalizePlate(value);add(owners,plate,id);add(plates,id,plate);}
 for(const d of drivers){
  for(const name of [d.name,...(d.aliases||[])])add(names,norm(name),d.id);
  own(d.id,d.vehicleNo);
 }
 const seen=new Set();
 for(const e of equipment){
  const plate=normalizePlate(e.plateNo);if(!plate)continue;
  if(seen.has(plate))blocked.add(plate);seen.add(plate);
  if(e.driverId)own(e.driverId,plate);
  else if(e.driverName){const ids=names.get(norm(e.driverName));if(ids?.size===1)own([...ids][0],plate);else blocked.add(plate);}
 }
 return row=>{
  if(!assignedDriver(row)||carrierAssigned({...row,driverId:null})||row.carrierAssigned)return null;
  const ids=names.get(norm(row.driver)),plate=normalizePlate(row.vehicleNo);
  if(!ids?.size||blocked.has(plate))return null;
  const candidates=[...ids].filter(id=>{
   const d=byId.get(id);if(d.status&&d.status!=='active')return false;
   if(row.driverId&&row.driverId!==id)return false;
   if(!plate)return ids.size===1||row.driverId===id;
   if(owners.has(plate)&&(owners.get(plate).size!==1||!owners.get(plate).has(id)))return false;
   if(plates.get(id)?.size&&!plates.get(id).has(plate))return false;
   return ids.size===1||plates.get(id)?.has(plate);
  });
  return candidates.length===1?candidates[0]:null;
 };
}
// Read-only projection. Keep the source ledger intact for audit and settlement.
export function teslaDispatchView(rows,assignments=[]){
 const planned=new Set(),confirmed=new Set(),groups=new Map(),simpleDuplicates=new Map();
 for(const plan of assignments)if(!['cancelled','deleted'].includes(plan.status))
  for(const id of plan.orderIds||[]){planned.add(id);if(plan.status==='confirmed')confirmed.add(id);}
 for(const r of rows){
  if(!r.id||!validDate(r.date)||dispatchUnits(r)!==1||!['normal','pending','assigned','transit','completed','departed','delivered'].includes(dispatchStatus(r)))continue;
  if(!/^(LRW|5YJ|7SA|XP7|7G2)/i.test(String(r.vin||'').trim())&&!/테슬라|tesla|삼성\s*sds|samsung\s*sds|(?:model|모델)\s*[3ysx]/i.test([r.brand,r.customer,r.model].join(' ')))continue;
  const key=transportKey(r);
  if(!key||r.archivedAt||r.duplicateOf)continue;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const blank=group.filter(r=>!String(r.driver||'').trim()&&!carrierAssigned(r)&&!r.driverId&&!planned.has(r.id)&&
   ['normal','pending'].includes(dispatchStatus(r))&&
   !['vehicleNo','driverPhone','confirmedPlanId','publishedAt','driverPublishedAt','departedAt','completedAt','deliveredAt','closedAt','settledAt','manualAssignmentClearedAt','manualPositionAt','positionManualAt'].some(k=>r[k]));
  const keep=group.find(r=>assignedDriver(r)||carrierAssigned(r)||r.driverId||confirmed.has(r.id))||
   (blank.length===group.length?blank.slice().sort((a,b)=>String(a.createdAt||a.importedAt||'').localeCompare(String(b.createdAt||b.importedAt||''))||String(a.id).localeCompare(String(b.id)))[0]:null);
  if(keep)for(const r of blank)if(r.id!==keep.id)simpleDuplicates.set(r.id,{duplicateOf:keep.id,reason:'단순 중복 등록'});
 }
 return {rows:simpleDuplicates.size?rows.filter(r=>!simpleDuplicates.has(r.id)):rows,simpleDuplicates};
}
export function createDispatchLedger(rows,{assignments=[],drivers=[]}={}){
 const masters=new Map(drivers.map(d=>[d.id,d])),plans=new Map(),byId=new Map(),groups=new Map();
 for(const p of assignments)if(p.status==='confirmed')for(const id of p.orderIds||[]){const list=plans.get(id)||[];list.push(p);plans.set(id,list);}
 for(const [i,raw]of rows.entries()){
  const matching=(plans.get(raw.id)||[]).filter(p=>p.date===raw.date),p=matching.length===1?matching[0]:null,status=dispatchStatus(raw);let row={...raw,status};
  if(p&&!['cancelled','notshipped','support'].includes(status))row={...row,driver:p.driverName||masters.get(p.driverId)?.name||'',driverId:p.driverId,vehicleNo:p.vehicleNo,turn:p.orderTurns?.[raw.id]??raw.turn,confirmedPlanId:p.id};
  // Project the partner only for display and aggregation. Never write a driver ID or contact.
  if(hankaCarrier(row)&&carrierAssigned(row))row.driver='한국카캐리어';
  const identity=transportKey(raw),key=identity||'record:'+(raw.id||i),group=groups.get(key)||{key,identity,items:[]};group.items.push({raw,row,planAmbiguous:matching.length>1});groups.set(key,group);
 }
 let groupIndex=0;
 for(const g of groups.values()){
  g.order=groupIndex++;
  g.items.sort((a,b)=>String(a.raw.createdAt||a.raw.importedAt||'').localeCompare(String(b.raw.createdAt||b.raw.importedAt||''))||String(a.raw.id).localeCompare(String(b.raw.id)));g.row=g.items[0].row;g.units=dispatchUnits(g.row);
  g.reason='';g.kind='';const sigs=new Set(g.items.map(x=>signature(x.row)));
  if(g.items.some(x=>x.planAmbiguous)){g.kind='held';g.reason='확정 편성 중복 연결';}
  else if(sigs.size>1){g.kind='held';g.reason='동일 일자·VIN·구간 내용 상충';}
  else if(['cancelled','notshipped','support'].includes(g.row.status))g.kind='excluded';
  else if(!validDate(g.row.date)){g.kind='held';g.reason='운송일 확인 필요';}
  else if(!g.identity){g.kind='held';g.reason='VIN·운송 구간 확인 필요';}
  else if(!g.units){g.kind='held';g.reason='운송 대수 확인 필요';}
  else if(['사고','회송','변경'].includes(String(g.row.driver||'').trim())){g.kind='held';g.reason='기사란의 사고·회송·변경 상태 확인';}
  else if(g.row.confirmedPlanId&&!assignedDriver(g.row)){g.kind='held';g.reason='확정 편성의 기사 정보 확인';}
  else {
    g.kind=assignedDriver(g.row)||carrierAssigned(g.row)?'assigned':'pending';
    if(g.kind==='pending'&&String(g.row.note||'').startsWith('[배차 연기]'))g.reason='배차 연기';
    else if(carrierAssigned(g.row))g.reason=isHanka(g.row.driver)?'업체 배정 완료 · 실기사 입력 대기':'업체 의뢰 · 실기사 입력 대기';
    else if(providerOnly(g.row))g.reason='업체 배차 · 담당 기사 확인 필요';
    else if(nonPersonDriver(g.row.driver))g.reason=dispatchMemo(g.row.driver)||'기사 실명 확인 필요';
  }
  g.exactCopies=sigs.size===1&&!g.items.some(x=>x.planAmbiguous)?g.items.length-1:0;
  for(const [i,item]of g.items.entries())byId.set(item.raw.id,{row:item.row,group:g,kind:g.kind,duplicate:i>0&&g.exactCopies>0,reason:g.reason});
 }
 function summaryFor(scope){const ids=new Set(scope.map(r=>r.id)),selected=[...new Set(scope.map(r=>byId.get(r.id)?.group).filter(Boolean))].sort((a,b)=>a.order-b.order),result={rawRecords:scope.length,units:0,assignedUnits:0,pendingUnits:0,manualPendingUnits:0,modifiedPendingUnits:0,heldRecords:0,excludedRecords:0,duplicateRecords:0,heldGroups:0,counted:[],assigned:[],pending:[],excluded:[],held:[]};
  for(const g of selected){const members=g.items.filter(x=>ids.has(x.raw.id));const copies=g.kind==='held'?0:Math.min(g.exactCopies,Math.max(0,members.length-1));result.duplicateRecords+=copies;if(g.kind==='held'){result.heldGroups++;result.heldRecords+=members.length;result.held.push(g);continue;}if(g.kind==='excluded'){result.excludedRecords+=members.length-copies;result.excluded.push(...members.map(x=>x.row));continue;}result.units+=g.units;result.counted.push(g.row);result[g.kind].push(g.row);result[g.kind==='assigned'?'assignedUnits':'pendingUnits']+=g.units;if(g.kind==='pending'&&g.row.manualAssignmentClearedAt)result.manualPendingUnits+=g.units;else if(g.kind==='pending'&&g.row.updatedAt&&g.row.updatedAt!==g.row.sourceAssignmentRefreshedAt)result.modifiedPendingUnits+=g.units;}
  return result;
 }
 return {byId,groups,summaryFor,summary:summaryFor(rows)};
}
