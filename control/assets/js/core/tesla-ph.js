import {transportBrand,canonicalProductBrand} from './transport-brands.js';

const vinKey=v=>String(v??'').trim().toUpperCase();
const norm=v=>String(v??'').replace(/\s/g,'').toUpperCase();
const fields={day:'딜러도착일',release:'출고일',destination:'도착지',status:'작업상태',code:'작업코드',yard:'Yard',line:'Line',cell:'Cell',tp:'T/P',model:'차종',option:'옵션',exterior:'외장',interior:'내장',arrival:'입고일',customs:'통관일',pdi:'PDI 요청일',st:'ST'};
function changes(before,after){
  if(!before)return ['신규'];
  if(!after)return ['이번 조회에서 제외'];
  return Object.entries(fields).filter(([k])=>before[k]!==after[k])
    .map(([k,name])=>name+' '+(before[k]||'공란')+' → '+(after[k]||'공란'));
}
export function comparePh(day,orders,snap){
  const current=new Map(snap.current.map(r=>[r.vin,r]));
  const nearby=new Map(snap.nearby.map(r=>[r.vin,r]));
  const previous=new Map(snap.previous.map(r=>[r.vin,r]));
  const linked=new Map(), extra=[];
  for(const o of orders){
    if(o.date!==day)continue;
    const key=vinKey(o.vin);
    if(!current.has(key)&&!previous.has(key)&&transportBrand(o)!=='TESLA'&&canonicalProductBrand(o.brand)!=='TESLA')continue;
    if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(key)){
      extra.push({order:o,notes:['배차 VIN 17자리 확인'],changes:[]});
      continue;
    }
    if(!linked.has(key))linked.set(key,[]);
    linked.get(key).push(o);
  }
  const all=[...new Set([...current.keys(),...linked.keys(),...previous.keys()])].map(vin=>{
    const row=current.get(vin), other=nearby.get(vin),old=previous.get(vin);
    const matches=linked.get(vin)||[], order=matches.length===1?matches[0]:null,notes=[];
    if(matches.length>1)notes.push('배차 '+matches.length+'건 중복 · 확인 필요');
    if(row&&!matches.length)notes.push('배차 미연결');
    if(!row&&matches.length&&!other)notes.push('선택일 원본 미확인');
    if(other)notes.push('다른 딜러도착일 '+other.day);
    if(row&&order&&norm(row.destination)!==norm(order.destination))notes.push('도착지 표기 확인');
    return {row,old,other,order,notes,changes:snap.previousAt&&(old||row)?changes(old,row||other):[]};
  }).concat(extra);
  const rank=item=>item.order?.formationSlot?.rank??Number.MAX_SAFE_INTEGER;
  all.sort((a,b)=>Number(!a.order)-Number(!b.order)||rank(a)-rank(b)||
    String(a.order?.driver||'').localeCompare(b.order?.driver||'','ko')||Number(a.row?.no)-Number(b.row?.no));
  return {all,pending:all.filter(x=>x.row?.release===''),released:all.filter(x=>x.row?.release),
    review:all.filter(x=>x.notes.length),unlinked:all.filter(x=>x.row&&!linked.has(x.row.vin)),changes:all.filter(x=>x.changes.length),
    nearby:snap.nearby.map(r=>({other:r,order:linked.get(r.vin)?.length===1?linked.get(r.vin)[0]:null,
      notes:[linked.has(r.vin)?'배차일과 다름':'타 일자 자료'],changes:[]}))};
}
