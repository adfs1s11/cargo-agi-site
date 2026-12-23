import {createDispatchLedger,carrierAssigned} from './dispatch-metrics.js';
import {performanceResolver} from './transport-performance.js';
import {normalizePlate} from './utils.js';

export const rotationClasses={A:'용차A',B:'용차B',CF:'고정 용차C'};
export function rotationBookings(date,dispatch,assignments,drivers,equipment){
  const rows=dispatch.filter(r=>r.date===date&&!r.archivedAt&&!r.duplicateOf);
  const ledger=createDispatchLedger(rows,{assignments,drivers});
  const byName=performanceResolver(drivers),byEvidence=performanceResolver(drivers,{matchEvidence:true});
  const byPlate=new Map(),counts=new Map(),review=new Set();
  // Only resolve ambiguous directory names using a complete plate and consistent driver evidence.
  const resolve=row=>{
    const owner=byName(row),plate=normalizePlate(row.vehicleNo);
    if(!owner.ambiguous||!/^([가-힣]{2})?\d{2,3}[가-힣]\d{4}$/.test(plate))return owner;
    const matched=byEvidence(row);
    if(!matched.master||matched.master.status!=='active')return owner;
    const vehicles=byPlate.get(plate);
    if(vehicles?.length!==1)return owner;
    const equipmentOwner=equipmentById.get(vehicles[0])?.driverId;
    return equipmentOwner&&equipmentOwner!==matched.key?owner:matched;
  };
  const equipmentById=new Map(equipment.map(e=>[e.id,e]));
  for(const e of equipment){
    const plate=normalizePlate(e.plateNo);
    if(plate)byPlate.set(plate,[...(byPlate.get(plate)||[]),e.id]);
  }
  const mark=row=>{
    const owner=resolve(row);
    if(owner.master)review.add('d:'+owner.key);
    for(const id of byPlate.get(normalizePlate(row.vehicleNo))||[])review.add('v:'+id);
  };
  for(const group of ledger.groups.values()){
    if(group.kind==='held'){for(const item of group.items)mark(item.row);continue;}
    const r=group.row;
    if(group.kind!=='assigned'||carrierAssigned(r)||r.manualAssignmentClearedAt&&!r.confirmedPlanId||/^\[배차 연기\]/.test(String(r.note||'').trim()))continue;
    const owner=resolve(r),ids=byPlate.get(normalizePlate(r.vehicleNo))||[];
    if(!owner.master||ids.length!==1){mark(r);continue;}
    const key=JSON.stringify([owner.key,ids[0]]);
    counts.set(key,(counts.get(key)||0)+group.units);
    mark(r);
  }
  return entry=>{
    const count=counts.get(JSON.stringify([entry.driver,entry.vehicle]));
    if(count)return {status:'booked',label:'배차 있음 · '+count+'대'};
    if(review.has('d:'+entry.driver)||review.has('v:'+entry.vehicle))return {status:'review',label:'기사·차량 배차 확인'};
    return {status:'free',label:'배차 없음'};
  };
}
