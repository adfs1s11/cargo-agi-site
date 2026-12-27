import {assignedDriver,carrierAssigned,dispatchMemo,providerOnly} from './dispatch-metrics.js';
import {norm} from './utils.js';
import {workspaceRpc,supabaseMode} from './supabase-session.js';

export function separatedOrder(row,reviews){
 const basis=reviews?.[row.date],reason=basis?.separate?.[row.id];
 if(row.date<'2026-12-23'||!['sourceMissing','routeChanged'].includes(reason)||row.confirmedPlanId||row.departedAt||row.arrivedAt||row.completedAt||Date.parse(row.updatedAt)>Date.parse(basis.at))return '';
 return reason;
}
export const reviewLabels={
 sourceMissing:'원본에서 빠짐 · 운송 여부 확인',
 routeChanged:'원본 운송정보 변경 · 대조 필요',
 dateMoved:'다른 운송일 배정 · 이전 기록 확인',
 waiting:'실기사 확인 필요',
 deferred:'배차 연기',
 provider:'업체 기재 · 의뢰 여부 확인',
 details:'기사·차량 정보 확인'
};

export async function loadDispatchReview(from,to){
 if(!supabaseMode())return {};
 return workspaceRpc('mm_dispatch_review',{p_from:from,p_to:to},{timeoutMs:12000});
}

// Called only for ledger-pending records. A source omission never establishes cancellation.
export function pendingReview(row,reviews){
 const day=reviews?.[row.date],flag=day?.orders?.[row.id];
 if(row.manualAssignmentClearedAt)return '';
 if(['sourceMissing','routeChanged','dateMoved'].includes(flag)&&!(Date.parse(row.updatedAt)>Date.parse(day.checked?.[row.id]||day.at)))return flag;
 const driver=norm(row.driver);
 if(String(row.note||'').trimStart().startsWith('[배차 연기]')||dispatchMemo(driver)==='배차 연기')return 'deferred';
 if(!driver&&!row.driverId&&(row.sourceAssignmentMarker||day?.waiting?.[row.id]))return 'waiting';
 if(providerOnly(row))return 'provider';
 if(row.driverId||row.vehicleNo||['셀프','작업중','개별배차','개별진행','위치안나옴','위치미확인','위탁재고미배차'].includes(driver)||/^\d+$/.test(driver.normalize('NFKC')))return 'details';
 return '';
}
export function reviewNotice(reviews){
 return Object.values(reviews).some(d=>d.unlinked>0)?'이전 대조 기록 중 운송 건을 특정할 수 없는 항목이 있어 원본 확인이 필요합니다.':'';
}

export function needsReviewBeforeAssignment(row,reviews){
 return !assignedDriver(row)&&!carrierAssigned(row)&&!!pendingReview(row,reviews);
}
