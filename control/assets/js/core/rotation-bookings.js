import {createDispatchLedger,carrierAssigned} from './dispatch-metrics.js';
import {performanceResolver} from './transport-performance.js';
import {normalizePlate} from './utils.js';

export const rotationClasses={A:'용차A',B:'용차B',CF:'고정 용차C'};
export function rotationBookings(date,dispatch,assignments,drivers,equipment){
  const rows=dispatch.filter(r=>r.date===date&&!r.archivedAt&&!r.duplicateOf);
  const ledger=createDispatchLedger(rows,{assignments,drivers});
  const resolve=performanceResolver(drivers),byPlate=new Map(),counts=new Map(),review=new Set();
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
