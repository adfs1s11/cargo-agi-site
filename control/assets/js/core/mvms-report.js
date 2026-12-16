import {commissionKey} from './mvms-sheet-rows.js';
import {transportBrand} from './transport-brands.js';
import {yardMatch} from './product-yard.js';
import {returnDepot,returnItem,releaseFilter} from './release-return.js';
export {parseSheetRows} from './mvms-sheet-rows.js';
const clean = value => String(value ?? '').trim();
const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/;
const fields = {
  vin:'차대번호', commission:'Commission', day:'딜러도착일', approval:'출고승인일',
  release:'반출일', destination:'도착', tp:'T/P', zone:'구역', area:'지역', slot:'위치', number:'번호'
};
const optional = {driver:'기사명', truck:'운송차량번호'};
const dateFields = new Set(['day','approval','release']);
export function locationOf(row){
  const parts=['area','slot','number'].map(k=>clean(row?.[k]));
  return parts.every(Boolean)&&!parts.every(x=>/^0+$/.test(x))?parts.join(' / '):'';
}
export function sonaOrder(order){
  if(returnDepot(order))return false;
  const brand=transportBrand(order);
  if(brand!=='기타')return brand==='MBK';
  return /벤츠|MBK|MERCEDES|BENZ/i.test([order.brand,order.customer].join(' '))||
    (!/테슬라|TESLA|지커|ZEEKR/i.test(order.brand||'')&&/SONA|소나/i.test(order.origin||''));
}
export function releaseStatus(row){
  if(typeof row?.release!=='string')return '출고 미확인';
  const d=clean(row.release);
  if(!d)return '미출고';
  return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d?'출고':'출고 미확인';
}
export function parseReport(bytes, lib, day) {
  const head = new TextDecoder().decode(bytes.slice(0,600));
  const html = /<html\b/i.test(head);
  const book = html ? lib.read(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{type:'string',raw:true})
    : lib.read(bytes,{type:'array',cellDates:false});
  const sheet = book.Sheets[book.SheetNames[0]];
  const table = lib.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false,dateNF:'yyyy-mm-dd'});
  const at = table.findIndex(line=>line.map(clean).includes('딜러도착일') && line.map(clean).includes('차대번호'));
  if(at<0)throw Error('운송사 출고 리포트의 열 제목을 찾지 못했습니다.');
  const headers = table[at].map(clean);
  for(const label of Object.values(fields))if(headers.filter(x=>x===label).length!==1)throw Error(label+' 열을 확인하세요.');
  const rows = [];
  for(let i=at+1;i<table.length;i++){
    const line=table[i];
    if(!line.some(v=>clean(v)))continue;
    const row={};
    for(const [key,label] of Object.entries({...fields,...optional})){
      const col=headers.indexOf(label);
      let value=col<0?'':clean(line[col]);
      if(dateFields.has(key)&&value){
        const cell=sheet[lib.utils.encode_cell({r:i,c:col})];
        if(cell?.t==='n'){
          const d=lib.SSF.parse_date_code(cell.v,{date1904:!!book.Workbook?.WBProps?.date1904});
          if(d)value=[d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-');
        }
        if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
          throw Error((i+1)+'행 '+label+' 날짜를 확인하세요.');
      }
      row[key]=value;
    }
    row.vin=row.vin.toUpperCase();
    if(!vinPattern.test(row.vin)||(row.commission&&!commissionKey(row.commission)))throw Error((i+1)+'행 차대번호 또는 Commission을 확인하세요.');
    if(row.day!==day)throw Error('배차판에서 딜러도착일 '+(row.day||'미입력')+'에 해당하는 하루를 선택하고, 그 날짜 전체 보고서를 올리세요.');
    rows.push(row);
  }
  if(!rows.length||rows.length>3000)throw Error('하루 전체 차량 1~3,000대가 포함된 출고 리포트를 선택하세요.');
  return rows;
}

