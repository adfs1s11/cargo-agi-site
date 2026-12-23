import {actualStage,placement,ordered} from './kgm-planner.js';

export const ZONES=['수도권','호남','경상','기타'];
export function orderZone(row,planning){
 const {zone}=placement(row,planning);
 return ZONES.includes(zone)?zone:'코드 확인';
}
export const freeOrder=o=>o.status==='pending'&&!o.draft&&!o.trip&&!o.source?.carriedTo&&!o.resourceId&&!o.assignment;
const activeOrders=['assigned','transit','completed'];
export function inventory(data,turn=1){
 const engaged=data.orders.filter(o=>activeOrders.includes(o.status));
 const resources=data.resources.filter(r=>r.active);
 const stats=resources.map(r=>{
  const zone=ZONES.includes(r.zone)?r.zone:'미지정';
  const limit=Number(r.capacity);
  const linked=o=>o.resourceId===r.id||!o.resourceId&&(o.assignment?.resourceId===r.id||
    !!r.masterDriverId&&o.assignment?.masterDriverId===r.masterDriverId||
    !!r.vehicleNo&&o.assignment?.vehicleNo===r.vehicleNo);
  const trips=engaged.filter(linked);
  const current=trips.filter(o=>Number(o.turn)===turn);
  const open=trips.some(o=>!o.turn&&o.status!=='completed');
  const moving=current.some(o=>['transit','completed'].includes(actualStage(o)));
  const reason=r.conflict?'수입차 운송':open?'회전 미지정':moving?'출발·완료':current.length?'이미 편성':
   r.availability!=='available'?'상태 확인':!Number.isInteger(limit)||limit<1||limit>20?'한도 확인':'';
  return {r,zone,limit,reason,free:reason?0:limit};
 });
 const regions=[...ZONES,'미지정'].map(zone=>{
  const list=stats.filter(s=>s.zone===zone&&s.free>0);
  const slots=list.map(s=>s.free).sort((a,b)=>b-a);
  const held=new Set();let shortage=0;
  for(const row of data.orders){
   const plan=row.draft?.plan;
   if(!plan||row.status!=='pending'||plan.zone!==zone||plan.turn!==turn||held.has(row.draft.id))continue;
   held.add(row.draft.id);
   const i=slots.indexOf(plan.limit);
   if(i>=0)slots.splice(i,1);else shortage++;
  }
  return {zone,count:slots.length,capacity:slots.reduce((a,b)=>a+b,0),slots,held:held.size,shortage};
 });
 return {stats,regions};
}
export const loadSizes=[8,7,6,5,4,3,2];
export function manualRegions(counts){
 return ZONES.map(zone=>{
  const slots=[];
  for(const limit of loadSizes){
   const count=Number(counts[zone]?.[limit]??0);
   if(!Number.isInteger(count)||count<0||count>200)throw Error('장비 대수는 0~200 사이 정수로 입력하세요.');
   for(let i=0;i<count;i++)slots.push(limit);
  }
  return {zone,slots,count:slots.length,capacity:slots.reduce((a,b)=>a+b,0)};
 });
}
export function splitOrders(data,ids,regions,byCode=false){
 const take=ids?new Set(ids):null;
 const orders=data.orders.filter(o=>(!take||take.has(o.id))&&freeOrder(o));
 const all=new Map(data.orders.map(o=>[o.id,o]));
 const sorted=byCode?ordered(orders.map(o=>o.id),id=>all.get(id),'code',data.planning).map(id=>all.get(id)):orders;
 const rank=new Map((byCode?sorted:data.orders).map((o,i)=>[o.id,i+1]));
 const batches=[],left=[],counts={};
 const areas=new Map([...ZONES,'코드 확인'].map(z=>[z,[]]));
 for(const o of sorted){
  const {zone,sequence}=placement(o,data.planning);
  // External moves have no factory destination sequence.
  const missing=byCode&&zone!=='기타'&&(!Number.isInteger(sequence)||sequence<1);
  const area=!missing&&ZONES.includes(zone)?zone:'코드 확인';
  areas.get(area).push(o);
 }
 for(const [zone,items] of areas){
  counts[zone]=items.length;
  let at=0;
  for(const limit of regions.find(z=>z.zone===zone)?.slots||[]){
   if(at>=items.length)break;
   const rows=items.slice(at,at+limit);
   batches.push({zone,limit,rows,first:rank.get(rows[0].id)});at+=rows.length;
  }
  if(at<items.length)left.push({zone,rows:items.slice(at)});
 }
 batches.sort((a,b)=>a.first-b.first);
 return {batches,left,counts,rank,total:orders.length};
}
