import {unitsOf} from "./quantity.js";
import { openDb } from './db.js';
import { reloadAll } from './data.js';
import { rotationLoad } from './schedule.js';

export function unassignChanges(values, from, to, selected, blocked=new Set()) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(from) || !/^20\d{2}-\d{2}-\d{2}$/.test(to) || from > to) throw Error('취소할 기간을 지정하세요.');
  if (!(selected instanceof Set) || !selected.size) throw Error('해제할 배차를 선택하세요.');
  const inRange = r => selected.has(r.id) && r.date >= from && r.date <= to;
  const closed = new Set(values.closings.filter(c => c.status === 'closed').map(c => c.month));
  const protectedIds = new Set(values.settlements.filter(s => ['confirmed', 'closed'].includes(s.status)).map(s => s.orderId));
  for(const id of blocked)protectedIds.add(id);
  for(const r of values.dispatch)if(r.archivedAt||r.duplicateOf||r.departedAt||r.arrivedAt||r.deliveredAt||r.actualTransport||r.actualVerifiedAt)protectedIds.add(r.id);
  const candidates=new Set(values.dispatch.filter(r=>inRange(r)&&(!r.status||r.status==='normal')&&!closed.has(r.date.slice(0,7))).map(r=>r.id));
  // A trip with a financially protected vehicle must remain intact during bulk cancellation.
  for(const p of values.assignments.filter(p=>p.formation&&p.status==='confirmed'))if((p.orderIds||[]).some(id=>protectedIds.has(id)||!candidates.has(id)))for(const id of p.orderIds)protectedIds.add(id);
  const eligible = values.dispatch.filter(r => candidates.has(r.id) && !protectedIds.has(r.id));
  const ids = new Set(eligible.map(r => r.id));
  const plans = values.assignments.filter(p => (p.orderIds || []).some(id => ids.has(id)));
  const plannedIds = new Set(plans.flatMap(p => p.orderIds || []));
  const rows = eligible.filter(r => r.driver || r.vehicleNo || r.turn || plannedIds.has(r.id));
  const updates = rows.map(r => ({...r, driver:'', driverId:'', driverPhone:'', vehicleNo:'', turn:0, manualAssignmentClearedAt:new Date().toISOString(), updatedAt:new Date().toISOString()}));
  const keptPlans = [], removedPlans = [];
  const byId=new Map(values.dispatch.map(r=>[r.id,r]));
  for (const p of plans) {
    const orderIds = p.orderIds.filter(id => !ids.has(id));
    if (!orderIds.length) { removedPlans.push(p.id); continue; }
    const orderTurns = Object.fromEntries(Object.entries(p.orderTurns || {}).filter(([id]) => !ids.has(id)));
    const orders=orderIds.map(id=>byId.get(id));
    if(orders.some(r=>!r))throw Error('연결된 편성에 원본이 없는 배차가 있습니다. 편성 내역을 확인하세요.');
    keptPlans.push({...p, orderIds, orderTurns, regions:[...new Set(orders.map(r => r.region).filter(Boolean))], totalCount:orders.reduce((n,r)=>n+unitsOf(r),0), totalTurns:p.formation?1:rotationLoad(orders.map(r=>({...r,turn:orderTurns[r.id] ?? r.turn}))).usedTurns, updatedAt:new Date().toISOString()});
  }
  const before={dispatch:rows,assignments:plans};
  return {before,updates, keptPlans, removedPlans, count:rows.length, protectedCount:values.dispatch.filter(r=>inRange(r) && (closed.has(r.date.slice(0,7)) || protectedIds.has(r.id))).length};
}

export async function cancelAssignments(from, to, preview, selected, blocked, expected) {
  const database = await openDb();
  const result = await new Promise((resolve,reject) => {
    const names=['dispatch','assignments','closings','settlements'];
    const tx=database.transaction(names,preview?'readonly':'readwrite'), values={};
    let remaining=names.length, result, failure;
    for (const name of names) tx.objectStore(name).getAll().onsuccess = e => {
      values[name]=e.target.result;
      if (--remaining) return;
      try {
        result=unassignChanges(values,from,to,selected,blocked);
        if(!preview&&(!expected||JSON.stringify(expected)!==JSON.stringify(result.before)))throw Error('배차가 변경되었습니다. 다시 확인하세요.');
        if (!preview) {
          for (const r of result.updates) tx.objectStore('dispatch').put(r);
          for (const p of result.keptPlans) tx.objectStore('assignments').put(p);
          for (const id of result.removedPlans) tx.objectStore('assignments').delete(id);
        }
      } catch(e) {failure=e;tx.abort();}
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(failure || tx.error || Error('배차 취소를 완료하지 못했습니다.'));
    tx.onerror=()=>reject(tx.error);
  });
  if (!preview) await reloadAll();
  return result;
}

// Local undo is deliberately limited to untouched orders and their original plan set.
export async function restoreBoardEdit(change) {
  const db=await openDb();
  const ids=new Set(change.after.dispatch.map(r=>r.id));
  const planIds=new Set([...change.before.assignments,...change.after.assignments].map(p=>p.id));
  const sort=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(['dispatch','assignments','closings','settlements'],'readwrite');
    const orders=tx.objectStore('dispatch'),plans=tx.objectStore('assignments');
    const records=[...ids].map(id=>orders.get(id));
    const all=plans.getAll(),closing=tx.objectStore('closings').getAll(),charges=tx.objectStore('settlements').getAll();
    let failure;
    charges.onsuccess=()=>{
      try{
        if(JSON.stringify(sort(all.result.filter(p=>p.date===change.day)))!==change.dayPlans)throw Error('당일 편성이 변경됐습니다. 배차판을 다시 확인하세요.');
        const current=all.result.filter(p=>planIds.has(p.id)||(p.orderIds||[]).some(id=>ids.has(id)));
        if(records.some((q,i)=>JSON.stringify(q.result)!==JSON.stringify(change.after.dispatch[i]))||
            JSON.stringify(sort(current))!==JSON.stringify(sort(change.after.assignments)))throw Error('다른 변경이 있어 복원할 수 없습니다.');
        if(closing.result.some(c=>c.status==='closed'&&c.month===change.day.slice(0,7))||
          charges.result.some(c=>ids.has(c.orderId)&&['confirmed','closed'].includes(c.status)))throw Error('마감 자료는 복원할 수 없습니다.');
        for(const row of change.before.dispatch)orders.put(row);
        for(const p of current)if(!change.before.assignments.some(v=>v.id===p.id))plans.delete(p.id);
        for(const p of change.before.assignments)plans.put(p);
      } catch(e){failure=e;tx.abort();}
    };
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(failure||tx.error||Error('복원하지 못했습니다.'));
  });
  await reloadAll();
}
