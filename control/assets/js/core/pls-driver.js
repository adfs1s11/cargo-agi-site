import {assignedDriver,carrierAssigned} from './dispatch-metrics.js';
import {returnDepot} from './release-return.js';

const clean=v=>String(v??'').normalize('NFKC').trim();
const norm=v=>clean(v).replace(/[\s-]/g,'').toUpperCase();
const vin=v=>/^[A-HJ-NPR-Z0-9]{17}$/.test(norm(v))?norm(v):'';
const driver=v=>/^(?:미지정|기사미지정|미배차|대기|미정|배차대기|확인필요|섭외|용차|취소|지원|미출고|없음|0|[._]*)$/.test(norm(v))?'':clean(v);
const truck=v=>clean(v).match(/(\d{4})$/)?.[1]||'';
const number=v=>/^\d{4}$/.test(clean(v))&&clean(v)!=='0000'?clean(v):'';
const yard=v=>/^(?:볼보|VOLVO|BYD|비와이디)?(?:평택)?(?:GS글로벌|지에스글로벌|GS|지에스|PLS|피엘에스)(?:PDI|VPC|출고장|물류센터)?$/.test(norm(v));
const add=(map,k,v)=>{if(!k)return;if(!map.has(k))map.set(k,[]);map.get(k).push(v);};

export const inPlsYard=o=>yard(o.origin);
export function plsBoard(day,orders){
  return orders.filter(o=>o.date===day&&vin(o.vin)&&!returnDepot(o)&&!yard(o.destination)&&
    !o.duplicateOf&&!o.archivedAt&&!/^(cancelled|canceled|notshipped|support|postponed|취소|미출고|지원)$/i.test(o.status)&&
    !['취소','미출고','지원','배차 연기'].includes(clean(o.driver)));
}

// The board defines the permitted scope. The existing actual-review decision is
// the only authority for confirming a driver. A trailer suffix is a cross-check.
export function matchPls(rows,orders,actual){
  const byVin=new Map(),byTp=new Map(),checks=new Map((actual||[]).map(a=>[a.id,a]));
  for(const o of orders){
    const a=checks.get(o.id);
    const changed=actual!==null&&(!a||a.day!==o.date||vin(a.vin)!==vin(o.vin)||clean(a.origin)!==clean(o.origin)||clean(a.dest)!==clean(o.destination));
    const ok=a&&!changed;
    const record=ok?a:o;
    const person=assignedDriver(record)?driver(record.driver):'';
    const plate=clean(ok?a.truck:o.vehicleNo);
    const conflict=!!(ok&&(a.plans>1||a.stale||a.decision==='hold'));
    const entry={person,driverId:clean(record.driverId),plate,turn:clean(o.formationSlot?.turn||o.turn),changed,conflict,
      confirmed:!!(ok&&a.done&&!a.blocked&&!conflict&&person&&plate),
      assigned:assignedDriver(o)||carrierAssigned(o),route:yard(o.origin),customer:clean(o.customer),dest:clean(o.destination),origin:clean(o.origin)};
    add(byVin,vin(o.vin),entry);
    if(entry.route)add(byTp,number(truck(plate)),entry);
  }
  return rows.map(r=>{
    const tp=number(r.tp),all=byVin.get(vin(r.vin))||[],legs=all.filter(o=>o.route);
    const proven=legs.filter(o=>o.confirmed),same=legs.filter(o=>tp&&truck(o.plate)===tp);
    const o=legs.length===1?legs[0]:proven.length===1?proven[0]:!proven.length&&same.length===1?same[0]:null;
    const pool=byTp.get(tp)||[];
    const unique=pool.length&&pool.every(v=>v.person&&!v.changed&&!v.conflict)&&new Set(pool.map(v=>JSON.stringify([norm(v.plate),norm(v.person),v.driverId]))).size===1?pool[0]:null;
    const mismatch=!!(tp&&o&&truck(o.plate).length===4&&truck(o.plate)!==tp);
    const checks=[];
    if(!tp&&!['pending','noApproval'].includes(r.state))checks.push('T/P 확인');
    if(!all.length)checks.push('배차 미연결');
    else if(!legs.length)checks.push('출발지 확인');
    else if(!o)checks.push('중복 배차 '+legs.length+'건');
    if(o){
      if(o.changed)checks.push('배차 변경 · 다시 열기');
      if(o.conflict)checks.push('실운송 재검토');
      if(!o.person)checks.push('기사 미배정');
      if(!number(truck(o.plate)))checks.push('운송차량 확인');
      if(mismatch)checks.push('T/P 불일치');
      if(legs.length>1&&!o.confirmed)checks.push('중복 중 T/P 일치');
      if(tp&&pool.length&&!unique&&!o.confirmed)checks.push('T/P 중복');
      if(o.confirmed&&['pending','noApproval'].includes(r.state))checks.push('미출고 대조');
    }
    const verified=o?.confirmed?o.person:'';
    const linked=o&&!o.changed&&!o.conflict;
    const assigned=linked?o.person:'';
    const candidate=unique&&(!assigned||mismatch)&&!verified?unique.person:'';
    const matched=!!(linked&&tp&&tp===truck(o.plate)&&assigned);
    const label=verified?'실운송 확인':matched?'배차·T/P 일치':assigned?'배차 기준':'';
    return {...r,assigned,verified,candidate,plate:linked?o.plate:'',turn:linked?o.turn:'',
      boardAssignment:linked?(o.assigned?'assigned':'pending'):'review',
      boardCustomer:linked?o.customer:'',boardDest:linked?o.dest:'',boardOrigin:linked?o.origin:'',
      match:[label,...checks].filter(Boolean).join(' · '),review:checks.length>0,matched,mismatch};
  });
}
