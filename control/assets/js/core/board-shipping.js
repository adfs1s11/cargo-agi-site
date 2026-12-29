import {sonaDay,sonaFreshness,sonaOrder} from './mvms-report.js';
import {returnDepot,releaseBrand} from './release-return.js';
import {inPlsYard} from './pls-driver.js';
import {teslaReleaseVin} from './product-yard.js';

const minute=60000, key=v=>String(v??'').trim().toUpperCase().replace(/[\s-]+/g,'');
const fullVin=v=>/^[A-HJ-NPR-Z0-9]{17}$/.test(v);
const vinOf=r=>teslaReleaseVin(r)||key(r.vin);
const korean=t=>new Date(t+9*3600000).toISOString();
const when=(t,day)=>korean(t).slice(0,10)===day?korean(t).slice(11,16):korean(t).slice(5,16).replace('T',' ');
const stage=(rank,label,detail='',source='')=>({rank,label,detail,source});
const check=(detail,source)=>stage(1,'출고 미확인',detail,source);
const pending=source=>stage(2,'미출고',source,source);
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;

export function releaseSite(r){
  if(returnDepot(r))return '';
  const origin=key(r.origin);
  if(inPlsYard(r))return 'PLS';
  const brand=releaseBrand(r);
  if(/^(?:테슬라|TESLA)?(?:평택)?(?:PH)?선광(?:[12]사업장)?(?:PDI|VPC|출고장)?$/.test(origin)&&brand!=='ZEEKR')return 'PH선광';
  if(sonaOrder(r)&&(!origin||/^(?:벤츠|MBK)?(?:화성)?(?:SONA|소나|쏘나)(?:화성)?(?:PDI|VPC|출고장|사업장|물류센터)?$/.test(origin)))return 'SONA';
  if(!origin&&brand==='TESLA')return 'PH선광';
  return '';
}

// Only one eligible outbound leg can inherit the yard event. Link a separate
// driver event by order and route, never by the last characters of a VIN.
export function tripIndex(rows,orders){
  const byId=new Map(orders.map(o=>[o.id,o])),result=new Map();
  for(const t of rows||[]){
    const o=byId.get(t.order);
    if(!o||!o.driverId||o.driverId!==t.driver)continue;
    let route;
    try{route=JSON.parse(t.scope);}catch{continue;}
    if(!Array.isArray(route)||route.length!==4||[o.vin,o.customer,o.origin,o.destination].some((v,i)=>(v??'')!==(route[i]??'')))continue;
    result.set(o.id,result.has(o.id)?null:t);
  }
  return result;
}

export function indexRelease(site,day,orders,snap,yard=new Map()){
  const map=new Map(),byVin=new Map(),legs=orders.filter(o=>o.date===day&&releaseSite(o)===site);
  if(site==='SONA'){
    const model=sonaDay(day,legs,snap,yard).byId;
    for(const o of legs){
      const info=model.get(o.id);
      map.set(o.id,info?.conflict?{conflict:true}:info?.release!=null?{vin:info.vin,release:info.release}:null);
    }
    return map;
  }
  for(const row of (site==='PH선광'?snap.current:snap.records)||[]){
    const vin=key(row.vin);
    if(!fullVin(vin)||(site==='PLS'?row.arrival:row.day)!==day)continue;
    byVin.set(vin,byVin.has(vin)?{conflict:true}:row);
  }
  const counts=new Map();
  for(const o of legs)counts.set(vinOf(o),(counts.get(vinOf(o))||0)+1);
  for(const o of legs){
    const vin=vinOf(o);
    map.set(o.id,counts.get(vin)>1?{conflict:true}:byVin.get(vin));
  }
  return map;
}

export function sourceHealth(site,day,snap,now){
  if(!snap)return '자료 없음';
  if(site==='SONA'){
    const f=sonaFreshness(day,snap,now);
    return !f.at?'자료 없음':f.stale?'자료 지연':'';
  }
  if(site==='PH선광'){
    const at=Date.parse(snap.at);
    if(!Number.isFinite(at))return '자료 없음';
    if(snap.archived||snap.sync?.error||snap.sync?.running||at>now+120000)return '원본 확인 중';
    if(day===korean(now).slice(0,10)&&now-at>90*minute)return '자료 지연';
    return '';
  }
  const at=Date.parse(snap.observed),today=day===korean(now).slice(0,10);
  if(snap.day!==day||!Number.isFinite(at))return '자료 없음';
  if(at>now+120000||today&&(now-at>45*minute||snap.health&&snap.health!=='OK'&&/^(VPN|LOGIN|DENIED|BROWSER|NETWORK|SETTINGS|REVIEW|PORTAL|STORE)$/.test(snap.health)))return '자료 지연';
  return '';
}

export function shippingStage({order,kind,duplicate,site,row,health,firstAt,trip,gm,now=Date.now()}){
  if(kind!=='assigned'||duplicate||returnDepot(order)||['cancelled','notshipped','support','postponed'].includes(order.status))return null;
  const day=order.date,dispatch=Date.parse(trip?.departed),arrival=Date.parse(trip?.arrived);
  const gmAt=gm?.run?Date.parse(gm.time):NaN;
  if(arrival>=dispatch&&arrival<=now)return stage(5,'배송 완료','도착 '+when(arrival,day),'기사 앱');
  if(gm?.phase==='arrived'&&gmAt<=now)return stage(5,'배송 완료','도착 '+when(gmAt,day),'광명 운송');
  if(dispatch<=now)return stage(4,'운송 중','출발 '+when(dispatch,day),'기사 앱');
  if(gm?.phase==='departed'&&gmAt<=now)return stage(4,'운송 중','출발 '+when(gmAt,day),'광명 운송');
  if(gm?.run&&gm.phase==='loaded')return stage(2,'상차 완료','출발 대기','광명 운송');
  if(!site)return null;
  if(health)return check(health,site);
  if(!row||row.conflict)return check(row?'중복·구간 확인':'원본 미연결',site);
  const exact=site==='PLS',date=row.release;
  if(date===''&&(!exact||['pending','noApproval'].includes(row.state)&&!row.time))return pending(site);
  if(!validDate(date)||date>day||date>korean(now).slice(0,10))return check('출고일 확인',site);
  if(exact&&(!['today','before'].includes(row.state)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)))return check('시각 확인',site);
  const t=exact?Date.parse(date+'T'+row.time+':00+09:00'):Date.parse(firstAt);
  if(!Number.isFinite(t))return stage(3,'출고 완료',date.slice(5)+' · 시각 미상',site);
  if(t>now||korean(t).slice(0,10)<date)return check('시각 확인',site);
  const elapsed=now-t>=30*minute;
  const base=exact?'출고':'첫 확인';
  return stage(elapsed?4:3,elapsed?'운송 중':'출고 완료',(elapsed?'추정 · ':'')+base+' '+when(t,day),site+' · '+base+' '+when(t,day)+(elapsed?' 기준 30분 경과':''));
}
