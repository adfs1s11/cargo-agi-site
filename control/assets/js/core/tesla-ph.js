import {transportBrand,canonicalProductBrand} from './transport-brands.js';
import {returnDepot,releaseFilter,releaseBrand,returnItem} from './release-return.js';
import {teslaReleaseVin} from './product-yard.js';

const vinKey=v=>String(v??'').trim().toUpperCase();
const norm=v=>String(v??'').replace(/\s/g,'').toUpperCase();
// PH often exports a service region. Never infer a matching street address from it.
function destinationLabel(source,board,notes){
  const a=norm(source),b=norm(board);
  if(!a||!b||a==='기타'){notes.push('도착지 상세 미확인');return '';}
  if(a===b)return '';
  if(a==='광명'&&['광명딜리버리센터','광명보관소'].includes(b))return '광명 거점 약칭';
  if(['서울경기','경상','광주','세종','대전','울산','제주','광명'].includes(a)){
    if((a==='서울경기'?/서울|경기/.test(b):b.includes(a)))return 'PH 권역 표기 · 상세 주소는 배차 참고';
    notes.push('PH 권역과 배차 주소 확인');
  }else notes.push('도착지 표기 확인');
  return '';
}
const fields={day:'딜러도착일',release:'출고일',destination:'도착지',status:'작업상태',code:'작업코드',yard:'Yard',line:'Line',cell:'Cell',tp:'T/P',model:'차종',option:'옵션',exterior:'외장',interior:'내장',arrival:'입고일',customs:'통관일',pdi:'PDI 요청일',st:'ST'};
function changes(before,after){
  if(!before)return ['신규'];
  if(!after)return ['이번 조회에서 제외'];
  return Object.entries(fields).filter(([k])=>before[k]!==after[k])
    .map(([k,name])=>name+' '+(before[k]||'공란')+' → '+(after[k]||'공란'));
}
export function comparePh(day,orders,snap){
  const selected=orders.filter(o=>o.date===day);
  const returns=selected.filter(o=>returnDepot(o)==='PH선광').map(returnItem);
  const keep=releaseFilter(selected,o=>[teslaReleaseVin(o)||vinKey(o.vin)]);
  const current=new Map(snap.current.filter(keep).map(r=>[r.vin,r]));
  const nearby=new Map(snap.nearby.filter(keep).map(r=>[r.vin,r]));
  const previous=new Map(snap.previous.filter(keep).map(r=>[r.vin,r]));
  const linked=new Map(), extra=[];
  for(const o of selected){
    if(returnDepot(o)||releaseBrand(o)==='ZEEKR')continue;
    const key=teslaReleaseVin(o)||vinKey(o.vin);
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
    const label=row&&order?destinationLabel(row.destination,order.destination,notes):'';
    return {row,old,other,order,duplicate:matches.length>1,notes,label,changes:snap.previousAt&&(old||row)?changes(old,row||other):[]};
  }).concat(extra);
  const rank=item=>item.order?.formationSlot?.rank??Number.MAX_SAFE_INTEGER;
  all.sort((a,b)=>Number(!a.order)-Number(!b.order)||rank(a)-rank(b)||
    Number(!a.order?.driver)-Number(!b.order?.driver)||
    String(a.order?.driver||'').localeCompare(b.order?.driver||'','ko')||
    (Number(a.order?.turn)||Infinity)-(Number(b.order?.turn)||Infinity)||Number(a.row?.no)-Number(b.row?.no));
  const report=all.filter(x=>x.row),pending=report.filter(x=>x.row.release==='');
  return {all,report,pending,returns,released:report.filter(x=>x.row.release),
    linked:pending.filter(x=>x.order),missing:pending.filter(x=>!x.order&&!x.duplicate),conflict:pending.filter(x=>x.duplicate),
    matched:report.filter(x=>x.order),review:report.filter(x=>x.duplicate||x.order&&(x.notes.length||!x.row.release)),
    unknown:all.filter(x=>!x.row&&(x.order||x.duplicate)),
    unlinked:report.filter(x=>!x.order&&!x.duplicate),changes:all.filter(x=>x.changes.length),
    nearby:snap.nearby.filter(keep).map(r=>({other:r,order:linked.get(r.vin)?.length===1?linked.get(r.vin)[0]:null,
      notes:[linked.has(r.vin)?'배차일과 다름':'타 일자 자료'],changes:[]}))};
}
