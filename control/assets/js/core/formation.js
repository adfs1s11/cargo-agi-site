import {loadDispatchReview,needsReviewBeforeAssignment} from './dispatch-review.js';
import {loadClosingStatus} from './closing-status.js';
import {overlapsCrewSlot} from './crew-set.js';
import {workspaceProfile,supabaseMode} from './supabase-session.js';
import {confirmSupabaseSaved,displayedWorkspaceBasis,referencePeriod,workspaceStoresReady} from './supabase-cloud.js';
import * as db from './db.js';
import {uid} from './utils.js';
import {loadPolicy,equipmentFor} from './schedule.js';
import {reloadAll} from './data.js';
import {formationProblems,orderSnapshot,formationKey} from './formation-policy.js';
export function formationInput({date,driver,vehicleNo='',orders,turn,previous=null,routeReviewed=false,routeNote='',note=''}){
 return {...previous,id:previous?.id||uid('frm'),formation:true,date,driverId:driver.id,driverName:driver.name,vehicleNo:vehicleNo||previous?.vehicleNo||driver.vehicleNo||'',turn:Number(turn),orderIds:orders.map(r=>r.id),orderTurns:Object.fromEntries(orders.map(r=>[r.id,Number(turn)])),orderSnapshots:Object.fromEntries(orders.map(r=>[r.id,orderSnapshot(r)])),totalCount:orders.reduce((n,r)=>n+Number(r.count||0),0),totalTurns:1,routeReviewed,routeNote,note,status:'draft',createdAt:previous?.createdAt||new Date().toISOString(),expectedUpdatedAt:previous?.updatedAt||null};
}
export async function withdrawPackingDraft(plan){
 const database=await db.openDb(),now=new Date().toISOString();
 await new Promise((resolve,reject)=>{
   const tx=database.transaction(['assignments','closings'],'readwrite'),store=tx.objectStore('assignments');let error;
   tx.oncomplete=resolve;tx.onabort=()=>reject(error||tx.error||Error('초안 해제 실패'));
   store.get(plan.id).onsuccess=e=>{
     const current=e.target.result;
     if(!current?.packingTarget||current.status!=='draft'||current.updatedAt!==plan.updatedAt){error=Error('편성이 변경됐습니다. 목록을 새로고침하세요.');tx.abort();return;}
     tx.objectStore('closings').getAll().onsuccess=result=>{
       if(result.target.result.some(c=>c.status==='closed'&&c.month===current.date.slice(0,7))){error=Error('마감된 월입니다.');tx.abort();return;}
       store.put({...current,status:'withdrawn',updatedAt:now});
     };
   };
 });await reloadAll();if(supabaseMode())await confirmSupabaseSaved();
}
export async function saveFormations(plans,{status='draft'}={}){
 if(!plans.length||!['draft','confirmed'].includes(status))throw Error('편성 내용을 확인하세요.');
 const dates=plans.map(p=>p.date).sort();
 const [reviews,closed]=await Promise.all([loadDispatchReview(dates[0],dates.at(-1)),loadClosingStatus(dates[0],dates.at(-1))]);
 const staffOnly=supabaseMode()&&['dispatch','safety'].includes(workspaceProfile()?.role);
 const period=supabaseMode()&&!workspaceStoresReady(['dispatch'])?await referencePeriod(dates[0],dates.at(-1),undefined,['dispatch']):null;
 if(period){const basis=displayedWorkspaceBasis();if(basis?.revision!==period.revision||basis?.baseImportId!==period.baseImportId)throw Error('편성 조회 중 원장이 변경됐습니다. 최신 자료를 다시 조회하세요.');}
 const names=[...(period?[]:['dispatch']),'drivers','equipment','assignments','products','closings','settlements'],database=await db.openDb();
 await new Promise((resolve,reject)=>{const tx=database.transaction(staffOnly?names:[...names,'meta'],'readwrite'),data=period?{dispatch:period.records.dispatch}:{};let left=names.length,error;
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(error||tx.error||Error('편성 저장 취소'));
 for(const name of names)tx.objectStore(name).getAll().onsuccess=e=>{data[name]=e.target.result;if(--left)return;try{
   const now=new Date().toISOString(),rows=plans.map(p=>({...p,status,formation:true,updatedAt:now}));
   for(const row of rows){
    const before=data.assignments.find(p=>p.id===row.id);if((before?.updatedAt||null)!==row.expectedUpdatedAt)throw Error('다른 직원이 편성을 변경했습니다. 새로고침 후 검토하세요.');
    if(!before&&status==='draft'&&!row.routeReviewed&&!row.routeNote&&!row.note&&data.assignments.some(p=>p.formation&&p.status==='draft'&&formationKey(p)===formationKey(row)&&p.orderIds?.length===row.orderIds.length&&p.orderIds.every(id=>row.orderIds.includes(id)&&p.orderSnapshots?.[id]===row.orderSnapshots?.[id])))continue;
    if(before?.status==='confirmed'&&status!=='confirmed')throw Error('확정 편성은 초안으로 되돌릴 수 없습니다. 전체 배차 취소 메뉴에서 처리하세요.');
    const orders=data.dispatch.filter(r=>row.orderIds.includes(r.id));if(!data.drivers.some(d=>d.id===row.driverId))throw Error('등록된 기사를 선택하세요.');
    if(orders.some(r=>needsReviewBeforeAssignment(r,reviews)))throw Error('별도 확인 대상 운송이 포함되어 있습니다. 배차판에서 원본을 확인하세요.');
    if(orders.some(r=>closed.has(r.id)))throw Error('매출 또는 매입 마감이 확정된 운송이 포함되어 있습니다.');
    if(!row.orderIds.length||new Set(row.orderIds).size!==row.orderIds.length||orders.length!==new Set(row.orderIds).size||orders.some(r=>row.orderSnapshots[r.id]!==orderSnapshot(r)))throw Error('운송 자료가 변경되었습니다. 다시 선택하세요.');
    if(data.closings.some(c=>c.status==='closed'&&c.month===row.date.slice(0,7)))throw Error('마감된 월은 편성할 수 없습니다.');
    if(before?.status==='confirmed'&&(before.orderIds||[]).some(id=>!row.orderIds.includes(id)))throw Error('확정 편성의 운송은 여기서 제외할 수 없습니다. 배차 취소 후 재편성하세요.');
    if(rows.some(other=>other!==row&&(row.packingTarget||status==='confirmed')&&other.date===row.date&&(overlapsCrewSlot(other,row)||other.orderIds.some(id=>row.orderIds.includes(id)))))throw Error('선택한 초안끼리 회전 또는 운송이 겹칩니다.');
    if(row.packingTarget&&data.assignments.some(other=>other.id!==row.id&&other.date===row.date&&['draft','confirmed'].includes(other.status)&&(overlapsCrewSlot(other,row)||(other.orderIds||[]).some(id=>row.orderIds.includes(id)))))throw Error('다른 초안 또는 확정 배차가 먼저 저장됐습니다. 목록을 다시 확인하세요.');
    if(status==='confirmed'){const driver=data.drivers.find(d=>d.id===row.driverId);if(!staffOnly){row.capacitySnapshot=loadPolicy(driver,data.equipment).capacity;row.capacityBasis='registeredAtConfirmation';row.capacityRecordedAt=now;row.vehicleStructureSnapshot=equipmentFor(driver,data.equipment)?.structure||'';}const proposed={...data,assignments:[...data.assignments.filter(p=>!rows.some(r=>r.id===p.id)),...rows]};const issues=formationProblems(row,proposed);if(issues.length)throw Error(issues.join('\n'));}
    delete row.expectedUpdatedAt;tx.objectStore('assignments').put(row);if(!staffOnly)tx.objectStore('meta').put({key:uid('formationAudit'),value:{at:now,action:status==='confirmed'?'편성 확정':'편성 초안 저장',before:before||null,after:row}});
   }
 }catch(e){error=e;tx.abort();}};
 });await reloadAll();if(supabaseMode())await confirmSupabaseSaved();return plans.length;
}
