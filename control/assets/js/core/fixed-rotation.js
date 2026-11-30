import {normalizePlate} from './utils.js';
import {equipmentStructure} from './equipment-policy.js';
import {availabilityOn} from './schedule.js';
import {metroRoster,metroOperation,rosterMonth,rosterDate} from './metro-fixed.js';

export const types=['대형트럭','풀트레일러','세미트레일러','파비스','중형트럭','세이프티로더','차종 확인'];
export const leaveTypes=['개인 신청 휴무','강제 휴무','정비'];
export function fleetPairs(drivers,equipment){
 const pairs=new Map();
 for(const driver of drivers){
  const plate=normalizePlate(driver.vehicleNo);
  const candidates=equipment.filter(e=>e.driverId===driver.id||(plate&&normalizePlate(e.plateNo)===plate));
  if(candidates.length!==1)continue;
  const eq=candidates[0],number=normalizePlate(eq.plateNo);
  if(!number||(plate&&plate!==number)||(eq.driverId&&eq.driverId!==driver.id)||
     drivers.some(d=>d.id!==driver.id&&normalizePlate(d.vehicleNo)===number))continue;
  const type=/파비스|pavise/i.test(eq.model||'')?'파비스':equipmentStructure(eq)||'차종 확인';
  pairs.set(driver.id,{driver,eq,type});
 }
 return pairs;
}
export function seedRotation(sheet,drivers,pairs,day){
 const roster=metroRoster(sheet,drivers),entries=[],held=[];
 const month=rosterMonth(sheet.name);
 const ordered=(sheet.rows||[]).filter(r=>Number.isInteger(r.order)&&r.order>0)
   .map(r=>({...r,day:rosterDate(month,r.date)})).filter(r=>r.day&&r.day<=day);
 const latest=ordered.map(r=>r.day).sort().at(-1);
 const ranks=new Map(ordered.filter(r=>r.day===latest).map(r=>[r.name,r.order]));
 for(const m of [...roster].sort((a,b)=>(ranks.get(a.name)??Infinity)-(ranks.get(b.name)??Infinity))){
  const pair=pairs.get(m.driver?.id);
  if(!pair){held.push(m.name);continue;}
  entries.push({vehicle:pair.eq.id,driver:pair.driver.id,type:pair.type,off:''});
 }
 return {entries,held,orderDate:latest};
}
export function referenceLeave(sheet,drivers,day){
 const result=new Map();
 if(sheet&&rosterMonth(sheet.name)===day.slice(0,7)){
  for(const r of metroOperation(sheet,metroRoster(sheet,drivers))){
   if(r.date!==day||!r.person.driver||r.status==='참고 기록')continue;
   result.set(r.person.driver.id,r.status);
  }
 }
 return result;
}
export function eligibility(entry,pairs,date,equipment,sourceLeave){
 const p=pairs.get(entry.driver);
 if(!p||p.eq.id!==entry.vehicle)return '기사·차량 연결 확인';
 const schedule=availabilityOn(p.driver,date,equipment);
 return [entry.off,sourceLeave.get(entry.driver),!schedule.available?schedule.reason:'',entry.type==='차종 확인'?'차종 확인':'']
   .filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · ');
}
export function place(entries,previous,entry,rank,classOf=()=>null){
 const rest=entries.filter(r=>r.vehicle!==previous);
 if(rest.some(r=>r.driver===entry.driver||r.vehicle===entry.vehicle))throw Error('이미 순번에 등록된 기사 또는 차량입니다.');
 const same=rest.filter(r=>r.type===entry.type&&classOf(r)===classOf(entry));
 if(!Number.isInteger(rank)||rank<1||rank>same.length+1)throw Error('해당 차종의 순번은 1~'+(same.length+1)+'입니다.');
 const pos=rank<=same.length?rest.indexOf(same[rank-1]):same.length?rest.indexOf(same.at(-1))+1:rest.length;
 return [...rest.slice(0,pos),entry,...rest.slice(pos)];
}
export function entriesOn(board,date){
 return board.entries.map(r=>({...r,off:board.day===date?r.off:''}));
}