// SONA preserves a leading zero which numeric dispatch spreadsheets discard.
// Only the full 9/10-digit commission field participates in this normalization.
function reportKey(value){
  const number=commissionKey(value);
  return number?'COM:'+number:clean(value).toUpperCase();
}
const releaseKeys=r=>[r.vin,r.yardVin,r.commission].map(reportKey).filter(k=>k.startsWith('COM:')||vinPattern.test(k));
// Preflight the complete active day before any SONA request or table filtering.
export function duplicateSonaOrders(day,orders){
  const first=new Map(),flagged=new Set();
  for(const order of orders){
    if(order.date!==day||!sonaOrder(order))continue;
    for(const key of new Set([order.vin,order.commission].map(reportKey))){
      if(!key.startsWith('COM:')&&!vinPattern.test(key))continue;
      if(first.has(key)){flagged.add(first.get(key));flagged.add(order);}
      else first.set(key,order);
    }
  }
  return flagged.size;
}
function indexRows(rows){
  const index=new Map();
  for(const row of rows)for(const key of [row.vin,row.commission].filter(Boolean).map(reportKey)){
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(row);
  }
  return index;
}
const compact=value=>clean(value).replace(/[\s/-]/g,'').toUpperCase();
// A note can contradict an order. It cannot authorize a release or supply a position.
function declaredVin(order){
  const match=/^\s*(?:차대번호|VIN)\s*[-:：]?\s*([A-HJ-NPR-Z0-9]{17})\s*$/im.exec(order.note||'');
  return match?.[1].toUpperCase()||'';
}
function unmatchedRoute(order){
  const origin=compact(order.origin);
  if(compact(order.customer)==='MBK이동'&&origin&&!/SONA|소나/.test(origin))
    return 'MBK 이동 · SONA 외 출발지';
  if(/^[（(](?:SONA|소나)[)）]$/.test(origin)&&/SONA|소나/.test(order.destination||'')&&transportBrand(order)!=='MBK')
    return '경유 가능 · 실제 출발지 확인';
  return '';
}
function referenceInfo(row,order){
  const tp=clean(row.tp),plate=compact(order.vehicleNo);
  const compare=tp&&/^\d{4}$/.test(tp)&&/\d{4}$/.test(plate)?(plate.endsWith(tp)?'일치':'다름'):'';
  return ['SONA 원본 참고',row.vin,row.destination&&'도착 '+row.destination,tp&&'T/P '+tp+(compare?' '+compare:''),row.release&&'반출일 '+row.release].filter(Boolean).join(' · ');
}
const labels={...fields,...optional,model:'차종',status:'작업상태',dealerGroup:'딜러그룹',note:'출고요청비고'};
function differences(old,row){
  if(!old)return [];
  const value=(r,k)=>k==='commission'?reportKey(r[k]):r[k]||'';
  return Object.keys(labels).filter(k=>value(old,k)!==value(row,k)).map(k=>labels[k]+' '+(old[k]||'공란')+' → '+(row[k]||'공란'));
}
export function compareReport(orders,snapshot,nearby=[]){
  const keep=releaseFilter(orders,releaseKeys);
  const current=(snapshot?.rows||[]).filter(keep),previous=(snapshot?.previous||[]).filter(keep);
  return compareOutbound(orders,current,previous,nearby.filter(keep),snapshot?.hasPrevious);
}
function compareOutbound(orders,current,previous,nearby,hasPrevious){
  const index=indexRows(current),prior=indexRows(previous),other=indexRows(nearby);
  const used=new Set(), output=[],counts=new Map(),owners=new Map();
  const candidates=orders.filter(order=>{
    const depot=returnDepot(order);
    if(depot==='SONA')output.push(returnItem(order));
    return !depot;
  }).map(order=>{
    const key=clean(order.vin).toUpperCase();
    const keys=[key,order.yardVin,order.commission].map(v=>clean(v).toUpperCase()).filter(x=>vinPattern.test(x)||commissionKey(x));
    const unique=[...new Set(keys.map(reportKey))];
    for(const k of unique){
      if(!owners.has(k))owners.set(k,[]);
      owners.get(k).push(order);
    }
    const hits=Array.from(new Set(unique.flatMap(k=>index.get(k)||[])));
    for(const row of hits)counts.set(row,(counts.get(row)||0)+1);
    return {order,keys,hits,unique};
  });
  for(const {order,keys,hits,unique} of candidates){
    hits.forEach(row=>used.add(row));
    const row=hits[0],notes=[];
    const peerKey=unique.find(k=>owners.get(k).length>1);
    const memo=declaredVin(order);
    const mismatch=row&&((memo&&memo!==row.vin)||keys.some(k=>vinPattern.test(k)?k!==row.vin:row.commission&&commissionKey(k)!==commissionKey(row.commission)));
    if(!row || hits.length!==1 || counts.get(row)!==1 || mismatch || peerKey){
      const related=[...new Set([...unique,...(memo?[memo]:[])])];
      const alternatives=[...new Set(related.flatMap(k=>other.get(k)||[]).map(x=>x.day))];
      const route=unmatchedRoute(order);
      const conflict=!!row||!!peerKey||!!(memo&&index.has(memo));
      let category='unknown',reason;
      if(conflict){
        reason=peerKey?'배차 번호 중복':hits.length>1?'원본 여러 건':row&&counts.get(row)>1?'배차 중복 연결':'식별번호 충돌';
        if(peerKey){
          const peers=owners.get(peerKey);
          notes.push('동일 '+(peerKey.startsWith('COM:')?'Commission':'VIN')+' '+peers.length+'건 · '+peers.slice(0,4).map(p=>[p.destination,compact(p.vehicleNo).slice(-4)].filter(Boolean).join(' / ')).join(' ↔ '));
        }
        if(hits.length===1)notes.push(referenceInfo(row,order));
        if(memo&&(!row||memo!==row.vin))notes.push('비고 VIN '+memo+' · 번호 대조 필요');
        notes.push('배차 원본의 VIN·도착지·운송차량을 확인하세요.');
      }else if(route){
        category='route';reason=route.startsWith('MBK')?'거점 이동':'경유 확인';
        notes.push(route,'SONA 출고 오더인지 확인하세요.');
      }else if(!unique.length){
        reason='번호 형식 확인';notes.push('VIN 17자리 또는 Commission 9~10자리를 확인하세요.');
      }else if(alternatives.length){
        reason='도착일 차이';notes.push('다른 딜러도착일 후보 '+alternatives.join(', '),'해당 일자 보고서를 확인하세요.');
      }else if(related.some(k=>prior.has(k))){
        reason='원본에서 빠짐';notes.push('이전 보고서에만 존재 · 변경 또는 취소 여부 확인');
      }else if(!current.length){
        reason='선택일 자료 없음';notes.push('딜러도착일과 최신 조회 상태를 확인하세요.');
      }else{
        reason='SONA 번호 없음';
        if(memo)notes.push('비고 VIN '+memo+'도 미조회');
        notes.push('최신 불러오기 후 SONA에서 번호와 딜러도착일을 확인하세요.');
      }
      if(alternatives.length&&reason!=='도착일 차이')notes.push('다른 도착일 후보 '+alternatives.join(', '));
      output.push({order,reason,notes,conflict,category,changes:[]});continue;
    }
    const plate=compact(order.vehicleNo);
    const tp=clean(row.tp);
    let truckCheck='원본 번호 없음';
    if(row.truck&&plate){
      truckCheck=compact(row.truck)===plate?'전체 번호 일치':'전체 번호 불일치';
      if(truckCheck.includes('불일치'))notes.push('배정 차량 불일치');
    }else if(/^\d{4}$/.test(tp)&&/\d{4}$/.test(plate)){
      truckCheck=plate.slice(-4)===tp?'T/P 끝 4자리 일치':'T/P 끝 4자리 차이';
      if(plate.slice(-4)!==tp)notes.push('배정 차량 확인');
    }else if(tp||row.truck)truckCheck='번호 대조 필요';
    let driverCheck='SONA 기사명 미제공';
    if(row.driver){
      driverCheck=order.driver?(compact(order.driver)===compact(row.driver)?'기사명 일치':'기사명 차이'):'배정 기사 미입력';
      if(driverCheck!=='기사명 일치')notes.push(driverCheck);
    }
    if(!row.release)notes.push('미출고');
    const changes=differences(prior.get(row.vin)?.[0],row);
    if(hasPrevious && !prior.has(row.vin))changes.push('보고서에 추가');
    output.push({order,row,notes,driverCheck,truckCheck,changes,category:notes.length?'attention':'matched'});
  }
  for(const row of current.filter(r=>!used.has(r))){
    const changes=differences(prior.get(row.vin)?.[0],row);
    if(hasPrevious&&!prior.has(row.vin))changes.push('보고서에 추가');
    output.push({row,notes:['배차 미연결'],changes,category:'source'});
  }
  for(const row of previous.filter(r=>!index.has(r.vin)))
    output.push({old:row,notes:['최신 보고서에서 빠짐'],changes:['이전 보고서에만 있음'],category:'removed'});
  return output;
}
// Resolve against the whole day's active orders, never a filtered page. Do not
// write report values into the manual yard store or the dispatch spreadsheet.
// A new receipt of the same sheet cannot renew the release status.
// Excel snapshots have their own observation time independent of Drive.
export function sonaFreshness(day,snapshot,now=Date.now()){
  const sheet=snapshot?.source==='sheet',sync=snapshot?.sync||{};
  const at=sheet?(sync.sourceUnverified?null:sync.sourceAt):snapshot?.at;
  const stamp=Date.parse(at),kst=t=>new Date(t+32400000).toISOString().slice(0,10);
  const today=kst(now),age=Math.floor((now-stamp)/60000);
  let reason='';
  if(!sheet&&!snapshot?.at)return {stale:false,at:null,reason};
  if(sheet&&sync.error)reason='시트 수신 실패';
  else if(!Number.isFinite(stamp)||stamp>now+120000)reason='원본 시각 확인 필요';
  else if(kst(stamp)<(day<today?day:today))reason='이전 날짜에 조회한 자료';
  else if(day>=today&&age>=45)reason='원본 조회 후 '+age.toLocaleString('ko-KR')+'분 경과';
  return {stale:!!reason,at:Number.isFinite(stamp)?at:null,reason};
}

export function sonaDay(day,orders,snapshot,index){
  const selected=orders.filter(o=>o.date===day&&(sonaOrder(o)||returnDepot(o)==='SONA')).map(order=>{
    const yard=yardMatch(index,order)||index.get('MBK:'+commissionKey(order.vin));
    return {...order,yardVin:yard?.vin,yard};
  });
  const linked=selected.filter(o=>!returnDepot(o));
  const keep=releaseFilter(selected,releaseKeys);
  const rows=(snapshot?.rows||[]).filter(r=>r.day===day&&keep(r));
  const report={...snapshot,rows};
  const {stale}=sonaFreshness(day,snapshot);
  const comparison=compareOutbound(selected,rows,(report.previous||[]).filter(keep),(report.nearby||[]).filter(keep),report.hasPrevious);
  const byId=new Map(),seen=new Set(),duplicates=new Set();
  for(const r of rows){
    for(const k of [r.vin,commissionKey(r.commission)].filter(Boolean)){
      if(seen.has(k))duplicates.add(k);
      seen.add(k);
    }
  }
  for(const item of comparison){
    const {order,row}=item;
    if(!order)continue;
    const existing=order.yard||index.get(row?.vin);
    const number=commissionKey(row?.commission);
    const conflict=item.conflict||!!row&&(
      duplicates.has(row.vin)||duplicates.has(number)||
      (number&&index.has('MBK:'+number)&&index.get('MBK:'+number)?.vin!==row.vin)||
      (number&&existing?.commission&&commissionKey(existing.commission)!==number));
    const source=conflict?null:row;
    const automatic=locationOf(source);
    const useManual=existing?.source==='field'&&existing.position;
    const position=useManual||automatic||existing?.position||'';
    const origin=useManual?'직접 입력':automatic?(stale?'SONA 이전':'SONA'):existing?.position?'위치 엑셀':'';
    const vin=source?.vin||existing?.vin||clean(order.vin).toUpperCase();
    const commission=existing?.commission||source?.commission||commissionKey(order.vin)||null;
    const status=item.category==='return'?'회송':item.category==='route'&&!conflict?item.reason:stale||conflict?'출고 미확인':releaseStatus(source);
    item.yard={vin,commission,position,origin,status,revision:existing?.revision||0,
      editable:!conflict&&vinPattern.test(vin),conflict,release:source?.release,automatic,
      reason:conflict?'번호 충돌':item.category==='unknown'?item.reason:''};
    if(conflict&&!item.conflict){
      item.category='unknown';item.conflict=true;item.reason='위치·식별번호 충돌';
      item.notes.push('식별번호 중복·충돌');
    }
    byId.set(order.id,item.yard);
  }
  return {byId,report,linked,comparison,stale};
}
export function unreleasedVehicles(orders,snapshot){
  return vehiclesByRelease(snapshot,compareReport(orders,snapshot),'미출고');
}
export function vehiclesByRelease(snapshot,comparison,status){
  const keep=releaseFilter(comparison.map(item=>item.order).filter(Boolean),releaseKeys);
  const byRow=new Map(comparison.filter(item=>item.row).map(item=>[item.row,item]));
  const byVin=new Map();
  for(const row of snapshot.rows||[]){
    if(!keep(row))continue;
    if(!byVin.has(row.vin))byVin.set(row.vin,[]);
    byVin.get(row.vin).push(row);
  }
  const result=[];
  for(const records of byVin.values()){
    // A missing field or conflicting release date is not evidence of a pending release.
    if(!records.every(r=>releaseStatus(r)===status))continue;
    const row=records[0];
    if(records.length===1&&byRow.has(row))result.push(byRow.get(row));
    else result.push({row,notes:['배차 연결 확인 필요 · 식별번호 중복 또는 충돌'],changes:[],category:'unknown'});
  }
  // Unmatched source vehicles retain their source order after all linked dispatches.
  const rank=item=>item.order?.formationSlot?.rank??Number.MAX_SAFE_INTEGER;
  const turn=o=>Number(o?.turn)>0?Number(o.turn):Number.MAX_SAFE_INTEGER;
  return result.sort((a,b)=>Number(!a.order)-Number(!b.order)||rank(a)-rank(b)||
    Number(!a.order?.driver)-Number(!b.order?.driver)||
    clean(a.order?.driver).localeCompare(clean(b.order?.driver),'ko')||turn(a.order)-turn(b.order));
}
